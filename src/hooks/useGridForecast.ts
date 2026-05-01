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
// At low zoom, adjacent cells are tens of km apart and the 20 km band
// can't bridge them. Relax the band to ~1.5× the step so the filter still
// keeps the visible shoreline instead of blanking the map. Worst case at
// extreme zoom-out the band swallows the whole viewport, which is what
// we want — there's no useful "shore band" at world scale anyway.
function shoreBandForStep(stepDeg: number): number {
  const stepKm = stepDeg * 111;
  return Math.max(SHORE_BAND_KM_BASE, stepKm * 1.5);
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
      const step = stepForZoom(zoom);
      // Open-Meteo's free tier is 600 API calls/min and 10k/day — each
      // location counts as one call. 200 cells per viewport keeps a single
      // refresh well under the per-minute budget while letting the grid
      // actually honour `step` at high zoom. Combined with the 30-min
      // forecast cache and the (forever) elevation cache, a normal panning
      // session stays comfortably below the daily quota.
      const points = gridForBounds(bounds, step, 200);

      const now = Date.now();
      const stillCooling =
        state.rateLimitedUntil != null && now < state.rateLimitedUntil;

      run().catch((e) => {
        if (reqId !== reqIdRef.current) return;
        setState((s) => ({
          ...s,
          loading: false,
          error: String(e),
          step,
        }));
      });

      async function run(): Promise<void> {
        // 1. Resolve elevation for every grid point. Try the persistent
        //    elevation cache first; fall back to the forecast cache (which
        //    also stores elevation) before paying for an API call.
        const elevByKey = new Map<string, number>();
        const needElev: { lat: number; lon: number }[] = [];
        for (const p of points) {
          const k = `${p.lat}_${p.lon}`;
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

        if (needElev.length > 0 && !stillCooling) {
          setState((s) => ({ ...s, loading: true, error: null, step }));
          try {
            const elevs = await fetchElevation(needElev);
            if (reqId !== reqIdRef.current) return;
            needElev.forEach((p, i) => {
              const e = elevs[i] ?? 0;
              elevByKey.set(`${p.lat}_${p.lon}`, e);
              putElevation(p.lat, p.lon, e);
            });
          } catch (e) {
            if (reqId !== reqIdRef.current) return;
            if (e instanceof RateLimitError) {
              setState((s) => ({
                ...s,
                cells: s.cells,
                loading: false,
                error:
                  "Rate-limited by Open-Meteo. Pausing fetches for 60s — cached cells still shown.",
                rateLimitedUntil: Date.now() + RATE_LIMIT_COOLDOWN_MS,
                step,
              }));
              return;
            }
            // Non-rate-limit failure: skip the elevation filter for this
            // refresh so the user still sees forecasts. Points without a
            // resolved elevation get treated as "unknown" below.
          }
        }

        // 2. Classify and pick the shore band. Unknown elevations (e.g.
        //    elevation API failed) fall through as land=0/sea=0 — we treat
        //    them as kept so we don't strand the user with an empty map.
        const enriched: PointWithElev[] = points.map((p) => ({
          lat: p.lat,
          lon: p.lon,
          elevation: elevByKey.get(`${p.lat}_${p.lon}`) ?? NaN,
        }));
        const known = enriched.filter((p) => isFinite(p.elevation));
        const land = known.filter((p) => p.elevation > 0);
        const sea = known.filter((p) => p.elevation <= 0);
        const bandKm = shoreBandForStep(step);
        const kept: PointWithElev[] = enriched.filter((p) => {
          if (!isFinite(p.elevation)) return true;
          return isNearShore(p, land, sea, bandKm);
        });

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

        if (missing.length === 0 || stillCooling) {
          setState((s) => ({
            ...s,
            cells: cached,
            step,
            baseTime: cached[0]?.hourly.time ?? s.baseTime,
            loading: false,
            rateLimitedUntil: stillCooling ? s.rateLimitedUntil : null,
            error: stillCooling ? s.error : null,
          }));
          return;
        }

        setState((s) => ({ ...s, loading: true, error: null, step }));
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
            step,
            baseTime: cells[0]?.hourly.time ?? [],
          });
        } catch (e) {
          if (reqId !== reqIdRef.current) return;
          if (e instanceof RateLimitError) {
            setState({
              cells: cached,
              loading: false,
              error:
                "Rate-limited by Open-Meteo. Pausing fetches for 60s — cached cells still shown.",
              rateLimitedUntil: Date.now() + RATE_LIMIT_COOLDOWN_MS,
              step,
              baseTime: cached[0]?.hourly.time ?? [],
            });
          } else {
            setState({
              cells: cached,
              loading: false,
              error: String(e),
              rateLimitedUntil: null,
              step,
              baseTime: cached[0]?.hourly.time ?? [],
            });
          }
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
