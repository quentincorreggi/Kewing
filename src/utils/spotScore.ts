import type { Spot } from "../types";

const DEFAULT_TOLERANCE = 60;

/**
 * Smallest unsigned angular difference between two compass headings (0..360).
 * Result is in [0, 180].
 */
export function angleDelta(a: number, b: number): number {
  const d = Math.abs(((a - b) % 360) + 360) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * Wind speed score in [0, 1]: peaks at 17.5 kn (mid wingfoil sweet spot),
 * tapers below 8 kn (under-powered) and above 32 kn (overpowered).
 */
export function speedScore(kn: number): number {
  if (!isFinite(kn) || kn < 0) return 0;
  if (kn < 8) return Math.max(0, kn / 8) * 0.35;
  if (kn <= 17.5) return 0.35 + 0.65 * ((kn - 8) / (17.5 - 8));
  if (kn <= 28) return 1 - 0.55 * ((kn - 17.5) / (28 - 17.5));
  if (kn <= 38) return Math.max(0, 0.45 - 0.45 * ((kn - 28) / 10));
  return 0;
}

/**
 * Direction score in [0, 1] given the spot's preferred wind orientation.
 * Spots without a preferred orientation always score 1 on direction.
 */
export function directionScore(spot: Spot, windDirDeg: number): number {
  if (spot.favoriteWindDeg == null || !isFinite(windDirDeg)) return 1;
  const tol = spot.favoriteWindTolerance ?? DEFAULT_TOLERANCE;
  const diff = angleDelta(windDirDeg, spot.favoriteWindDeg);
  if (diff <= tol) return 1 - 0.3 * (diff / tol);
  // Decay smoothly past the tolerance, reaching 0 at 180° offset.
  const remaining = 180 - tol;
  if (remaining <= 0) return 0;
  return Math.max(0, 0.7 * (1 - (diff - tol) / remaining));
}

/**
 * Combined rideability score in [0, 1] for a spot at a given wind state.
 * Direction weighting is reduced when the spot has no preferred orientation.
 */
export function spotScore(spot: Spot, windKn: number, windDirDeg: number): number {
  const s = speedScore(windKn);
  if (s === 0) return 0;
  const d = directionScore(spot, windDirDeg);
  return s * (0.4 + 0.6 * d);
}

const CARDINALS: { label: string; deg: number }[] = [
  { label: "N", deg: 0 },
  { label: "NNE", deg: 22.5 },
  { label: "NE", deg: 45 },
  { label: "ENE", deg: 67.5 },
  { label: "E", deg: 90 },
  { label: "ESE", deg: 112.5 },
  { label: "SE", deg: 135 },
  { label: "SSE", deg: 157.5 },
  { label: "S", deg: 180 },
  { label: "SSW", deg: 202.5 },
  { label: "SW", deg: 225 },
  { label: "WSW", deg: 247.5 },
  { label: "W", deg: 270 },
  { label: "WNW", deg: 292.5 },
  { label: "NW", deg: 315 },
  { label: "NNW", deg: 337.5 },
];

export const COMPASS_OPTIONS = CARDINALS;
