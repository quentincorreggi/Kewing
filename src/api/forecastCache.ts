import type { HourlyForecast } from "../types";

// Open-Meteo updates its forecast hourly, so caching results for 30 min
// is safe and dramatically reduces request volume during a session.
const TTL_MS = 30 * 60 * 1000;

interface Entry {
  hourly: HourlyForecast;
  fetchedAt: number;
}

const store = new Map<string, Entry>();

function key(lat: number, lon: number): string {
  return `${lat.toFixed(3)}_${lon.toFixed(3)}`;
}

export function getCached(lat: number, lon: number): HourlyForecast | null {
  const e = store.get(key(lat, lon));
  if (!e) return null;
  if (Date.now() - e.fetchedAt > TTL_MS) {
    store.delete(key(lat, lon));
    return null;
  }
  return e.hourly;
}

export function putCached(lat: number, lon: number, hourly: HourlyForecast): void {
  store.set(key(lat, lon), { hourly, fetchedAt: Date.now() });
}

export function cacheSize(): number {
  return store.size;
}
