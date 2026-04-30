import { Marker } from "react-leaflet";
import L from "leaflet";
import { SPOTS } from "../data/spots";
import type { Spot } from "../types";

const ICON = L.divIcon({
  className: "kw-spot-wrap",
  html: `<div class="kw-spot"></div>`,
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

interface Props {
  onSelect: (spot: Spot) => void;
}

export default function SpotMarkers({ onSelect }: Props) {
  return (
    <>
      {SPOTS.map((spot) => (
        <Marker
          key={spot.id}
          position={[spot.lat, spot.lon]}
          icon={ICON}
          eventHandlers={{ click: () => onSelect(spot) }}
          title={spot.name}
        />
      ))}
    </>
  );
}
