import { useEffect, useRef, useState } from "react";
import {
  fetchElevation,
  fetchGridForecast,
  RateLimitError,
} from "../api/openMeteo";
import { getCached, putCached } from "../api/forecastCache";
import { getElevation, putElevation } from "../api/elevationCache";
import {
  distKm,
  gridForBounds,
  refineCell,
  stepForZoom,
} from "../utils/grid";
import type { Bounds } from "../utils/grid";
import type { HourlyForecast } from "../types";

export interface GridCell {
  lat: number;
  lon: number;
  /** Model elevation (m). <= 0 ≈ over water. */
  elevation: number;
  hourly: HourlyForecast;
}

export interface GridState {
  cells: GridCell[];
  loading: boolean;
  error: string | null;
  rateLimitedUntil: number | null; // epoch ms, or null
  step: number;
  baseTime: string[];
}

const EMPTY: GridState = {
  cells: [],
  loading: false,
  error: null,
  rateLimitedUntil: null,
  step: 0,
  baseTime: [],
};

const RATE_LIMIT_COOLDOWN_MS = 60_000;
// Base shore band — the grid step has to be roughly ≤ this for the band
// to actually catch a land/sea pair between adjacent cells.
const SHORE_BAND_KM_BASE = 20;
// At low zoom adjacent cells are tens of km apart, so a 20 km band can
// only bridge the immediately neighbouring cell — anything two steps
// inland (or out at sea) gets dropped and the map ends up nearly empty.
// Scaling at ~3× the step keeps roughly a 3-cell-deep coastal strip
// regardless of zoom, which matches what "near the shore" looks like
// visually.
function shoreBandForStep(stepDeg: number): number {
  const stepKm = stepDeg * 111;
  return Math.max(SHORE_BAND_KM_BASE, stepKm * 3);
}

interface PointWithElev {
  lat: number;
  lon: number;
  elevation: number;
}

function isNearShore(
  p: PointWithElev,
  land: PointWithElev[],
  sea: PointWithElev[],
  bandKm: number,
): boolean {
  const others = p.elevation > 0 ? sea : land;
  if (others.length === 0) return false;
  // Coarse latitude pre-filter so each lookup is O(k) for the few cells in
  // the same row band, not O(n).
  const latWindow = bandKm / 111 + 0.05;
  for (const o of others) {
    if (Math.abs(o.lat - p.lat) > latWindow) continue;
    if (distKm(p, o) <= bandKm) return true;
  }
  return false;
}

