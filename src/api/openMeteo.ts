import type { HourlyForecast } from "../types";

const BASE = "https://api.open-meteo.com/v1/forecast";

const HOURLY_VARS = [
  "temperature_2m",
  "apparent_temperature",
  "wind_speed_10m",
  "wind_gusts_10m",
  "wind_direction_10m",
  "cloud_cover",
  "uv_index",
  "precipitation",
].join(",");

interface RawHourly {
  time: string[];
  temperature_2m: number[];
  apparent_temperature: number[];
  wind_speed_10m: number[];
  wind_gusts_10m: number[];
  wind_direction_10m: number[];
  cloud_cover: number[];
  uv_index: number[];
  precipitation: number[];
}

interface RawResponseSingle {
  latitude: number;
  longitude: number;
  hourly: RawHourly;
}

type RawResponse = RawResponseSingle | RawResponseSingle[];

function toForecast(raw: RawHourly): HourlyForecast {
  return {
    time: raw.time,
    temperature2m: raw.temperature_2m,
    apparentTemperature: raw.apparent_temperature,
    windSpeed10m: raw.wind_speed_10m,
    windGusts10m: raw.wind_gusts_10m,
    windDirection10m: raw.wind_direction_10m,
    cloudCover: raw.cloud_cover,
    uvIndex: raw.uv_index,
    precipitation: raw.precipitation,
  };
}

function buildUrl(lats: number[], lons: number[], days: number): string {
  const params = new URLSearchParams({
    latitude: lats.map((v) => v.toFixed(4)).join(","),
    longitude: lons.map((v) => v.toFixed(4)).join(","),
    hourly: HOURLY_VARS,
    wind_speed_unit: "kn",
    timezone: "auto",
    forecast_days: String(days),
  });
  return `${BASE}?${params.toString()}`;
}

export async function fetchForecast(
  lat: number,
  lon: number,
  days = 7,
): Promise<HourlyForecast> {
  const res = await fetch(buildUrl([lat], [lon], days));
  if (!res.ok) throw new Error(`Open-Meteo error ${res.status}`);
  const data = (await res.json()) as RawResponse;
  const single = Array.isArray(data) ? data[0] : data;
  return toForecast(single.hourly);
}

export async function fetchGridForecast(
  points: { lat: number; lon: number }[],
  days = 7,
): Promise<{ lat: number; lon: number; hourly: HourlyForecast }[]> {
  if (points.length === 0) return [];
  // Open-Meteo accepts multi-location queries via comma-separated lat/lon.
  // Cap each request at 80 points to stay well under URL/server limits.
  const CHUNK = 80;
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
      );
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Open-Meteo error ${res.status}`);
      const data = (await res.json()) as RawResponse;
      const arr = Array.isArray(data) ? data : [data];
      return arr.map((entry) => ({
        lat: entry.latitude,
        lon: entry.longitude,
        hourly: toForecast(entry.hourly),
      }));
    }),
  );
  return responses.flat();
}
