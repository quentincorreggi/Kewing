import { useEffect, useState } from "react";
import { fetchForecast } from "../api/openMeteo";
import type { HourlyForecast, LayerKind, Spot } from "../types";
import { sunColor, tempColor, windColor, windDirectionToCardinal } from "../utils/wind";

export interface Selection {
  lat: number;
  lon: number;
  label: string;
  spot?: Spot;
}

interface Props {
  selection: Selection | null;
  layer: LayerKind;
  hourIndex: number;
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

  return (
    <aside className="kw-detail">
      <header className="kw-detail-header">
        <div>
          <div className="kw-detail-title">{selection.label}</div>
          <div className="kw-detail-coords">
            {selection.lat.toFixed(3)}, {selection.lon.toFixed(3)}
            {selection.spot?.notes ? <span> · {selection.spot.notes}</span> : null}
          </div>
        </div>
        <button onClick={onClose} className="kw-close" aria-label="Close detail panel">
          ×
        </button>
      </header>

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
