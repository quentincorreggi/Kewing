// Elevation never changes, so we cache it forever (no TTL) and persist to
// localStorage. This is the lookup that lets us decide whether a grid point
// is worth a forecast fetch — by the time the user has scrolled around an
// area once, repeated visits cost zero elevation calls.

const STORAGE_KEY = "kewing.elevationCache.v1";
const FLUSH_DEBOUNCE_MS = 1500;

const store = new Map<string, number>();
let flushTimer: number | null = null;
let loaded = false;

function key(lat: number, lon: number): string {
  return `${lat.toFixed(3)}_${lon.toFixed(3)}`;
}

function load(): void {
  if (loaded) return;
  loaded = true;
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, number>;
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "number") store.set(k, v);
    }
  } catch {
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
    const obj: Record<string, number> = {};
    for (const [k, v] of store) obj[k] = v;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Quota exceeded — drop oldest half (insertion order proxy) and retry.
    const keys = [...store.keys()];
    const drop = Math.floor(keys.length / 2);
    for (let i = 0; i < drop; i++) store.delete(keys[i]);
    try {
      const obj: Record<string, number> = {};
      for (const [k, v] of store) obj[k] = v;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch {
      /* in-memory still works */
    }
  }
}

export function getElevation(lat: number, lon: number): number | null {
  load();
  const v = store.get(key(lat, lon));
  return v == null ? null : v;
}

export function putElevation(lat: number, lon: number, elevation: number): void {
  load();
  store.set(key(lat, lon), elevation);
  scheduleFlush();
}
