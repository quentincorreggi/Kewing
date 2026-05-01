import { useEffect, useMemo, useState } from "react";
import MapView from "./components/MapView";
import LayerSwitcher from "./components/LayerSwitcher";
import Timeline from "./components/Timeline";
import DetailPanel from "./components/DetailPanel";
import type { Selection } from "./components/DetailPanel";
import AddSpotModal from "./components/AddSpotModal";
import SpotForecastTable from "./components/SpotForecastTable";
import SyncModal from "./components/SyncModal";
import { useGeolocation } from "./hooks/useGeolocation";
import { useLiveStations, isStationFresh } from "./hooks/useLiveStations";
import { useUserSpots } from "./hooks/useUserSpots";
import { useSpotsForecast } from "./hooks/useSpotsForecast";
import { useSync } from "./hooks/useSync";
import type { LiveStation } from "./api/pioupiou";
import type { LayerKind, Spot } from "./types";

const HOURS = 24 * 7;
// Wingfoil-friendly daylight window. Hours outside this range get hidden from
// the timeline and the spot table — there's no point planning a 3am session.
const RIDABLE_START_HOUR = 8;
const RIDABLE_END_HOUR = 20; // exclusive

function generateLocalTimeAxis(hours: number): string[] {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  const out: string[] = [];
  for (let i = 0; i < hours; i++) {
    out.push(new Date(now.getTime() + i * 3_600_000).toISOString());
  }
  return out;
}

function ridableRawIndices(times: string[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < times.length; i++) {
    const h = new Date(times[i]).getHours();
    if (h >= RIDABLE_START_HOUR && h < RIDABLE_END_HOUR) out.push(i);
  }
  return out;
}

interface PendingSpot {
  lat: number;
  lon: number;
  editing?: Spot;
}

export default function App() {
  const [layer, setLayer] = useState<LayerKind>("wind");
  const [hourIndex, setHourIndex] = useState(0);
  const [followUser, setFollowUser] = useState(true);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [timeAxis] = useState<string[]>(() => generateLocalTimeAxis(HOURS));
  const ridableIdx = useMemo(() => ridableRawIndices(timeAxis), [timeAxis]);
  const [showLive, setShowLive] = useState(true);
  const [pinMode, setPinMode] = useState(false);
  const [pendingSpot, setPendingSpot] = useState<PendingSpot | null>(null);
  const [syncOpen, setSyncOpen] = useState(false);

  const geo = useGeolocation(true);
  const live = useLiveStations(true);
  const user = useUserSpots();

  const syncState = useMemo(
    () => ({
      customSpots: user.customSpots,
      favoriteIds: [...user.favoriteIds],
    }),
    [user.customSpots, user.favoriteIds],
  );

  const sync = useSync({ state: syncState, replaceAll: user.replaceAll });

  // Show forecasts in the table for spots the user actually cares about:
  // their own pins plus anything they've favorited.
  const tableSpots = useMemo<Spot[]>(() => {
    const seen = new Set<string>();
    const out: Spot[] = [];
    for (const s of user.favoriteSpots) {
      if (!seen.has(s.id)) {
        out.push(s);
        seen.add(s.id);
      }
    }
    for (const s of user.customSpots) {
      if (!seen.has(s.id)) {
        out.push(s);
        seen.add(s.id);
      }
    }
    return out;
  }, [user.favoriteSpots, user.customSpots]);

  const spotsForecast = useSpotsForecast(tableSpots);

  // Hide stations that haven't reported recently — they clutter the map
  // without providing real value.
  const visibleStations = live.stations.filter(isStationFresh);

  useEffect(() => {
    if (!pinMode) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setPinMode(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pinMode]);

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

  function handlePinLocation(lat: number, lon: number) {
    setPinMode(false);
    setPendingSpot({ lat, lon });
  }

  function handleEditSelection() {
    if (selection?.spot?.custom) {
      setPendingSpot({
        lat: selection.spot.lat,
        lon: selection.spot.lon,
        editing: selection.spot,
      });
    }
  }

  const selectedFavorite = selection?.spot
    ? user.isFavorite(selection.spot.id)
    : false;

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
          className={`kw-toggle ${pinMode ? "active" : ""}`}
          onClick={() => setPinMode((v) => !v)}
          title="Pin a custom spot on the map"
        >
          📌 {pinMode ? "Click map…" : "Add spot"}
        </button>
        <button
          className={`kw-toggle ${sync.code ? "active" : ""} kw-sync-btn kw-sync-status-${sync.status}`}
          onClick={() => setSyncOpen(true)}
          title={
            sync.enabled
              ? sync.code
                ? `Synced via ${sync.code}`
                : "Set up cross-device sync"
              : "Sync not configured"
          }
        >
          🔄 {sync.code ? "Synced" : "Sync"}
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
          spots={user.allSpots}
          favoriteIds={user.favoriteIds}
          pinMode={pinMode}
          onPickPoint={handlePickPoint}
          onPickSpot={handlePickSpot}
          onPickStation={handlePickStation}
          onPinLocation={handlePinLocation}
          onUserDrag={() => setFollowUser(false)}
        />
        <DetailPanel
          selection={selection}
          layer={layer}
          hourIndex={hourIndex}
          isFavorite={selectedFavorite}
          onToggleFavorite={() =>
            selection?.spot && user.toggleFavorite(selection.spot.id)
          }
          onEditSpot={selection?.spot?.custom ? handleEditSelection : undefined}
          onClose={() => setSelection(null)}
          onJumpToHour={setHourIndex}
        />
      </main>

      <footer className="kw-bottom">
        <Timeline
          times={timeAxis}
          ridableIdx={ridableIdx}
          hourIndex={hourIndex}
          spots={tableSpots}
          forecasts={spotsForecast.byId}
          onChange={setHourIndex}
          onPickSpot={handlePickSpot}
        />
        <SpotForecastTable
          spots={tableSpots}
          forecasts={spotsForecast.byId}
          times={timeAxis}
          ridableIdx={ridableIdx}
          hourIndex={hourIndex}
          loading={spotsForecast.loading}
          error={spotsForecast.error}
          onPickSpot={handlePickSpot}
          onToggleFavorite={user.toggleFavorite}
          isFavorite={user.isFavorite}
          onJumpToHour={setHourIndex}
        />
      </footer>

      {syncOpen && <SyncModal sync={sync} onClose={() => setSyncOpen(false)} />}

      {pendingSpot && (
        <AddSpotModal
          initialLat={pendingSpot.lat}
          initialLon={pendingSpot.lon}
          existing={pendingSpot.editing}
          onCancel={() => setPendingSpot(null)}
          onDelete={
            pendingSpot.editing
              ? () => {
                  user.removeCustom(pendingSpot.editing!.id);
                  setSelection(null);
                  setPendingSpot(null);
                }
              : undefined
          }
          onSave={(draft) => {
            if (pendingSpot.editing) {
              user.updateCustom(pendingSpot.editing.id, draft);
              setSelection({
                lat: draft.lat,
                lon: draft.lon,
                label: draft.name,
                spot: { ...pendingSpot.editing, ...draft },
              });
            } else {
              const created = user.addCustom(draft);
              user.toggleFavorite(created.id);
              setSelection({
                lat: created.lat,
                lon: created.lon,
                label: created.name,
                spot: created,
              });
            }
            setPendingSpot(null);
          }}
        />
      )}
    </div>
  );
}
