import { useEffect, useState } from "react";
import { MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import LayerOverlay from "./LayerOverlay";
import SpotMarkers from "./SpotMarkers";
import LiveStationMarkers from "./LiveStationMarkers";
import Legend from "./Legend";
import { useGridForecast } from "../hooks/useGridForecast";
import type { Bounds } from "../utils/grid";
import type { LayerKind, Spot } from "../types";
import type { LiveStation } from "../api/pioupiou";

interface Props {
  layer: LayerKind;
  hourIndex: number;
  userPosition: { lat: number; lon: number } | null;
  followUser: boolean;
  liveStations: LiveStation[];
  showLive: boolean;
  spots: Spot[];
  favoriteIds: Set<string>;
  pinMode: boolean;
  onPickPoint: (lat: number, lon: number) => void;
  onPickSpot: (spot: Spot) => void;
  onPickStation: (station: LiveStation) => void;
  onPinLocation: (lat: number, lon: number) => void;
  onUserDrag: () => void;
}

function FollowUser({ position, follow }: { position: { lat: number; lon: number } | null; follow: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (follow && position) {
      map.flyTo([position.lat, position.lon], Math.max(map.getZoom(), 9));
    }
  }, [follow, position, map]);
  return null;
}

const USER_ICON = L.divIcon({
  className: "kw-user-wrap",
  html: `<div class="kw-user"><div class="kw-user-pulse"></div></div>`,
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

function UserMarker({ position }: { position: { lat: number; lon: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (!position) return;
    const m = L.marker([position.lat, position.lon], { icon: USER_ICON, interactive: false });
    m.addTo(map);
    return () => {
      m.remove();
    };
  }, [position, map]);
  return null;
}

function ViewportTracker({
  onChange,
  onClick,
  onUserDrag,
}: {
  onChange: (bounds: Bounds, zoom: number) => void;
  onClick: (lat: number, lon: number) => void;
  onUserDrag: () => void;
}) {
  const map = useMapEvents({
    moveend: () => emit(),
    zoomend: () => emit(),
    load: () => emit(),
    click: (e) => onClick(e.latlng.lat, e.latlng.lng),
    dragstart: () => onUserDrag(),
  });

  function emit() {
    const b = map.getBounds();
    onChange(
      {
        south: b.getSouth(),
        north: b.getNorth(),
        west: b.getWest(),
        east: b.getEast(),
      },
      map.getZoom(),
    );
  }

  useEffect(emit, [map]);
  return null;
}

export default function MapView({
  layer,
  hourIndex,
  userPosition,
  followUser,
  liveStations,
  showLive,
  spots,
  favoriteIds,
  pinMode,
  onPickPoint,
  onPickSpot,
  onPickStation,
  onPinLocation,
  onUserDrag,
}: Props) {
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [zoom, setZoom] = useState(5);
  const grid = useGridForecast(bounds, zoom, true);

  return (
    <div className={`kw-map ${pinMode ? "is-pinning" : ""}`}>
      <MapContainer
        center={[43, 5]}
        zoom={5}
        worldCopyJump
        className="kw-map-container"
      >
        <TileLayer
          attribution='&copy; OpenStreetMap contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <ViewportTracker
          onChange={(b, z) => {
            setBounds(b);
            setZoom(z);
          }}
          onClick={(lat, lon) => {
            if (pinMode) onPinLocation(lat, lon);
            else onPickPoint(lat, lon);
          }}
          onUserDrag={onUserDrag}
        />
        <FollowUser position={userPosition} follow={followUser} />
        <UserMarker position={userPosition} />
        <SpotMarkers spots={spots} favoriteIds={favoriteIds} onSelect={onPickSpot} />
        <LayerOverlay cells={grid.cells} hourIndex={hourIndex} layer={layer} />
        {showLive && (
          <LiveStationMarkers stations={liveStations} onSelect={onPickStation} />
        )}
      </MapContainer>
      <Legend layer={layer} stepDeg={grid.step || 1} />
      {grid.loading && <div className="kw-loading">Loading forecast…</div>}
      {grid.error && <div className="kw-error">{grid.error}</div>}
      {pinMode && (
        <div className="kw-pin-banner">
          Click on the map to drop a new spot · <kbd>Esc</kbd> to cancel
        </div>
      )}
    </div>
  );
}
