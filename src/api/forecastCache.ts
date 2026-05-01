import type { HourlyForecast } from "../types";

// Open-Meteo updates its forecast hourly, so caching for 30 min is safe
// and dramatically reduces request volume during a session — and across
// reloads thanks to localStorage persistence.
const TTL_MS = 30 * 60 * 1000;
// v3 also stores elevation alongside the hourly forecast.
const STORAGE_KEY = "kewing.forecastCache.v3";
const FLUSH_DEBOUNCE_MS = 1500;

interface Entry {
  hourly: HourlyForecast;
  elevation: number;
  fetchedAt: number;
}

const store = new Map<string, Entry>();
let flushTimer: number | null = null;
let loaded = false;

function key(lat: number, lon: number): string {
  return `${lat.toFixed(3)}_${lon.toFixed(3)}`;
}

function loadFromStorage(): void {
  if (loaded) return;
  loaded = true;
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, Entry>;
    const now = Date.now();
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.fetchedAt === "number" && now - v.fetchedAt < TTL_MS) {
        store.set(k, v);
      }
    }
  } catch {
    // Corrupt cache — start fresh.
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
}

function scheduleFlush(): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  if (flushTimer) window.clearTimeout(flushTimer);
  flushTimer = window.setTimeout(flushNow, FLUSH_DEBOUNCE_MS);
}

function flushNow(): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const obj: Record<string, Entry> = {};
    for (const [k, v] of store) obj[k] = v;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
  } catch (e) {
    // Quota exceeded — drop oldest half and retry once.
    const entries = [...store.entries()].sort(
      (a, b) => a[1].fetchedAt - b[1].fetchedAt,
    );
    const drop = Math.floor(entries.length / 2);
    for (let i = 0; i < drop; i++) store.delete(entries[i][0]);
    try {
      const obj: Record<string, Entry> = {};
      for (const [k, v] of store) obj[k] = v;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch {
      /* give up; in-memory still works */
    }
  }
}

export interface CachedCell {
  hourly: HourlyForecast;
  elevation: number;
}

export function getCached(lat: number, lon: number): CachedCell | null {
  loadFromStorage();
  const k = key(lat, lon);
  const e = store.get(k);
  if (!e) return null;
  if (Date.now() - e.fetchedAt > TTL_MS) {
    store.delete(k);
    scheduleFlush();
    return null;
  }
  return { hourly: e.hourly, elevation: e.elevation };
}

export function putCached(
  lat: number,
  lon: number,
  hourly: HourlyForecast,
  elevation: number,
): void {
  loadFromStorage();
  store.set(key(lat, lon), { hourly, elevation, fetchedAt: Date.now() });
  scheduleFlush();
}

export function cacheSize(): number {
  loadFromStorage();
  return store.size;
}
