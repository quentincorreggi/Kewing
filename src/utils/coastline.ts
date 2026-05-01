// Signed distance to the nearest coastline, computed against Natural Earth
// 1:50m land polygons. Negative = inland, positive = offshore, units km.
//
// The data is fetched lazily from /data/ne_50m_land.json (Vite serves the
// public/ folder), parsed into flat typed arrays, and bucketed by 5° lat/lon
// cells so a query touches at most a handful of buckets regardless of where
// the point is on Earth.
//
// Why this lives separate from the wind grid: the shoreline is a fact about
// the world, not about the render grid. With this util the band stays
// physically correct (20 km / 10 km) at every zoom level — the render grid
// only controls how many arrows we sample inside that band.
//
// 1:50m sacrifices fjord-scale detail for a ~2.7 MB asset. Bumping to 1:10m
// would multiply the asset by ~7× — only worth it if zoom 14+ becomes a
// common case.

const DATA_URL = "/data/ne_50m_land.json";
const BUCKET_DEG = 5;
const KM_PER_DEG_LAT = 111;
const NLAT = Math.ceil(180 / BUCKET_DEG); // 36
const NLON = Math.ceil(360 / BUCKET_DEG); // 72

interface Polygon {
  /** [outerRingId, ...holeRingIds] */
  rings: number[];
  /** [south, west, north, east] */
  bbox: [number, number, number, number];
}

interface Ring {
  /** First vertex index in the lats/lons arrays. */
  start: number;
  /** One past the last vertex (last vertex == first; ring is closed). */
  end: number;
}

interface Index {
  lats: Float32Array;
  lons: Float32Array;
  rings: Ring[];
  polygons: Polygon[];
  /** Per bucket: list of segment start indices (i, segment goes i → i+1 within ring). */
  segByBucket: Uint32Array[];
  /** Per bucket: list of polygon ids whose bbox overlaps. */
  polyByBucket: Uint32Array[];
}

let index: Index | null = null;
let loadPromise: Promise<Index> | null = null;

export function isCoastlineReady(): boolean {
  return index !== null;
}

export function ensureCoastlineLoaded(): Promise<Index> {
  if (index) return Promise.resolve(index);
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const res = await fetch(DATA_URL);
    if (!res.ok) throw new Error(`coastline fetch failed: ${res.status}`);
    const geo = (await res.json()) as GeoJSON;
    index = buildIndex(geo);
    return index;
  })();
  return loadPromise;
}

interface GeoJSON {
  features: Array<{
    geometry:
      | { type: "Polygon"; coordinates: number[][][] }
      | { type: "MultiPolygon"; coordinates: number[][][][] };
  }>;
}

function buildIndex(geo: GeoJSON): Index {
  const latsList: number[] = [];
  const lonsList: number[] = [];
  const rings: Ring[] = [];
  const polygons: Polygon[] = [];

  function addRing(coords: number[][]): number {
    const start = latsList.length;
    for (const [lon, lat] of coords) {
      lonsList.push(lon);
      latsList.push(lat);
    }
    rings.push({ start, end: latsList.length });
    return rings.length - 1;
  }

  function addPolygon(ringsCoords: number[][][]): void {
    const ringIds = ringsCoords.map(addRing);
    const outer = rings[ringIds[0]];
    let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity;
    for (let i = outer.start; i < outer.end; i++) {
      const la = latsList[i], lo = lonsList[i];
      if (la < s) s = la;
      if (la > n) n = la;
      if (lo < w) w = lo;
      if (lo > e) e = lo;
    }
    polygons.push({ rings: ringIds, bbox: [s, w, n, e] });
  }

  for (const feat of geo.features) {
    const g = feat.geometry;
    if (g.type === "Polygon") addPolygon(g.coordinates);
    else if (g.type === "MultiPolygon") {
      for (const p of g.coordinates) addPolygon(p);
    }
  }

  const lats = new Float32Array(latsList);
  const lons = new Float32Array(lonsList);

  const segBuckets: number[][] = Array.from({ length: NLAT * NLON }, () => []);
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    for (let i = ring.start; i < ring.end - 1; i++) {
      const la1 = lats[i], lo1 = lons[i];
      const la2 = lats[i + 1], lo2 = lons[i + 1];
      // Cover every bucket the segment crosses. Cheap conservative coverage:
      // the bbox of the two endpoints. Segments are short (Natural Earth's
      // 50m mean spacing is well under a bucket), so over-coverage is negligible.
      const minLa = Math.min(la1, la2), maxLa = Math.max(la1, la2);
      const minLo = Math.min(lo1, lo2), maxLo = Math.max(lo1, lo2);
      const j0 = bucketLat(minLa), j1 = bucketLat(maxLa);
      const k0 = bucketLon(minLo), k1 = bucketLon(maxLo);
      for (let j = j0; j <= j1; j++) {
        for (let k = k0; k <= k1; k++) {
          segBuckets[j * NLON + k].push(i);
        }
      }
    }
  }
  const segByBucket = segBuckets.map((b) => Uint32Array.from(b));

  const polyBuckets: number[][] = Array.from({ length: NLAT * NLON }, () => []);
  for (let p = 0; p < polygons.length; p++) {
    const [s, w, n, e] = polygons[p].bbox;
    const j0 = bucketLat(s), j1 = bucketLat(n);
    const k0 = bucketLon(w), k1 = bucketLon(e);
    for (let j = j0; j <= j1; j++) {
      for (let k = k0; k <= k1; k++) {
        polyBuckets[j * NLON + k].push(p);
      }
    }
  }
  const polyByBucket = polyBuckets.map((b) => Uint32Array.from(b));

  return { lats, lons, rings, polygons, segByBucket, polyByBucket };
}

