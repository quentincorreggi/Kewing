import { useEffect, useMemo, useRef, useState } from "react";
import { fetchGridForecast, RateLimitError } from "../api/openMeteo";
import { getCached, putCached } from "../api/forecastCache";
import type { HourlyForecast, Spot } from "../types";

export interface SpotForecast {
  spot: Spot;
  hourly: HourlyForecast | null;
}

export interface SpotsForecastState {
  byId: Map<string, HourlyForecast>;
  loading: boolean;
  error: string | null;
}

const COOLDOWN_MS = 60_000;

/**
 * Fetches hourly forecasts for an arbitrary list of spots, leveraging the
 * shared in-memory + localStorage forecast cache so that spots already
 * fetched by the grid layer or detail panel don't trigger a network call.
 */
export function useSpotsForecast(spots: Spot[]): SpotsForecastState {
  const [byId, setById] = useState<Map<string, HourlyForecast>>(() => new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cooldownUntilRef = useRef<number>(0);
  const reqIdRef = useRef(0);

  // Stabilize the dependency: we only need to refetch when the set of
  // (id, lat, lon) changes — not on every render that produces new objects.
  const key = useMemo(
    () =>
      spots
        .map((s) => `${s.id}@${s.lat.toFixed(3)},${s.lon.toFixed(3)}`)
        .sort()
        .join("|"),
    [spots],
  );

  useEffect(() => {
    if (spots.length === 0) {
      setById(new Map());
      setLoading(false);
      setError(null);
      return;
    }

    const reqId = ++reqIdRef.current;
    const next = new Map<string, HourlyForecast>();
    const missing: { id: string; lat: number; lon: number }[] = [];
    for (const s of spots) {
      const hit = getCached(s.lat, s.lon);
      if (hit) next.set(s.id, hit.hourly);
      else missing.push({ id: s.id, lat: s.lat, lon: s.lon });
    }

    setById(next);

    if (missing.length === 0) {
      setLoading(false);
      setError(null);
      return;
    }

    if (Date.now() < cooldownUntilRef.current) {
      setError("Forecast rate-limited; using cached data.");
      return;
    }

    setLoading(true);
    setError(null);

    fetchGridForecast(
      missing.map((m) => ({ lat: m.lat, lon: m.lon })),
      7,
    )
      .then((results) => {
        if (reqId !== reqIdRef.current) return;
        const merged = new Map(next);
        results.forEach((r, i) => {
          const id = missing[i]?.id;
          if (!id) return;
          putCached(r.lat, r.lon, r.hourly, r.elevation);
          merged.set(id, r.hourly);
        });
        setById(merged);
        setLoading(false);
      })
      .catch((e) => {
        if (reqId !== reqIdRef.current) return;
        if (e instanceof RateLimitError) {
          cooldownUntilRef.current = Date.now() + COOLDOWN_MS;
          setError("Open-Meteo rate-limited; showing cached spots only.");
        } else {
          setError(String(e));
        }
        setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { byId, loading, error };
}
