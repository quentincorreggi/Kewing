import { useMemo } from "react";
import { Marker } from "react-leaflet";
import L from "leaflet";
import type { Spot } from "../types";

interface Props {
  spots: Spot[];
  favoriteIds: Set<string>;
  onSelect: (spot: Spot) => void;
}

function buildIcon(spot: Spot, favorite: boolean): L.DivIcon {
  const classes = [
    "kw-spot",
    spot.custom ? "is-custom" : "",
    favorite ? "is-fav" : "",
    spot.symbol ? "has-symbol" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const inner = spot.symbol
    ? `<span class="kw-spot-symbol">${spot.symbol}</span>`
    : "";
  const star = favorite ? `<span class="kw-spot-star">★</span>` : "";
  return L.divIcon({
    className: "kw-spot-wrap",
    html: `<div class="${classes}">${inner}${star}</div>`,
    iconSize: spot.symbol ? [24, 24] : [16, 16],
    iconAnchor: spot.symbol ? [12, 12] : [8, 8],
  });
}

export default function SpotMarkers({ spots, favoriteIds, onSelect }: Props) {
  // Build icons once per render set so Leaflet doesn't churn DOM nodes.
  const iconsById = useMemo(() => {
    const m = new Map<string, L.DivIcon>();
    for (const s of spots) m.set(s.id, buildIcon(s, favoriteIds.has(s.id)));
    return m;
  }, [spots, favoriteIds]);

  return (
    <>
      {spots.map((spot) => (
        <Marker
          key={spot.id}
          position={[spot.lat, spot.lon]}
          icon={iconsById.get(spot.id)!}
          eventHandlers={{ click: () => onSelect(spot) }}
          title={spot.name}
          // Without this Leaflet also fires the map-level click handler,
          // which would overwrite the spot selection with a generic pin.
          bubblingMouseEvents={false}
        />
      ))}
    </>
  );
}
