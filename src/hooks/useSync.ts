import { useCallback, useEffect, useRef, useState } from "react";
import {
  generateCode,
  normalizeCode,
  pull,
  push,
  SYNC_CONFIGURED,
  type SyncPayload,
} from "../api/sync";
import type { Spot } from "../types";

const CODE_KEY = "kewing.syncCode.v1";
const LOCAL_UPDATED_KEY = "kewing.syncLocalUpdatedAt.v1";
const PUSH_DEBOUNCE_MS = 1500;

export type SyncStatus = "idle" | "syncing" | "synced" | "error" | "disabled";

interface State {
  customSpots: Spot[];
  favoriteIds: string[];
}

interface Args {
  state: State;
  /** Replace local state with a remote payload. */
  replaceAll: (payload: SyncPayload) => void;
}

export interface UseSyncResult {
  enabled: boolean;
  code: string | null;
  status: SyncStatus;
  lastSyncedAt: string | null;
  error: string | null;
  /** Generate a brand-new code, persist it, and push current state. */
  createCode: () => Promise<string>;
  /** Adopt an existing code; pulls remote and replaces local if found. */
  useCode: (code: string) => Promise<{ pulled: boolean }>;
  /** Stop syncing on this device (keeps local data). */
  disconnect: () => void;
  /** Force a one-shot push of the current state. */
  pushNow: () => Promise<void>;
}

function readCode(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(CODE_KEY);
}

function writeCode(code: string | null): void {
  if (typeof window === "undefined") return;
  if (code) window.localStorage.setItem(CODE_KEY, code);
  else window.localStorage.removeItem(CODE_KEY);
}

function readLocalUpdatedAt(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(LOCAL_UPDATED_KEY);
}

function writeLocalUpdatedAt(ts: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(LOCAL_UPDATED_KEY, ts);
}

function stateKey(s: State): string {
  // Cheap structural hash: ids + counts + a content fingerprint of customs.
  return [
    s.customSpots
      .map((c) => `${c.id}:${c.name}:${c.symbol ?? ""}:${c.favoriteWindDeg ?? ""}:${c.lat.toFixed(4)}:${c.lon.toFixed(4)}:${c.notes ?? ""}`)
      .sort()
      .join("|"),
    [...s.favoriteIds].sort().join(","),
  ].join("##");
}

