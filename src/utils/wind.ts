// Wingfoil-tuned wind color scale (knots).
// Below ~10 kn most wingers can't ride; 15-22 kn is the sweet spot;
// above 28 kn becomes expert / risky.
export interface WindBand {
  min: number; // knots, inclusive
  label: string;
  color: string;
}

export const WIND_BANDS: WindBand[] = [
  { min: 0, label: "<8", color: "#3a4a5e" }, // too light
  { min: 8, label: "8-12", color: "#4a90e2" }, // marginal
  { min: 12, label: "12-15", color: "#22c1c3" }, // entry
  { min: 15, label: "15-18", color: "#5dd35d" }, // sweet
  { min: 18, label: "18-22", color: "#c8e34a" }, // sweet+
  { min: 22, label: "22-28", color: "#f5a623" }, // strong
  { min: 28, label: "28-35", color: "#e74c3c" }, // expert
  { min: 35, label: "35+", color: "#9b34d1" }, // extreme
];

export function windColor(speedKn: number): string {
  let band = WIND_BANDS[0];
  for (const b of WIND_BANDS) {
    if (speedKn >= b.min) band = b;
  }
  return band.color;
}

export function windDirectionToCardinal(deg: number): string {
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
                "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  const idx = Math.round(((deg % 360) / 22.5)) % 16;
  return dirs[idx];
}

// Meteorological convention: wind_direction is the direction the wind is COMING FROM.
// For arrows we want the direction the wind is GOING TO, i.e. add 180°.
export function windFlowAngle(meteorologicalDeg: number): number {
  return (meteorologicalDeg + 180) % 360;
}

export function tempColor(c: number): string {
  // Cold blue → hot red, anchored at 0/15/30 °C.
  if (c <= -5) return "#1f4e9d";
  if (c <= 5) return "#3b82f6";
  if (c <= 12) return "#22c1c3";
  if (c <= 18) return "#5dd35d";
  if (c <= 24) return "#f5d24a";
  if (c <= 30) return "#f5a623";
  if (c <= 36) return "#e74c3c";
  return "#9b34d1";
}

export function sunColor(cloudCover: number): string {
  // 0% cloud → bright yellow; 100% → dark gray.
  if (cloudCover <= 10) return "#ffd84a";
  if (cloudCover <= 30) return "#ffe680";
  if (cloudCover <= 50) return "#e0e0c0";
  if (cloudCover <= 70) return "#b0b0b0";
  if (cloudCover <= 90) return "#7d8590";
  return "#4b5563";
}
