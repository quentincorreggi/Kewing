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

        let elevRateLimited = false;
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
              elevRateLimited = true;
            }
            // Fall through with whatever elevations we already had cached.
            // Cells without elevation will be treated as "unknown" by the
            // filter below, and we'll still surface any cached forecasts
            // we already have for the viewport.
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
        // The filter needs both classes to be meaningful — otherwise
        // isNearShore drops every cell because there's nothing of the
        // opposite class to bridge to. This happens when the viewport is
        // entirely over land or entirely over water, OR when most cells
        // haven't had their elevation fetched yet (e.g. fresh viewport
        // during a rate-limit cooldown).
        const haveBothClasses = land.length > 0 && sea.length > 0;
        const kept: PointWithElev[] = haveBothClasses
          ? enriched.filter((p) => {
              if (!isFinite(p.elevation)) return true;
              return isNearShore(p, land, sea, bandKm);
            })
          : enriched;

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
            step,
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
            step,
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
