import { useEffect, useRef, useState } from "react";
import {
  fetchElevation,
  fetchGridForecast,
  RateLimitError,
} from "../api/openMeteo";
import { getCached, putCached } from "../api/forecastCache";
import { getElevation, putElevation } from "../api/elevationCache";
import { distKm, gridForBounds, stepForZoom } from "../utils/grid";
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

function isSeaNearShore(
  p: PointWithElev,
  land: PointWithElev[],
  bandKm: number,
): boolean {
  // Land cells are dropped — there's no point showing wind data over
  // ground we won't ride on. Unknown elevations (elevation API failed
  // or hasn't run yet) fall through to "keep" so the map isn't empty
  // during the first render.
  if (!isFinite(p.elevation)) return true;
  if (p.elevation > 0) return false;
  if (land.length === 0) return false;
  const latWindow = bandKm / 111 + 0.05;
  for (const l of land) {
    if (Math.abs(l.lat - p.lat) > latWindow) continue;
    if (distKm(p, l) <= bandKm) return true;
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

      async function run(): Promise<void> {
        // 1. Resolve elevation for every viewport grid point. This is the
        //    only API call besides the forecast — once an area's
        //    elevations are cached (forever), zooming and panning over it
        //    only pays for the (much smaller) sea-only forecast set.
        const elevByKey = new Map<string, number>();
        setState((s) => ({ ...s, loading: true, error: null, step: coarseStep }));
        const { rateLimited: elevRateLimited } = await resolveElevation(
          points,
          elevByKey,
          stillCooling,
        );
        if (reqId !== reqIdRef.current) return;

        // 2. Build the kept set. We drop every land cell outright (no
        //    point forecasting wind where we can't ride) and keep only
        //    sea cells whose nearest land cell is within the shore band.
        const bandKm = shoreBandForStep(coarseStep);
        const land: PointWithElev[] = [];
        for (const p of points) {
          const e = elevByKey.get(`${p.lat}_${p.lon}`);
          if (e != null && isFinite(e) && e > 0) {
            land.push({ lat: p.lat, lon: p.lon, elevation: e });
          }
        }
        const enriched: PointWithElev[] = points.map((p) => ({
          lat: p.lat,
          lon: p.lon,
          elevation: elevByKey.get(`${p.lat}_${p.lon}`) ?? NaN,
        }));
        const kept: PointWithElev[] = enriched.filter((p) =>
          isSeaNearShore(p, land, bandKm),
        );

        const displayStep = coarseStep;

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
