import { useMemo } from "react";
import { Marker } from "react-leaflet";
import L from "leaflet";
import type { LayerKind } from "../types";
import type { GridCell } from "../hooks/useGridForecast";
import { sunColor, tempColor, windColor, windFlowAngle } from "../utils/wind";

interface Props {
  cells: GridCell[];
  hourIndex: number;
  layer: LayerKind;
}

const ARROW_SVG = (
  color: string,
  angleDeg: number,
  speedKn: number,
  gustKn: number | null,
) => `
  <div class="kw-arrow">
    <div class="kw-arrow-rot" style="transform: rotate(${angleDeg}deg);">
      <svg viewBox="0 0 24 36" width="24" height="36">
        <path d="M12 2 L4 16 L9 16 L9 34 L15 34 L15 16 L20 16 Z"
              fill="${color}" stroke="rgba(0,0,0,0.45)" stroke-width="1"/>
      </svg>
    </div>
    <span class="kw-arrow-label">${Math.round(speedKn)}${
      gustKn != null && isFinite(gustKn) ? `<span class="kw-arrow-gust">·${Math.round(gustKn)}</span>` : ""
    }</span>
  </div>
`;

const DOT_SVG = (color: string, label: string) => `
  <div class="kw-dot" style="background:${color}">${label}</div>
`;

function iconForCell(layer: LayerKind, cell: GridCell, hour: number): L.DivIcon | null {
  const h = cell.hourly;
  if (hour < 0 || hour >= h.time.length) return null;
  if (layer === "wind") {
    const speed = h.windSpeed10m[hour];
    const dir = h.windDirection10m[hour];
    const gust = h.windGusts10m?.[hour];
    if (speed == null || dir == null) return null;
    return L.divIcon({
      className: "kw-arrow-wrap",
      html: ARROW_SVG(
        windColor(speed),
        windFlowAngle(dir),
        speed,
        gust == null ? null : gust,
      ),
      iconSize: [44, 52],
      iconAnchor: [22, 18],
    });
  }
  if (layer === "temperature") {
    const t = h.temperature2m[hour];
    if (t == null) return null;
    return L.divIcon({
      className: "kw-dot-wrap",
      html: DOT_SVG(tempColor(t), `${Math.round(t)}°`),
      iconSize: [34, 34],
      iconAnchor: [17, 17],
    });
  }
  // sun: cloud cover (lower = sunnier) + UV index as label
  const cc = h.cloudCover[hour];
  const uv = h.uvIndex[hour];
  if (cc == null) return null;
  const label = uv != null ? `${Math.round(uv)}` : `${Math.round(cc)}%`;
  return L.divIcon({
    className: "kw-dot-wrap",
    html: DOT_SVG(sunColor(cc), label),
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  });
}

// Sea cells whose nearest land cell is farther than this are dropped — we
// only ever ride within sight of shore, so deep-sea arrows are pure noise.
const SHORE_RADIUS_KM = 12;

function distKm(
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

export default function LayerOverlay({ cells, hourIndex, layer }: Props) {
  // For wind, restrict to land + near-shore sea points. Temp / sun are useful
  // anywhere so we don't filter them.
  const visibleCells = useMemo(() => {
    if (layer !== "wind") return cells;
    const land = cells.filter((c) => c.elevation > 0);
    if (land.length === 0) return cells;
    // Coarse latitude pre-filter to keep this O(n·k) instead of O(n²) for
    // large viewports.
    const latWindowDeg = SHORE_RADIUS_KM / 111 + 0.05;
    return cells.filter((c) => {
      if (c.elevation > 0) return true;
      for (const l of land) {
        if (Math.abs(l.lat - c.lat) > latWindowDeg) continue;
        if (distKm(c, l) <= SHORE_RADIUS_KM) return true;
      }
      return false;
    });
  }, [cells, layer]);

  const markers = useMemo(() => {
    return visibleCells
      .map((cell) => {
        const icon = iconForCell(layer, cell, hourIndex);
        if (!icon) return null;
        return (
          <Marker
            key={`${cell.lat}-${cell.lon}`}
            position={[cell.lat, cell.lon]}
            icon={icon}
            interactive={false}
            keyboard={false}
          />
        );
      })
      .filter(Boolean);
  }, [visibleCells, hourIndex, layer]);

  return <>{markers}</>;
}
