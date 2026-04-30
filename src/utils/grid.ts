// Build a regular lat/lon grid covering a Leaflet bounds rectangle.
// Step is given in degrees; we cap the total number of points to keep
// requests reasonable (Open-Meteo accepts up to ~1000 locations per call,
// but we're serving forecasts on every map move so we stay much lower).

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
  stepDeg: number,
  maxPoints = 200,
): LatLng[] {
  const points: LatLng[] = [];
  // Snap to grid so neighbouring viewports re-use cached cells.
  const startLat = Math.floor(bounds.south / stepDeg) * stepDeg;
  const startLon = Math.floor(bounds.west / stepDeg) * stepDeg;
  for (let lat = startLat; lat <= bounds.north + stepDeg; lat += stepDeg) {
    for (let lon = startLon; lon <= bounds.east + stepDeg; lon += stepDeg) {
      points.push({ lat: +lat.toFixed(4), lon: +lon.toFixed(4) });
      if (points.length > maxPoints * 4) return decimate(points, maxPoints);
    }
  }
  if (points.length > maxPoints) return decimate(points, maxPoints);
  return points;
}

function decimate<T>(arr: T[], target: number): T[] {
  if (arr.length <= target) return arr;
  const stride = arr.length / target;
  const out: T[] = [];
  for (let i = 0; i < arr.length; i += stride) {
    out.push(arr[Math.floor(i)]);
  }
  return out;
}

// Choose an appropriate step (degrees) for the current zoom level.
// Open-Meteo's default forecast model is ~11 km, so the finest meaningful
// step is roughly 0.1°. Coarser zooms widen the step to keep the request
// count manageable while still painting the whole viewport.
export function stepForZoom(zoom: number): number {
  if (zoom >= 10) return 0.1;
  if (zoom >= 8) return 0.2;
  if (zoom >= 6) return 0.4;
  if (zoom >= 5) return 0.8;
  if (zoom >= 4) return 1.5;
  return 3;
}
