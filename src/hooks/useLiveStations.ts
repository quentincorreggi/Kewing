import { useEffect, useState } from "react";
import { fetchPioupiouStations } from "../api/pioupiou";
import type { LiveStation } from "../api/pioupiou";

const REFRESH_MS = 5 * 60_000;
const STORAGE_KEY = "kewing.liveStations.v1";
const STALE_MS = 15 * 60_000; // hide stations whose last measurement is older

interface CachedPayload {
  fetchedAt: number;
  stations: LiveStation[];
}

interface State {
  stations: LiveStation[];
  loading: boolean;
  error: string | null;
  fetchedAt: number | null;
}

const INITIAL: State = {
  stations: [],
  loading: false,
  error: null,
  fetchedAt: null,
};

function loadCache(): CachedPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CachedPayload;
  } catch {
    return null;
  }
}

function saveCache(payload: CachedPayload): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* ignore quota errors — in-memory still works */
  }
}

export function useLiveStations(enabled: boolean): State {
  const [state, setState] = useState<State>(() => {
    const cached = loadCache();
    if (!cached) return INITIAL;
    return {
      stations: cached.stations,
      loading: false,
      error: null,
      fetchedAt: cached.fetchedAt,
    };
  });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: number | null = null;

    async function load() {
      setState((s) => ({ ...s, loading: true }));
      try {
        const stations = await fetchPioupiouStations();
        if (cancelled) return;
        const fetchedAt = Date.now();
        setState({ stations, loading: false, error: null, fetchedAt });
        saveCache({ fetchedAt, stations });
      } catch (e) {
        if (cancelled) return;
        setState((s) => ({ ...s, loading: false, error: String(e) }));
      }
    }

    // Skip the initial fetch if cached payload is fresh enough.
    const cached = state.fetchedAt;
    if (!cached || Date.now() - cached > REFRESH_MS) {
      void load();
    }
    timer = window.setInterval(load, REFRESH_MS);

    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return state;
}

export function isStationFresh(s: LiveStation): boolean {
  if (!s.observedAt) return false;
  const age = Date.now() - new Date(s.observedAt).getTime();
  return age >= 0 && age < STALE_MS;
}
