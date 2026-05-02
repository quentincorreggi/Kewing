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

export default function LayerOverlay({ cells, hourIndex, layer }: Props) {
  // Cells are pre-filtered upstream (useGridForecast) to the shore band
  // (20 km inland / 10 km offshore), so the overlay just renders whatever
  // it gets.
  const markers = useMemo(() => {
    return cells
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
  }, [cells, hourIndex, layer]);

  return <>{markers}</>;
}
