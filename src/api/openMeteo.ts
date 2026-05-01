import type { HourlyForecast } from "../types";

const BASE = "https://api.open-meteo.com/v1/forecast";
const ELEVATION_BASE = "https://api.open-meteo.com/v1/elevation";

// Detail panel needs everything (per-point click).
const DETAIL_VARS = [
  "temperature_2m",
  "apparent_temperature",
  "wind_speed_10m",
  "wind_gusts_10m",
  "wind_direction_10m",
  "cloud_cover",
  "uv_index",
  "precipitation",
].join(",");

// Grid needs what overlays render, plus gusts so each arrow can show
// avg/gust knots. Apparent temp / precip stay out to keep payloads small.
const GRID_VARS = [
  "temperature_2m",
  "wind_speed_10m",
  "wind_gusts_10m",
  "wind_direction_10m",
  "cloud_cover",
  "uv_index",
].join(",");

interface RawHourly {
  time: string[];
  temperature_2m?: number[];
  apparent_temperature?: number[];
  wind_speed_10m?: number[];
  wind_gusts_10m?: number[];
  wind_direction_10m?: number[];
  cloud_cover?: number[];
  uv_index?: number[];
  precipitation?: number[];
}

interface RawResponseSingle {
  latitude: number;
  longitude: number;
  elevation?: number;
  hourly: RawHourly;
}

type RawResponse = RawResponseSingle | RawResponseSingle[];

export class RateLimitError extends Error {
  constructor() {
    super("Open-Meteo rate limit (429). Try again in a minute.");
    this.name = "RateLimitError";
  }
}

function toForecast(raw: RawHourly): HourlyForecast {
  const len = raw.time.length;
  const empty = new Array(len).fill(NaN);
  return {
    time: raw.time,
    temperature2m: raw.temperature_2m ?? empty,
    apparentTemperature: raw.apparent_temperature ?? empty,
    windSpeed10m: raw.wind_speed_10m ?? empty,
    windGusts10m: raw.wind_gusts_10m ?? empty,
    windDirection10m: raw.wind_direction_10m ?? empty,
    cloudCover: raw.cloud_cover ?? empty,
    uvIndex: raw.uv_index ?? empty,
    precipitation: raw.precipitation ?? empty,
  };
}

function buildUrl(
  lats: number[],
  lons: number[],
  days: number,
  vars: string,
): string {
  const params = new URLSearchParams({
    latitude: lats.map((v) => v.toFixed(4)).join(","),
    longitude: lons.map((v) => v.toFixed(4)).join(","),
    hourly: vars,
    wind_speed_unit: "kn",
    timezone: "auto",
    forecast_days: String(days),
    // best_match auto-picks AROME HD (1.5 km) for Western Europe in the
    // short range and transitions to AROME (2.5 km) / ARPEGE / ICON / GFS
    // for longer ranges and other regions. Setting it explicitly makes
    // intent obvious and lets us swap to e.g. `meteofrance_arome_france_hd`
    // later if we want to force the high-res tier.
    models: "best_match",
  });
  return `${BASE}?${params.toString()}`;
}

async function getJson(url: string): Promise<RawResponse> {
  const res = await fetch(url);
  if (res.status === 429) throw new RateLimitError();
  if (!res.ok) throw new Error(`Open-Meteo error ${res.status}`);
  return (await res.json()) as RawResponse;
}

/**
 * Batched elevation lookup. Used to classify grid points (land vs water)
 * before deciding which ones are worth fetching a forecast for. Elevation
 * data is static, so the result is meant to live in a long-lived cache.
 */
export async function fetchElevation(
  points: { lat: number; lon: number }[],
): Promise<number[]> {
  if (points.length === 0) return [];
  const CHUNK = 100;
  const out: number[] = [];
  for (let i = 0; i < points.length; i += CHUNK) {
    const chunk = points.slice(i, i + CHUNK);
    const params = new URLSearchParams({
      latitude: chunk.map((p) => p.lat.toFixed(4)).join(","),
      longitude: chunk.map((p) => p.lon.toFixed(4)).join(","),
    });
    const res = await fetch(`${ELEVATION_BASE}?${params.toString()}`);
    if (res.status === 429) throw new RateLimitError();
    if (!res.ok) throw new Error(`Open-Meteo elevation error ${res.status}`);
    const data = (await res.json()) as { elevation: number | number[] };
    if (Array.isArray(data.elevation)) out.push(...data.elevation);
    else out.push(data.elevation);
  }
  return out;
}

export async function fetchForecast(
  lat: number,
  lon: number,
  days = 7,
): Promise<HourlyForecast> {
  const data = await getJson(buildUrl([lat], [lon], days, DETAIL_VARS));
  const single = Array.isArray(data) ? data[0] : data;
  return toForecast(single.hourly);
}

export interface GridFetchResult {
  lat: number; // requested coord, stable for caching
  lon: number;
  /** Model elevation in meters; <= 0 means the grid point is over water. */
  elevation: number;
  hourly: HourlyForecast;
}

export async function fetchGridForecast(
  points: { lat: number; lon: number }[],
  days = 7,
): Promise<GridFetchResult[]> {
  if (points.length === 0) return [];
  // 100 points per call keeps URL well under 8 KB and stays as a single
  // request per viewport refresh, which matters for the per-minute quota.
  const CHUNK = 100;
  const chunks: { lat: number; lon: number }[][] = [];
  for (let i = 0; i < points.length; i += CHUNK) {
    chunks.push(points.slice(i, i + CHUNK));
  }
  const responses = await Promise.all(
    chunks.map(async (chunk) => {
      const url = buildUrl(
        chunk.map((p) => p.lat),
        chunk.map((p) => p.lon),
        days,
        GRID_VARS,
      );
      const data = await getJson(url);
      const arr = Array.isArray(data) ? data : [data];
      // Open-Meteo preserves request order; pair with requested coords so
      // cache keys stay stable across runs (response coords are snapped to
      // the model grid and would jitter our cache).
      return arr.map((entry, i) => ({
        lat: chunk[i]?.lat ?? entry.latitude,
        lon: chunk[i]?.lon ?? entry.longitude,
        elevation: entry.elevation ?? 0,
        hourly: toForecast(entry.hourly),
      }));
    }),
  );
  return responses.flat();
}