export function useGridForecast(
  bounds: Bounds | null,
  zoom: number,
  enabled: boolean,
): GridState {
  const [state, setState] = useState<GridState>(EMPTY);
  const reqIdRef = useRef(0);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled || !bounds) return;
    if (debounceRef.current) window.clearTimeout(debounceRef.current);

    debounceRef.current = window.setTimeout(() => {
      const reqId = ++reqIdRef.current;
      const desired = stepForZoom(zoom);
      // The coarse pass is a sparse classifier — its only job is to find
      // which areas of the viewport contain a coastline. The fine pass
      // below refines each kept coarse cell to 4 sub-cells, so the
      // displayed resolution along the shore is double what the coarse
      // step suggests. We keep the coarse budget moderate because each
      // kept coarse cell costs ~3 extra elevation calls in refinement.
      const grid = gridForBounds(bounds, desired, 200);
      const points = grid.points;
      // After capping for maxPoints, gridForBounds may have grown the
      // step; the refinement halves it back, so the *displayed* step is
      // grid.step / 2 (when refinement actually kicks in).
      const coarseStep = grid.step;

      const now = Date.now();
      const stillCooling =
        state.rateLimitedUntil != null && now < state.rateLimitedUntil;

      run().catch((e) => {
        if (reqId !== reqIdRef.current) return;
        setState((s) => ({
          ...s,
          loading: false,
          error: String(e),
          step: coarseStep,
        }));
      });

      async function resolveElevation(
        candidates: { lat: number; lon: number }[],
        elevByKey: Map<string, number>,
        cooling: boolean,
      ): Promise<{ rateLimited: boolean }> {
        const needElev: { lat: number; lon: number }[] = [];
        for (const p of candidates) {
          const k = `${p.lat}_${p.lon}`;
          if (elevByKey.has(k)) continue;
          const cached = getElevation(p.lat, p.lon);
          if (cached != null) {
            elevByKey.set(k, cached);
            continue;
          }
          const fc = getCached(p.lat, p.lon);
          if (fc != null) {
            elevByKey.set(k, fc.elevation);
            putElevation(p.lat, p.lon, fc.elevation);
            continue;
          }
          needElev.push(p);
        }
        if (needElev.length === 0 || cooling) {
          return { rateLimited: false };
        }
        try {
          const elevs = await fetchElevation(needElev);
          if (reqId !== reqIdRef.current) return { rateLimited: false };
          needElev.forEach((p, i) => {
            const e = elevs[i] ?? 0;
            elevByKey.set(`${p.lat}_${p.lon}`, e);
            putElevation(p.lat, p.lon, e);
          });
          return { rateLimited: false };
        } catch (e) {
          if (reqId !== reqIdRef.current) return { rateLimited: false };
          return { rateLimited: e instanceof RateLimitError };
        }
      }

      function classify(
        sample: { lat: number; lon: number }[],
        elevByKey: Map<string, number>,
      ): { land: PointWithElev[]; sea: PointWithElev[] } {
        const land: PointWithElev[] = [];
        const sea: PointWithElev[] = [];
        for (const p of sample) {
          const e = elevByKey.get(`${p.lat}_${p.lon}`);
          if (e == null || !isFinite(e)) continue;
          if (e > 0) land.push({ lat: p.lat, lon: p.lon, elevation: e });
          else sea.push({ lat: p.lat, lon: p.lon, elevation: e });
        }
        return { land, sea };
      }

      async function run(): Promise<void> {
        // 1. Resolve coarse elevation for every viewport grid point.
        const elevByKey = new Map<string, number>();
        setState((s) => ({ ...s, loading: true, error: null, step: coarseStep }));
        const { rateLimited: coarseRL } = await resolveElevation(
          points,
          elevByKey,
          stillCooling,
        );
        if (reqId !== reqIdRef.current) return;
        let elevRateLimited = coarseRL;

        // 2. Classify the coarse pass and pick the shore band. Unknown
        //    elevations (e.g. elevation API failed) fall through as
        //    land=0/sea=0 — we treat them as kept so we don't strand the
        //    user with an empty map.
        const bandKm = shoreBandForStep(coarseStep);
        const { land: coarseLand, sea: coarseSea } = classify(points, elevByKey);
        // The filter needs both classes to be meaningful — otherwise
        // isNearShore drops every cell because there's nothing of the
        // opposite class to bridge to. This happens over a homogeneous
        // viewport, or when most cells haven't had their elevation
        // fetched yet (e.g. fresh viewport during a rate-limit cooldown).
        const haveBothClasses = coarseLand.length > 0 && coarseSea.length > 0;
        const enriched: PointWithElev[] = points.map((p) => ({
          lat: p.lat,
          lon: p.lon,
          elevation: elevByKey.get(`${p.lat}_${p.lon}`) ?? NaN,
        }));
        const keptCoarse: PointWithElev[] = haveBothClasses
          ? enriched.filter((p) => {
              if (!isFinite(p.elevation)) return true;
              return isNearShore(p, coarseLand, coarseSea, bandKm);
            })
          : enriched;

        // 3. Adaptive refinement — replace each kept coarse cell with up
        //    to 4 sub-cells one master step finer. Cells outside the
        //    shore band stay at coarse resolution (and are dropped); the
        //    cells we actually display are concentrated along the coast.
        const refinedMap = new Map<string, PointWithElev>();
        for (const p of keptCoarse) {
          for (const sub of refineCell({ lat: p.lat, lon: p.lon }, coarseStep)) {
            const k = `${sub.lat}_${sub.lon}`;
            if (refinedMap.has(k)) continue;
            refinedMap.set(k, {
              lat: sub.lat,
              lon: sub.lon,
              // Inherit the coarse cell's elevation when this sub-cell is
              // the same point; otherwise leave it unknown for the next
              // resolution pass.
              elevation:
                sub.lat === p.lat && sub.lon === p.lon ? p.elevation : NaN,
            });
          }
        }
        let refined = [...refinedMap.values()];

        if (refined.length > 0) {
          const { rateLimited: fineRL } = await resolveElevation(
            refined.map((p) => ({ lat: p.lat, lon: p.lon })),
            elevByKey,
            stillCooling || elevRateLimited,
          );
          if (reqId !== reqIdRef.current) return;
          elevRateLimited = elevRateLimited || fineRL;
          // Re-attach freshly-resolved elevations.
          refined = refined.map((p) => ({
            ...p,
            elevation: elevByKey.get(`${p.lat}_${p.lon}`) ?? p.elevation,
          }));
        }

        // 4. Re-filter the refined set against a combined classification
        //    pool (coarse + fine), so a fine cell can find an opposite-
        //    class neighbour even if its 4 fine siblings are all the same
        //    class.
        const refinedClassified = classify(refined, elevByKey);
        const finalLand = [...coarseLand, ...refinedClassified.land];
        const finalSea = [...coarseSea, ...refinedClassified.sea];
        const finalHaveBoth = finalLand.length > 0 && finalSea.length > 0;
        const kept: PointWithElev[] = finalHaveBoth
          ? refined.filter((p) => {
              if (!isFinite(p.elevation)) return true;
              return isNearShore(p, finalLand, finalSea, bandKm);
            })
          : refined;

        // refineCell returns just the original cell when coarseStep is
        // already at MASTER_STEP_DEG, so report the actual on-screen step.
        const refined4 = keptCoarse.length > 0
          ? refineCell(keptCoarse[0], coarseStep).length === 4
          : false;
        const displayStep = refined4 ? coarseStep / 2 : coarseStep;

        // 3. Resolve forecasts for kept points only.
        const cached: GridCell[] = [];
        const missing: PointWithElev[] = [];
        for (const p of kept) {
          const hit = getCached(p.lat, p.lon);
          if (hit) {
            cached.push({
              lat: p.lat,
              lon: p.lon,
              elevation: hit.elevation,
              hourly: hit.hourly,
            });
          } else {
            missing.push(p);
          }
        }

        if (reqId !== reqIdRef.current) return;

        const cooling = stillCooling || elevRateLimited;
        if (missing.length === 0 || cooling) {
          setState((s) => ({
            ...s,
            // During a rate-limit cooldown we have nothing fresh to fetch;
            // if the new viewport hadn't been fetched before, `cached` is
            // empty. Keep showing the previous cells in that case so the
            // user has context instead of staring at a blank map.
            cells: cooling && cached.length === 0 ? s.cells : cached,
            step: displayStep,
            baseTime: cached[0]?.hourly.time ?? s.baseTime,
            loading: false,
            rateLimitedUntil: elevRateLimited
              ? Date.now() + RATE_LIMIT_COOLDOWN_MS
              : stillCooling
              ? s.rateLimitedUntil
              : null,
            error: elevRateLimited
              ? "Rate-limited by Open-Meteo. Pausing fetches for 60s — cached cells still shown."
              : stillCooling
              ? s.error
              : null,
          }));
          return;
        }

        setState((s) => ({ ...s, loading: true, error: null, step: displayStep }));
        try {
          const fresh = await fetchGridForecast(
            missing.map((m) => ({ lat: m.lat, lon: m.lon })),
            7,
          );
          if (reqId !== reqIdRef.current) return;
          for (const c of fresh) {
            putCached(c.lat, c.lon, c.hourly, c.elevation);
            putElevation(c.lat, c.lon, c.elevation);
          }
          const cells = [...cached, ...fresh];
          setState({
            cells,
            loading: false,
            error: null,
            rateLimitedUntil: null,
            step: displayStep,
            baseTime: cells[0]?.hourly.time ?? [],
          });
        } catch (e) {
          if (reqId !== reqIdRef.current) return;
          // Same idea as the cooldown branch above: don't blank the map
          // just because this fetch failed — fall back to the previous
          // cells when the new viewport had nothing cached.
          setState((s) => ({
            cells: cached.length > 0 ? cached : s.cells,
            loading: false,
            error:
              e instanceof RateLimitError
                ? "Rate-limited by Open-Meteo. Pausing fetches for 60s — cached cells still shown."
                : String(e),
            rateLimitedUntil:
              e instanceof RateLimitError
                ? Date.now() + RATE_LIMIT_COOLDOWN_MS
                : null,
            step: displayStep,
            baseTime: cached[0]?.hourly.time ?? s.baseTime,
          }));
        }
      }
    }, 800);

    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bounds?.south, bounds?.north, bounds?.west, bounds?.east, zoom, enabled]);

  // When the cooldown elapses, clear the banner so the next move retries.
  useEffect(() => {
    if (!state.rateLimitedUntil) return;
    const remaining = state.rateLimitedUntil - Date.now();
    if (remaining <= 0) return;
    const t = window.setTimeout(() => {
      setState((s) =>
        s.rateLimitedUntil && Date.now() >= s.rateLimitedUntil
          ? { ...s, rateLimitedUntil: null, error: null }
          : s,
      );
    }, remaining + 100);
    return () => window.clearTimeout(t);
  }, [state.rateLimitedUntil]);

  return state;
}
