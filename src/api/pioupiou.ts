// Pioupiou — community network of solar-powered ultrasonic wind stations
// installed at paragliding / kitesurf / wingfoil spots, mostly in France
// and Western Europe. Public API, no auth, ~CC BY 4.0 attribution.
// Docs: https://developers.pioupiou.fr/

const ALL_URL = "https://api.pioupiou.fr/v1/live-with-meta/all";

interface RawStation {
  id: number;
  meta?: {
    name?: string;
    description?: string;
    picture?: string;
    date?: string;
    rating?: { upvotes?: number; downvotes?: number };
  };
  location?: {
    latitude?: number;
    longitude?: number;
    date?: string;
    success?: boolean;
  };
  measurements?: {
    date?: string;
    pressure?: number | null;
    wind_heading?: number | null;
    wind_speed_avg?: number | null;
    wind_speed_max?: number | null;
    wind_speed_min?: number | null;
  };
  status?: {
    date?: string;
    snr?: number;
    state?: string; // "on" / "off"
  };
}

interface RawResponse {
  data?: RawStation[];
  attribution?: string;
  license?: string;
}

export interface LiveStation {
  id: number;
  name: string;
  lat: number;
  lon: number;
  // Knots (Pioupiou reports km/h). NaN if missing.
  windAvg: number;
  windMin: number;
  windMax: number;
  windHeading: number; // meteorological "from" degrees, NaN if missing
  observedAt: string | null; // ISO; may be null if never measured
  online: boolean;
  attribution?: string;
}

const KMH_TO_KN = 0.539957;

export async function fetchPioupiouStations(): Promise<LiveStation[]> {
  const res = await fetch(ALL_URL);
  if (!res.ok) throw new Error(`Pioupiou error ${res.status}`);
  const data = (await res.json()) as RawResponse;
  const out: LiveStation[] = [];
  const attr = data.attribution;
  for (const s of data.data ?? []) {
    const lat = s.location?.latitude;
    const lon = s.location?.longitude;
    if (typeof lat !== "number" || typeof lon !== "number") continue;
    if (s.location?.success === false) continue;
    out.push({
      id: s.id,
      name: s.meta?.name?.trim() || `Pioupiou #${s.id}`,
      lat,
      lon,
      windAvg: numKn(s.measurements?.wind_speed_avg),
      windMin: numKn(s.measurements?.wind_speed_min),
      windMax: numKn(s.measurements?.wind_speed_max),
      windHeading:
        typeof s.measurements?.wind_heading === "number"
          ? s.measurements.wind_heading
          : NaN,
      observedAt: s.measurements?.date ?? null,
      online: (s.status?.state ?? "on") === "on",
      attribution: attr,
    });
  }
  return out;
}

function numKn(v: number | null | undefined): number {
  if (typeof v !== "number" || !isFinite(v)) return NaN;
  return v * KMH_TO_KN;
}
