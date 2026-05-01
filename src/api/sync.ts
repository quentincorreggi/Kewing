import { createClient, SupabaseClient } from "@supabase/supabase-js";
import type { Spot } from "../types";

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const SYNC_CONFIGURED = Boolean(URL && KEY);

let client: SupabaseClient | null = null;
function getClient(): SupabaseClient {
  if (!SYNC_CONFIGURED) {
    throw new Error(
      "Sync is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.",
    );
  }
  if (!client) client = createClient(URL!, KEY!, { auth: { persistSession: false } });
  return client;
}

const TABLE = "user_data";

export interface SyncPayload {
  customSpots: Spot[];
  favoriteIds: string[];
}

export interface PullResult {
  payload: SyncPayload;
  updatedAt: string;
}

export async function pull(code: string): Promise<PullResult | null> {
  const { data, error } = await getClient()
    .from(TABLE)
    .select("data, updated_at")
    .eq("code", code)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    payload: data.data as SyncPayload,
    updatedAt: data.updated_at as string,
  };
}

export async function push(
  code: string,
  payload: SyncPayload,
): Promise<string> {
  const updatedAt = new Date().toISOString();
  const { data, error } = await getClient()
    .from(TABLE)
    .upsert(
      { code, data: payload, updated_at: updatedAt },
      { onConflict: "code" },
    )
    .select("updated_at")
    .single();
  if (error) throw error;
  return (data?.updated_at as string) ?? updatedAt;
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I, O, 0, 1

export function generateCode(): string {
  const buf = new Uint8Array(12);
  crypto.getRandomValues(buf);
  let raw = "";
  for (const b of buf) raw += ALPHABET[b % ALPHABET.length];
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizeCode(input: string): string {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-9]/g, "");
  if (cleaned.length !== 12) return cleaned;
  return `${cleaned.slice(0, 4)}-${cleaned.slice(4, 8)}-${cleaned.slice(8, 12)}`;
}
