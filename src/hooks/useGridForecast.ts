import { useEffect, useRef, useState } from "react";
import { fetchGridForecast, RateLimitError } from "../api/openMeteo";
import { getCached, putCached } from "../api/forecastCache";
import { gridForBounds, stepForZoom } from "../utils/grid";
import type { Bounds, LatLng } from "../utils/grid";
import {
  ensureCoastlineLoaded,
  signedDistanceToShoreKm,
} from "../utils/coastline";
import type { HourlyForecast } from "../types";

export interface GridCell {
  lat: number;
  lon: number;
  /** Model elevation (m), as reported by the forecast response. */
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
// Asymmetric shore band: 20 km inland, 10 km offshore. The shoreline is a
// fixed real-world geometry (Natural Earth 1:50m land polygons), so these
// thresholds stay valid at every zoom level — only the render density changes.
const LAND_BAND_KM = 20;
const SEA_BAND_KM = 10;

function inShoreBand(p: LatLng): boolean {
  const d = signedDistanceToShoreKm(p.lat, p.lon);
  if (!isFinite(d)) return false;
  // d < 0 → inland; d > 0 → offshore.
  return d >= -LAND_BAND_KM && d <= SEA_BAND_KM;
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
      // The render grid is now sized purely for visual density; the shore
      // filter runs on each grid point against the static coastline, so we
      // can budget more cells without paying for elevation calls.
      const grid = gridForBounds(bounds, desired, 400);
      const points = grid.points;
      const step = grid.step;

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
        setState((s) => ({ ...s, loading: true, error: null, step }));

        // Block on coastline data being available — first call awaits the
        // ~2.7 MB asset, every subsequent call resolves synchronously.
        try {
          await ensureCoastlineLoaded();
        } catch (e) {
          if (reqId !== reqIdRef.current) return;
          setState((s) => ({
            ...s,
            loading: false,
            error: `coastline data: ${String(e)}`,
            step,
          }));
          return;
        }
        if (reqId !== reqIdRef.current) return;

        const kept = points.filter(inShoreBand);

        // Resolve forecasts for kept points only.
        const cached: GridCell[] = [];
        const missing: LatLng[] = [];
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
            // During a rate-limit cooldown we have nothing fresh to fetch;
            // if the new viewport hadn't been fetched before, `cached` is
            // empty. Keep showing the previous cells in that case so the
            // user has context instead of staring at a blank map.
            cells: stillCooling && cached.length === 0 ? s.cells : cached,
            step,
            baseTime: cached[0]?.hourly.time ?? s.baseTime,
            loading: false,
            rateLimitedUntil: stillCooling ? s.rateLimitedUntil : null,
            error: stillCooling ? s.error : null,
          }));
          return;
        }

        try {
          const fresh = await fetchGridForecast(missing, 7);
          if (reqId !== reqIdRef.current) return;
          for (const c of fresh) {
            putCached(c.lat, c.lon, c.hourly, c.elevation);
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
