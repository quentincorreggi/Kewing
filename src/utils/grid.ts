// Build a regular lat/lon grid covering a Leaflet bounds rectangle.
//
// Every grid point lands on a single global "master" grid (multiples of
// MASTER_STEP_DEG), and the on-screen step is always a power-of-2 multiple
// of that master step. That makes adjacent zoom levels strictly nested —
// every cell at zoom Z+1 is also a cell at zoom Z — so panning or zooming
// reuses the cache instead of producing fresh lat/lons that all miss.

export interface LatLng {
  lat: number;
  lon: number;
}

export interface Bounds {
  south: number;
  north: number;
  west: number;
  east: number;
}

// Master step. ~2.78 km, between AROME HD's 1.5 km native and AROME's
// 2.5 km. Going finer would inflate cell counts globally; going coarser
// would lose useful resolution at high zoom.
export const MASTER_STEP_DEG = 0.025;

export interface GridSpec {
  points: LatLng[];
  /** The step actually used after `maxPoints` capping. */
  step: number;
}

export function gridForBounds(
  bounds: Bounds,
  desiredStepDeg: number,
  maxPoints = 200,
): GridSpec {
  // Round desired step UP to a power-of-2 multiple of MASTER_STEP_DEG so
  // adjacent zoom levels share grid points.
  let n = Math.max(1, Math.ceil(desiredStepDeg / MASTER_STEP_DEG));
  n = Math.pow(2, Math.ceil(Math.log2(n)));
  let step = n * MASTER_STEP_DEG;

  const span = {
    lat: Math.max(bounds.north - bounds.south, step),
    lon: Math.max(bounds.east - bounds.west, step),
  };

  // Keep doubling the step (which keeps the power-of-2 invariant) until the
  // cell count fits the per-viewport budget.
  for (let i = 0; i < 12; i++) {
    const cellsLat = Math.ceil(span.lat / step) + 1;
    const cellsLon = Math.ceil(span.lon / step) + 1;
    if (cellsLat * cellsLon <= maxPoints) break;
    n *= 2;
    step = n * MASTER_STEP_DEG;
  }

  // floor(b / step) * step is a multiple of `step`, which is itself a
  // multiple of MASTER_STEP_DEG, so every emitted lat/lon snaps to the
  // same global grid regardless of zoom.
  const startLat = Math.floor(bounds.south / step) * step;
  const startLon = Math.floor(bounds.west / step) * step;
  const endLat = bounds.north + step / 2;
  const endLon = bounds.east + step / 2;

  const points: LatLng[] = [];
  for (let lat = startLat; lat <= endLat; lat += step) {
    for (let lon = startLon; lon <= endLon; lon += step) {
      points.push({ lat: +lat.toFixed(4), lon: +lon.toFixed(4) });
    }
  }
  return { points, step };
}

/**
 * Sub-grid one level finer than `step`. Used to densify the shore band
 * without paying for fine sampling everywhere — only the cells that the
 * shore filter would keep get refined.
 */
export function refineCell(
  center: LatLng,
  step: number,
): LatLng[] {
  const fine = step / 2;
  const out: LatLng[] = [];
  // Four offsets centred on the original cell, all still aligned to the
  // master grid because step/2 is also a multiple of MASTER_STEP_DEG.
  for (const dLat of [-fine / 2, fine / 2]) {
    for (const dLon of [-fine / 2, fine / 2]) {
      out.push({
        lat: +(center.lat + dLat).toFixed(4),
        lon: +(center.lon + dLon).toFixed(4),
      });
    }
  }
  return out;
}

// Great-circle distance in km. Cheap enough to call on every grid pair
// (n is small, capped by maxPoints) so we don't need a spatial index.
export function distKm(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

// Map zoom → power-of-2 multiplier of MASTER_STEP_DEG. Each entry is half
// of the next, which is what makes the cache nest cleanly across zooms.
export function stepForZoom(zoom: number): number {
  if (zoom >= 13) return 1 * MASTER_STEP_DEG;  // ~2.8 km
  if (zoom >= 11) return 2 * MASTER_STEP_DEG;  // ~5.5 km
  if (zoom >= 9) return 4 * MASTER_STEP_DEG;   // ~11 km
  if (zoom >= 7) return 8 * MASTER_STEP_DEG;   // ~22 km
  if (zoom >= 5) return 16 * MASTER_STEP_DEG;  // ~44 km
  if (zoom >= 3) return 32 * MASTER_STEP_DEG;  // ~88 km
  return 64 * MASTER_STEP_DEG;                 // ~178 km
}
