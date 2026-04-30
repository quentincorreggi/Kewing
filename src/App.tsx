import { useState } from "react";
import MapView from "./components/MapView";
import LayerSwitcher from "./components/LayerSwitcher";
import Timeline from "./components/Timeline";
import DetailPanel from "./components/DetailPanel";
import type { Selection } from "./components/DetailPanel";
import { useGeolocation } from "./hooks/useGeolocation";
import { useLiveStations, isStationFresh } from "./hooks/useLiveStations";
import type { LiveStation } from "./api/pioupiou";
import type { LayerKind, Spot } from "./types";

const HOURS = 24 * 7;

function generateLocalTimeAxis(hours: number): string[] {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  const out: string[] = [];
  for (let i = 0; i < hours; i++) {
    out.push(new Date(now.getTime() + i * 3_600_000).toISOString());
  }
  return out;
}

export default function App() {
  const [layer, setLayer] = useState<LayerKind>("wind");
  const [hourIndex, setHourIndex] = useState(0);
  const [followUser, setFollowUser] = useState(true);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [timeAxis] = useState<string[]>(() => generateLocalTimeAxis(HOURS));
  const [showLive, setShowLive] = useState(true);

  const geo = useGeolocation(true);
  const live = useLiveStations(true);

  // Hide stations that haven't reported recently — they clutter the map
  // without providing real value.
  const visibleStations = live.stations.filter(isStationFresh);

  function handlePickPoint(lat: number, lon: number) {
    setFollowUser(false);
    setSelection({ lat, lon, label: "Pinned point" });
  }

  function handlePickSpot(spot: Spot) {
    setFollowUser(false);
    setSelection({ lat: spot.lat, lon: spot.lon, label: spot.name, spot });
  }

  function handlePickStation(station: LiveStation) {
    setFollowUser(false);
    setSelection({
      lat: station.lat,
      lon: station.lon,
      label: station.name,
      station,
    });
  }

  function handleLocateClick() {
    geo.refresh();
    setFollowUser(true);
  }

  return (
    <div className="kw-app">
      <header className="kw-topbar">
        <div className="kw-brand">
          <span className="kw-brand-mark">≋</span>
          <span>Kewing</span>
        </div>
        <LayerSwitcher value={layer} onChange={setLayer} />
        <button
          className={`kw-toggle ${showLive ? "active" : ""}`}
          onClick={() => setShowLive((v) => !v)}
          title={
            live.error
              ? `Live stations: ${live.error}`
              : live.fetchedAt
              ? `Live wind stations (Pioupiou) — ${visibleStations.length} active`
              : "Live wind stations (Pioupiou)"
          }
        >
          <span className="kw-live-dot" /> Live
          {visibleStations.length > 0 && (
            <span className="kw-toggle-count">{visibleStations.length}</span>
          )}
        </button>
        <button
          className={`kw-locate ${followUser ? "active" : ""}`}
          onClick={handleLocateClick}
          title={geo.error ?? "Center on my location"}
        >
          {geo.loading ? "…" : geo.position ? "📍 Me" : "📍"}
        </button>
      </header>

      <main className="kw-main">
        <MapView
          layer={layer}
          hourIndex={hourIndex}
          userPosition={geo.position}
          followUser={followUser}
          liveStations={visibleStations}
          showLive={showLive}
          onPickPoint={handlePickPoint}
          onPickSpot={handlePickSpot}
          onPickStation={handlePickStation}
          onUserDrag={() => setFollowUser(false)}
        />
        <DetailPanel
          selection={selection}
          layer={layer}
          hourIndex={hourIndex}
          onClose={() => setSelection(null)}
          onJumpToHour={setHourIndex}
        />
      </main>

      <footer className="kw-bottom">
        <Timeline
          times={timeAxis}
          hourIndex={hourIndex}
          onChange={setHourIndex}
        />
      </footer>
    </div>
  );
}
