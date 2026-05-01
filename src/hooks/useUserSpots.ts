import { useCallback, useEffect, useMemo, useState } from "react";
import { SPOTS } from "../data/spots";
import type { Spot } from "../types";

const CUSTOM_KEY = "kewing.userSpots.v1";
const FAVORITES_KEY = "kewing.favoriteSpots.v1";

interface StoredCustom {
  spots: Spot[];
}

function readCustom(): Spot[] {
  if (typeof window === "undefined" || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredCustom;
    return Array.isArray(parsed.spots) ? parsed.spots : [];
  } catch {
    return [];
  }
}

function readFavorites(): Set<string> {
  if (typeof window === "undefined" || !window.localStorage) return new Set();
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as string[];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function writeCustom(spots: Spot[]): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(CUSTOM_KEY, JSON.stringify({ spots }));
  } catch {
    /* quota — ignore */
  }
}

function writeFavorites(ids: Set<string>): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(FAVORITES_KEY, JSON.stringify([...ids]));
  } catch {
    /* ignore */
  }
}

export interface UserSpotsState {
  /** Curated + custom, with `custom` flag set on user-added entries. */
  allSpots: Spot[];
  customSpots: Spot[];
  favoriteIds: Set<string>;
  favoriteSpots: Spot[];
  isFavorite: (id: string) => boolean;
  toggleFavorite: (id: string) => void;
  addCustom: (spot: Omit<Spot, "id" | "custom">) => Spot;
  updateCustom: (id: string, patch: Partial<Spot>) => void;
  removeCustom: (id: string) => void;
  /** Atomically replace all user-owned state (used by sync). */
  replaceAll: (next: { customSpots: Spot[]; favoriteIds: string[] }) => void;
}

export function useUserSpots(): UserSpotsState {
  const [customSpots, setCustomSpots] = useState<Spot[]>(() => readCustom());
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => readFavorites());

  useEffect(() => {
    writeCustom(customSpots);
  }, [customSpots]);

  useEffect(() => {
    writeFavorites(favoriteIds);
  }, [favoriteIds]);

  const allSpots = useMemo<Spot[]>(() => {
    const curated = SPOTS.map((s) => ({ ...s, custom: false }));
    const custom = customSpots.map((s) => ({ ...s, custom: true }));
    return [...curated, ...custom];
  }, [customSpots]);

  const favoriteSpots = useMemo(
    () => allSpots.filter((s) => favoriteIds.has(s.id)),
    [allSpots, favoriteIds],
  );

  const isFavorite = useCallback((id: string) => favoriteIds.has(id), [favoriteIds]);

  const toggleFavorite = useCallback((id: string) => {
    setFavoriteIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const addCustom = useCallback((draft: Omit<Spot, "id" | "custom">): Spot => {
    const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const spot: Spot = { ...draft, id, custom: true };
    setCustomSpots((prev) => [...prev, spot]);
    return spot;
  }, []);

  const updateCustom = useCallback((id: string, patch: Partial<Spot>) => {
    setCustomSpots((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...patch, id: s.id, custom: true } : s)),
    );
  }, []);

  const removeCustom = useCallback((id: string) => {
    setCustomSpots((prev) => prev.filter((s) => s.id !== id));
    setFavoriteIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const replaceAll = useCallback(
    (next: { customSpots: Spot[]; favoriteIds: string[] }) => {
      setCustomSpots(next.customSpots.map((s) => ({ ...s, custom: true })));
      setFavoriteIds(new Set(next.favoriteIds));
    },
    [],
  );

  return {
    allSpots,
    customSpots,
    favoriteIds,
    favoriteSpots,
    isFavorite,
    toggleFavorite,
    addCustom,
    updateCustom,
    removeCustom,
    replaceAll,
  };
}
