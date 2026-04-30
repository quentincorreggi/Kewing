export type LayerKind = "wind" | "temperature" | "sun";

export interface Spot {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  kind: "wingfoil" | "kitesurf" | "both";
  notes?: string;
}

export interface HourlyForecast {
  time: string[]; // ISO timestamps
  windSpeed10m: number[]; // knots
  windGusts10m: number[]; // knots
  windDirection10m: number[]; // degrees, meteorological
  temperature2m: number[]; // °C
  apparentTemperature: number[]; // °C
  cloudCover: number[]; // %
  uvIndex: number[];
  precipitation: number[]; // mm
}

export interface GridPoint {
  lat: number;
  lon: number;
  windSpeed: number; // knots, at selected hour
  windDirection: number; // degrees
  temperature: number; // °C
  cloudCover: number; // %
  uvIndex: number;
}
