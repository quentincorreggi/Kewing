// Build a regular lat/lon grid covering a Leaflet bounds rectangle.
// Step grows automatically if the requested resolution would produce more
// than `maxPoints` cells, so the resulting grid is always uniform — no
// uneven decimation artefacts.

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

export function gridForBounds(
  bounds: Bounds,
  desiredStepDeg: number,
  maxPoints = 40,
): LatLng[] {
  const span = {
    lat: Math.max(bounds.north - bounds.south, desiredStepDeg),
    lon: Math.max(bounds.east - bounds.west, desiredStepDeg),
  };

  // Grow the step (in 25% increments) until the cell count fits the budget.
  // 40 cells = ~6×6 grid, which reads well on screen.
  let step = desiredStepDeg;
  for (let i = 0; i < 30; i++) {
    const cellsLat = Math.ceil(span.lat / step) + 1;
    const cellsLon = Math.ceil(span.lon / step) + 1;
    if (cellsLat * cellsLon <= maxPoints) break;
    step *= 1.25;
  }

  const points: LatLng[] = [];
  // Snap origin to a multiple of step so adjacent viewports reuse the same
  // (lat, lon) keys in the cache.
  const startLat = Math.floor(bounds.south / step) * step;
  const startLon = Math.floor(bounds.west / step) * step;
  const endLat = bounds.north + step / 2;
  const endLon = bounds.east + step / 2;
  for (let lat = startLat; lat <= endLat; lat += step) {
    for (let lon = startLon; lon <= endLon; lon += step) {
      points.push({ lat: +lat.toFixed(4), lon: +lon.toFixed(4) });
    }
  }
  return points;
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

// Choose the desired grid step (degrees) for the current zoom level.
// At high zoom we descend to ~0.013° (~1.5 km), which is AROME HD's
// native resolution over Western Europe — Open-Meteo's `best_match` model
// auto-selects AROME HD short-range there, so the arrows actually track
// terrain effects (capes, mountain venturi, sea breezes).
//
// Steps were tightened across the mid-zoom range so the on-screen grid
// stays dense enough to read terrain effects; the actual cell count is
// still capped by `maxPoints` in `gridForBounds`, which keeps wide-area
// viewports from blowing the API budget.
export function stepForZoom(zoom: number): number {
  if (zoom >= 14) return 0.013; // AROME HD native (~1.5 km)
  if (zoom >= 13) return 0.015;
  if (zoom >= 12) return 0.022;
  if (zoom >= 11) return 0.035; // ~3.9 km — fits sea-breeze scales
  if (zoom >= 10) return 0.05;
  if (zoom >= 9) return 0.08;
  if (zoom >= 8) return 0.13;
  if (zoom >= 7) return 0.22;
  if (zoom >= 6) return 0.4;
  if (zoom >= 5) return 0.7;
  if (zoom >= 4) return 1.5;
  return 3.0;
}
