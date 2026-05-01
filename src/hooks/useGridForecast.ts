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
// Asymmetric shore band: 20 km on the land side, 5 km offshore.
const LAND_BAND_KM_BASE = 20;
const SEA_BAND_KM_BASE = 5;

// At low zoom adjacent cells can be tens of km apart and a strict
// 5/20 km band would never catch a land/sea pair between them, so the
// filter would drop everything. We relax to 1.5× the step at zoom-out
// just enough to keep the immediate-neighbour ring visible. At high
// zoom the floors take over and the user gets the exact 20 km / 5 km
// strip they asked for.
function bandsForStep(stepDeg: number): { landKm: number; seaKm: number } {
  const stepKm = stepDeg * 111;
  return {
    landKm: Math.max(LAND_BAND_KM_BASE, stepKm * 1.5),
    seaKm: Math.max(SEA_BAND_KM_BASE, stepKm * 1.5),
  };
}

interface PointWithElev {
  lat: number;
  lon: number;
  elevation: number;
}

function isInShoreBand(
  p: PointWithElev,
  land: PointWithElev[],
  sea: PointWithElev[],
  landBandKm: number,
  seaBandKm: number,
): boolean {
  if (!isFinite(p.elevation)) return true;
  if (p.elevation > 0) {
    // Land cell — keep only if there's water within `landBandKm`.
    if (sea.length === 0) return false;
    const latWindow = landBandKm / 111 + 0.05;
    for (const s of sea) {
      if (Math.abs(s.lat - p.lat) > latWindow) continue;
      if (distKm(p, s) <= landBandKm) return true;
    }
    return false;
  }
  // Sea cell — keep only if there's land within `seaBandKm`.
  if (land.length === 0) return false;
  const latWindow = seaBandKm / 111 + 0.05;
  for (const l of land) {
    if (Math.abs(l.lat - p.lat) > latWindow) continue;
    if (distKm(p, l) <= seaBandKm) return true;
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

        // 2. Build the kept set. Asymmetric shore band: keep land cells
        //    within 20 km of any sea cell, and sea cells within 5 km of
        //    any land cell. Anything beyond either band is dropped.
        const { landKm, seaKm } = bandsForStep(coarseStep);
        const land: PointWithElev[] = [];
        const sea: PointWithElev[] = [];
        for (const p of points) {
          const e = elevByKey.get(`${p.lat}_${p.lon}`);
          if (e == null || !isFinite(e)) continue;
          if (e > 0) land.push({ lat: p.lat, lon: p.lon, elevation: e });
          else sea.push({ lat: p.lat, lon: p.lon, elevation: e });
        }
        const enriched: PointWithElev[] = points.map((p) => ({
          lat: p.lat,
          lon: p.lon,
          elevation: elevByKey.get(`${p.lat}_${p.lon}`) ?? NaN,
        }));
        const kept: PointWithElev[] = enriched.filter((p) =>
          isInShoreBand(p, land, sea, landKm, seaKm),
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