export function useSync({ state, replaceAll }: Args): UseSyncResult {
  const [code, setCode] = useState<string | null>(() =>
    SYNC_CONFIGURED ? readCode() : null,
  );
  const [status, setStatus] = useState<SyncStatus>(
    SYNC_CONFIGURED ? "idle" : "disabled",
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Track the last state we pushed so we don't push on every render.
  const lastPushedKeyRef = useRef<string | null>(null);
  // True until the initial pull resolves — prevents pushing stale local data
  // before we know what's on the server.
  const pulledOnceRef = useRef<boolean>(!code);
  // Avoid feedback loops: when we replace local state from a pull, the next
  // state-change effect tick should not immediately re-push.
  const skipNextPushRef = useRef<boolean>(false);
  const pushTimerRef = useRef<number | null>(null);

  // ----- pull on mount (or when adopting a new code) -----
  useEffect(() => {
    if (!SYNC_CONFIGURED || !code) return;
    let cancelled = false;
    setStatus("syncing");
    setError(null);
    pull(code)
      .then(async (remote) => {
        if (cancelled) return;
        if (!remote) {
          // First time using this code — push current local state up.
          const ts = await push(code, {
            customSpots: state.customSpots,
            favoriteIds: state.favoriteIds,
          });
          writeLocalUpdatedAt(ts);
          setLastSyncedAt(ts);
          lastPushedKeyRef.current = stateKey(state);
        } else {
          const localUpdatedAt = readLocalUpdatedAt();
          const remoteIsNewer =
            !localUpdatedAt ||
            new Date(remote.updatedAt).getTime() >
              new Date(localUpdatedAt).getTime();
          if (remoteIsNewer) {
            skipNextPushRef.current = true;
            replaceAll(remote.payload);
            writeLocalUpdatedAt(remote.updatedAt);
            lastPushedKeyRef.current = stateKey({
              customSpots: remote.payload.customSpots,
              favoriteIds: remote.payload.favoriteIds,
            });
          } else {
            // Local is ahead; push it.
            const ts = await push(code, {
              customSpots: state.customSpots,
              favoriteIds: state.favoriteIds,
            });
            writeLocalUpdatedAt(ts);
            lastPushedKeyRef.current = stateKey(state);
          }
          setLastSyncedAt(remote.updatedAt);
        }
        pulledOnceRef.current = true;
        setStatus("synced");
      })
      .catch((e) => {
        if (cancelled) return;
        setStatus("error");
        setError(String(e?.message ?? e));
      });
    return () => {
      cancelled = true;
    };
    // We intentionally only depend on `code` — pulls happen when adopting a code,
    // not on every state change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // ----- debounced push when state changes -----
  useEffect(() => {
    if (!SYNC_CONFIGURED || !code || !pulledOnceRef.current) return;
    if (skipNextPushRef.current) {
      skipNextPushRef.current = false;
      lastPushedKeyRef.current = stateKey(state);
      return;
    }
    const key = stateKey(state);
    if (key === lastPushedKeyRef.current) return;
    if (pushTimerRef.current) window.clearTimeout(pushTimerRef.current);
    setStatus("syncing");
    pushTimerRef.current = window.setTimeout(() => {
      push(code, {
        customSpots: state.customSpots,
        favoriteIds: state.favoriteIds,
      })
        .then((ts) => {
          writeLocalUpdatedAt(ts);
          lastPushedKeyRef.current = key;
          setLastSyncedAt(ts);
          setStatus("synced");
          setError(null);
        })
        .catch((e) => {
          setStatus("error");
          setError(String(e?.message ?? e));
        });
    }, PUSH_DEBOUNCE_MS);
    return () => {
      if (pushTimerRef.current) window.clearTimeout(pushTimerRef.current);
    };
  }, [code, state]);

  const createCode = useCallback(async (): Promise<string> => {
    if (!SYNC_CONFIGURED) throw new Error("Sync is not configured.");
    const newCode = generateCode();
    setStatus("syncing");
    setError(null);
    try {
      const ts = await push(newCode, {
        customSpots: state.customSpots,
        favoriteIds: state.favoriteIds,
      });
      writeCode(newCode);
      writeLocalUpdatedAt(ts);
      pulledOnceRef.current = true;
      lastPushedKeyRef.current = stateKey(state);
      setCode(newCode);
      setLastSyncedAt(ts);
      setStatus("synced");
      return newCode;
    } catch (e) {
      setStatus("error");
      setError(String((e as Error)?.message ?? e));
      throw e;
    }
  }, [state]);

  const useCodeFn = useCallback(
    async (raw: string): Promise<{ pulled: boolean }> => {
      if (!SYNC_CONFIGURED) throw new Error("Sync is not configured.");
      const normalized = normalizeCode(raw);
      if (normalized.replace(/-/g, "").length !== 12) {
        throw new Error("Invalid code format. Expected 12 letters/digits.");
      }
      setStatus("syncing");
      setError(null);
      try {
        const remote = await pull(normalized);
        if (remote) {
          skipNextPushRef.current = true;
          replaceAll(remote.payload);
          writeCode(normalized);
          writeLocalUpdatedAt(remote.updatedAt);
          pulledOnceRef.current = true;
          lastPushedKeyRef.current = stateKey({
            customSpots: remote.payload.customSpots,
            favoriteIds: remote.payload.favoriteIds,
          });
          setCode(normalized);
          setLastSyncedAt(remote.updatedAt);
          setStatus("synced");
          return { pulled: true };
        }
        // No remote yet under this code: push current local state up.
        const ts = await push(normalized, {
          customSpots: state.customSpots,
          favoriteIds: state.favoriteIds,
        });
        writeCode(normalized);
        writeLocalUpdatedAt(ts);
        pulledOnceRef.current = true;
        lastPushedKeyRef.current = stateKey(state);
        setCode(normalized);
        setLastSyncedAt(ts);
        setStatus("synced");
        return { pulled: false };
      } catch (e) {
        setStatus("error");
        setError(String((e as Error)?.message ?? e));
        throw e;
      }
    },
    [state, replaceAll],
  );

  const disconnect = useCallback(() => {
    writeCode(null);
    setCode(null);
    setStatus("idle");
    setError(null);
    setLastSyncedAt(null);
    pulledOnceRef.current = true;
    lastPushedKeyRef.current = null;
  }, []);

  const pushNow = useCallback(async () => {
    if (!SYNC_CONFIGURED || !code) return;
    setStatus("syncing");
    try {
      const ts = await push(code, {
        customSpots: state.customSpots,
        favoriteIds: state.favoriteIds,
      });
      writeLocalUpdatedAt(ts);
      lastPushedKeyRef.current = stateKey(state);
      setLastSyncedAt(ts);
      setStatus("synced");
      setError(null);
    } catch (e) {
      setStatus("error");
      setError(String((e as Error)?.message ?? e));
    }
  }, [code, state]);

  return {
    enabled: SYNC_CONFIGURED,
    code,
    status,
    lastSyncedAt,
    error,
    createCode,
    useCode: useCodeFn,
    disconnect,
    pushNow,
  };
}
