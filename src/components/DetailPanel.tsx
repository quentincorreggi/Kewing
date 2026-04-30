import { useEffect, useState } from "react";
import { fetchForecast } from "../api/openMeteo";
import type { LiveStation } from "../api/pioupiou";
import type { HourlyForecast, LayerKind, Spot } from "../types";
import { sunColor, tempColor, windColor, windDirectionToCardinal } from "../utils/wind";

export interface Selection {
  lat: number;
  lon: number;
  label: string;
  spot?: Spot;
  station?: LiveStation;
}

interface Props {
  selection: Selection | null;
  layer: LayerKind;
  hourIndex: number;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  onEditSpot?: () => void;
  onClose: () => void;
  onJumpToHour: (i: number) => void;
}

function formatHour(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function DetailPanel({
  selection,
  layer,
  hourIndex,
  isFavorite,
  onToggleFavorite,
  onEditSpot,
  onClose,
  onJumpToHour,
}: Props) {
  const [forecast, setForecast] = useState<HourlyForecast | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selection) {
      setForecast(null);
      return;
    }
    setLoading(true);
    setError(null);
    let cancelled = false;
    fetchForecast(selection.lat, selection.lon, 7)
      .then((f) => {
        if (cancelled) return;
        setForecast(f);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(String(e));
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selection?.lat, selection?.lon]);

  if (!selection) return null;

  const spot = selection.spot;
  const favWind =
    spot?.favoriteWindDeg != null
      ? `${windDirectionToCardinal(spot.favoriteWindDeg)} (${Math.round(spot.favoriteWindDeg)}°)`
      : null;

  return (
    <aside className="kw-detail">
      <header className="kw-detail-header">
        <div className="kw-detail-title-wrap">
          <div className="kw-detail-title">
            {spot?.symbol ? <span className="kw-detail-symbol">{spot.symbol}</span> : null}
            {selection.label}
          </div>
          <div className="kw-detail-coords">
            {selection.lat.toFixed(3)}, {selection.lon.toFixed(3)}
            {spot?.notes ? <span> · {spot.notes}</span> : null}
            {favWind ? <span> · ☼ {favWind}</span> : null}
          </div>
        </div>
        <div className="kw-detail-actions">
          {spot && (
            <button
              type="button"
              className={`kw-icon-btn ${isFavorite ? "is-fav" : ""}`}
              onClick={onToggleFavorite}
              aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
              title={isFavorite ? "Remove from favorites" : "Add to favorites"}
            >
              {isFavorite ? "★" : "☆"}
            </button>
          )}
          {spot?.custom && onEditSpot && (
            <button
              type="button"
              className="kw-icon-btn"
              onClick={onEditSpot}
              aria-label="Edit spot"
              title="Edit spot"
            >
              ✎
            </button>
          )}
          <button onClick={onClose} className="kw-close" aria-label="Close detail panel">
            ×
          </button>
        </div>
      </header>

      {selection.station && <LiveBlock station={selection.station} />}

      {loading && <div className="kw-detail-status">Loading forecast…</div>}
      {error && <div className="kw-detail-status kw-error">{error}</div>}

      {forecast && (
        <div className="kw-detail-body">
          <table className="kw-table">
            <thead>
              <tr>
                <th>Hour</th>
                {layer === "wind" && (
                  <>
                    <th>Wind</th>
                    <th>Gust</th>
                    <th>Dir</th>
                  </>
                )}
                {layer === "temperature" && (
                  <>
                    <th>Temp</th>
                    <th>Feels</th>
                    <th>Rain</th>
                  </>
                )}
                {layer === "sun" && (
                  <>
                    <th>Cloud</th>
                    <th>UV</th>
                    <th>Rain</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {forecast.time.map((t, i) => {
                const isCurrent = i === hourIndex;
                return (
                  <tr
                    key={t}
                    className={isCurrent ? "kw-row-current" : ""}
                    onClick={() => onJumpToHour(i)}
                  >
                    <td>{formatHour(t)}</td>
                    {layer === "wind" && (
                      <>
                        <td>
                          <span
                            className="kw-pill"
                            style={{ background: windColor(forecast.windSpeed10m[i]) }}
                          >
                            {Math.round(forecast.windSpeed10m[i])} kn
                          </span>
                        </td>
                        <td>{Math.round(forecast.windGusts10m[i])} kn</td>
                        <td>
                          {windDirectionToCardinal(forecast.windDirection10m[i])}{" "}
                          <span className="kw-muted">
                            {Math.round(forecast.windDirection10m[i])}°
                          </span>
                        </td>
                      </>
                    )}
                    {layer === "temperature" && (
                      <>
                        <td>
                          <span
                            className="kw-pill"
                            style={{ background: tempColor(forecast.temperature2m[i]) }}
                          >
                            {Math.round(forecast.temperature2m[i])}°C
                          </span>
                        </td>
                        <td>{Math.round(forecast.apparentTemperature[i])}°C</td>
                        <td>{forecast.precipitation[i].toFixed(1)} mm</td>
                      </>
                    )}
                    {layer === "sun" && (
                      <>
                        <td>
                          <span
                            className="kw-pill"
                            style={{ background: sunColor(forecast.cloudCover[i]) }}
                          >
                            {Math.round(forecast.cloudCover[i])}%
                          </span>
                        </td>
                        <td>{forecast.uvIndex[i]?.toFixed(1) ?? "—"}</td>
                        <td>{forecast.precipitation[i].toFixed(1)} mm</td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </aside>
  );
}

function ageString(iso: string | null): string {
  if (!iso) return "no recent data";
  const ms = Date.now() - new Date(iso).getTime();
  if (!isFinite(ms) || ms < 0) return "—";
  const m = Math.round(ms / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return `${h} h ago`;
}

function LiveBlock({ station }: { station: LiveStation }) {
  const hasWind = isFinite(station.windAvg);
  const hasDir = isFinite(station.windHeading);
  const color = hasWind ? windColor(station.windAvg) : "#3a4a5e";
  return (
    <div className="kw-live-block">
      <div className="kw-live-block-head">
        <span className="kw-live-tag">LIVE</span>
        <span>Pioupiou · {station.name}</span>
        <span className="kw-muted">{ageString(station.observedAt)}</span>
      </div>
      <div className="kw-live-block-grid">
        <div>
          <div className="kw-muted">Avg</div>
          <span className="kw-pill" style={{ background: color }}>
            {hasWind ? `${Math.round(station.windAvg)} kn` : "—"}
          </span>
        </div>
        <div>
          <div className="kw-muted">Min</div>
          <strong>
            {isFinite(station.windMin) ? `${Math.round(station.windMin)} kn` : "—"}
          </strong>
        </div>
        <div>
          <div className="kw-muted">Max</div>
          <strong>
            {isFinite(station.windMax) ? `${Math.round(station.windMax)} kn` : "—"}
          </strong>
        </div>
        <div>
          <div className="kw-muted">Dir</div>
          <strong>
            {hasDir
              ? `${windDirectionToCardinal(station.windHeading)} ${Math.round(station.windHeading)}°`
              : "—"}
          </strong>
        </div>
      </div>
      {!station.online && (
        <div className="kw-muted" style={{ marginTop: 4 }}>
          Station marked offline
        </div>
      )}
    </div>
  );
}