function bucketLat(lat: number): number {
  const j = Math.floor((lat + 90) / BUCKET_DEG);
  return Math.max(0, Math.min(NLAT - 1, j));
}

function bucketLon(lon: number): number {
  // Map lon → bucket index in [0, NLON). lon=180 must land in the last
  // bucket (NLON-1), not wrap to 0 — otherwise any polygon bbox spanning
  // up to the antimeridian (e.g. the Eurasia mega-polygon, bbox.east=180)
  // gets a backwards bucket range and never enters the index, and queries
  // anywhere inside it incorrectly read as offshore.
  let l = lon;
  if (l > 180) l -= 360;
  else if (l < -180) l += 360;
  const k = Math.floor((l + 180) / BUCKET_DEG);
  return Math.max(0, Math.min(NLON - 1, k));
}

// Equirectangular projection centred at the query latitude. Good to better
// than 0.5% for distances under ~200 km, which is all we need for a 20 km
// shore band.
function pointToSegmentKm(
  pLat: number, pLon: number,
  aLat: number, aLon: number,
  bLat: number, bLon: number,
): number {
  const cosLat = Math.cos((pLat * Math.PI) / 180);
  const ax = (aLon - pLon) * KM_PER_DEG_LAT * cosLat;
  const ay = (aLat - pLat) * KM_PER_DEG_LAT;
  const bx = (bLon - pLon) * KM_PER_DEG_LAT * cosLat;
  const by = (bLat - pLat) * KM_PER_DEG_LAT;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(ax, ay);
  let t = -(ax * dx + ay * dy) / len2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + t * dx, cy = ay + t * dy;
  return Math.hypot(cx, cy);
}

function nearestSegmentKm(idx: Index, lat: number, lon: number): number {
  // 3×3 ring of 5° buckets ≈ ±550 km of search radius around the query. The
  // band we filter on is ≤20 km, so anything we'd ever keep is captured
  // here. Open-ocean queries return Infinity, which the filter drops.
  const j = bucketLat(lat), k = bucketLon(lon);
  let best = Infinity;
  for (let dj = -1; dj <= 1; dj++) {
    for (let dk = -1; dk <= 1; dk++) {
      const jj = j + dj;
      if (jj < 0 || jj >= NLAT) continue;
      let kk = k + dk;
      if (kk < 0) kk += NLON;
      if (kk >= NLON) kk -= NLON;
      const segs = idx.segByBucket[jj * NLON + kk];
      for (let s = 0; s < segs.length; s++) {
        const i = segs[s];
        const d = pointToSegmentKm(
          lat, lon,
          idx.lats[i], idx.lons[i],
          idx.lats[i + 1], idx.lons[i + 1],
        );
        if (d < best) best = d;
      }
    }
  }
  return best;
}

function rayCastInsideRing(
  idx: Index, ring: Ring, lat: number, lon: number,
): boolean {
  // Standard ray casting: count crossings of a horizontal ray going east.
  let inside = false;
  for (let i = ring.start; i < ring.end - 1; i++) {
    const la1 = idx.lats[i], lo1 = idx.lons[i];
    const la2 = idx.lats[i + 1], lo2 = idx.lons[i + 1];
    const intersects =
      la1 > lat !== la2 > lat &&
      lon < ((lo2 - lo1) * (lat - la1)) / (la2 - la1) + lo1;
    if (intersects) inside = !inside;
  }
  return inside;
}

function isOnLand(idx: Index, lat: number, lon: number): boolean {
  const j = bucketLat(lat), k = bucketLon(lon);
  const polys = idx.polyByBucket[j * NLON + k];
  for (let p = 0; p < polys.length; p++) {
    const poly = idx.polygons[polys[p]];
    const [s, w, n, e] = poly.bbox;
    if (lat < s || lat > n || lon < w || lon > e) continue;
    const outer = idx.rings[poly.rings[0]];
    if (!rayCastInsideRing(idx, outer, lat, lon)) continue;
    let inHole = false;
    for (let h = 1; h < poly.rings.length; h++) {
      if (rayCastInsideRing(idx, idx.rings[poly.rings[h]], lat, lon)) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

/**
 * Signed great-circle distance (km) from (lat, lon) to the nearest coastline.
 * Negative on land, positive at sea. Returns NaN if the dataset isn't loaded
 * yet — callers should `await ensureCoastlineLoaded()` first or treat NaN as
 * "skip this cell".
 */
export function signedDistanceToShoreKm(lat: number, lon: number): number {
  if (!index) return NaN;
  const d = nearestSegmentKm(index, lat, lon);
  return isOnLand(index, lat, lon) ? -d : d;
}
