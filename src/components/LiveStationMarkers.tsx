import { useMemo } from "react";
import { Marker } from "react-leaflet";
import L from "leaflet";
import type { LiveStation } from "../api/pioupiou";
import { isStationFresh } from "../hooks/useLiveStations";
import { windColor, windFlowAngle } from "../utils/wind";

interface Props {
  stations: LiveStation[];
  onSelect: (s: LiveStation) => void;
}

function html(s: LiveStation): string {
  const fresh = isStationFresh(s);
  const heading = isFinite(s.windHeading) ? windFlowAngle(s.windHeading) : 0;
  const color = isFinite(s.windAvg) ? windColor(s.windAvg) : "#3a4a5e";
  const opacity = fresh ? 1 : 0.45;
  const avg = isFinite(s.windAvg) ? Math.round(s.windAvg) : null;
  const gust = isFinite(s.windMax) ? Math.round(s.windMax) : null;
  return `
    <div class="kw-live" style="opacity:${opacity}">
      <div class="kw-live-arrow" style="transform: rotate(${heading}deg); background:${color}">
        <svg viewBox="0 0 16 24" width="16" height="24">
          <path d="M8 1 L2 12 L6 12 L6 23 L10 23 L10 12 L14 12 Z"
                fill="#fff" stroke="rgba(0,0,0,0.4)" stroke-width="0.7"/>
        </svg>
      </div>
      <span class="kw-live-livedot" title="Live"></span>
      <div class="kw-live-badge" style="background:${color}">
        <span class="kw-live-avg">${avg ?? "—"}</span><span class="kw-live-sep">·</span><span class="kw-live-gust">${gust ?? "—"}</span>
      </div>
    </div>
  `;
}

export default function LiveStationMarkers({ stations, onSelect }: Props) {
  const markers = useMemo(() => {
    return stations.map((s) => {
      const icon = L.divIcon({
        className: "kw-live-wrap",
        html: html(s),
        iconSize: [56, 54],
        iconAnchor: [28, 24],
      });
      const avgText = isFinite(s.windAvg) ? Math.round(s.windAvg) + " kn" : "no data";
      const gustText = isFinite(s.windMax) ? `, gust ${Math.round(s.windMax)} kn` : "";
      return (
        <Marker
          key={s.id}
          position={[s.lat, s.lon]}
          icon={icon}
          eventHandlers={{ click: () => onSelect(s) }}
          title={`${s.name} — ${avgText}${gustText}`}
          zIndexOffset={1000}
          bubblingMouseEvents={false}
        />
      );
    });
  }, [stations, onSelect]);

  return <>{markers}</>;
}
