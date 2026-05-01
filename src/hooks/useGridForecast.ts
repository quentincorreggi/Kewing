import { useEffect, useRef, useState } from "react";
import { fetchGridForecast, RateLimitError } from "../api/openMeteo";
import { getCached, putCached } from "../api/forecastCache";
import { gridForBounds, stepForZoom } from "../utils/grid";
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
      const step = stepForZoom(zoom);
      // Open-Meteo's free tier is 600 API calls/min and 10k/day — each
      // location counts as one call. 200 cells per viewport keeps a single
      // refresh well under the per-minute budget while letting the grid
      // actually honour `step` at high zoom (where 40 points capped us at
      // ~6×6 regardless of zoom level). Combined with the 30-min cache,
      // a normal panning session stays comfortably below the daily quota.
      const points = gridForBounds(bounds, step, 200);

      // Partition into cached vs missing.
      const cached: GridCell[] = [];
      const missing: { lat: number; lon: number }[] = [];
      for (const p of points) {
        const hit = getCached(p.lat, p.lon);
        if (hit)
          cached.push({
            lat: p.lat,
            lon: p.lon,
            elevation: hit.elevation,
            hourly: hit.hourly,
          });
        else missing.push(p);
      }

      // If we're still inside a rate-limit cooldown, render whatever we have
      // cached and skip the network call entirely.
      const now = Date.now();
      const stillCooling =
        state.rateLimitedUntil != null && now < state.rateLimitedUntil;

      if (missing.length === 0 || stillCooling) {
        setState((s) => ({
          ...s,
          cells: cached,
          step,
          baseTime: cached[0]?.hourly.time ?? s.baseTime,
          loading: false,
          // Don't clobber rateLimitedUntil while it's still active.
          rateLimitedUntil: stillCooling ? s.rateLimitedUntil : null,
          error: stillCooling ? s.error : null,
        }));
        return;
      }

      const reqId = ++reqIdRef.current;
      setState((s) => ({ ...s, loading: true, error: null, step }));

      fetchGridForecast(missing, 7)
        .then((fresh) => {
          if (reqId !== reqIdRef.current) return;
          for (const c of fresh) putCached(c.lat, c.lon, c.hourly, c.elevation);
          const cells = [...cached, ...fresh];
          setState({
            cells,
            loading: false,
            error: null,
            rateLimitedUntil: null,
            step,
            baseTime: cells[0]?.hourly.time ?? [],
          });
        })
        .catch((e) => {
          if (reqId !== reqIdRef.current) return;
          if (e instanceof RateLimitError) {
            setState({
              cells: cached,
              loading: false,
              error: "Rate-limited by Open-Meteo. Pausing fetches for 60s — cached cells still shown.",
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
        });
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
