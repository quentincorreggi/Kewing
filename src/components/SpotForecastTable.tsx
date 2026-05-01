import { useMemo } from "react";
import type { HourlyForecast, Spot } from "../types";
import { spotScore } from "../utils/spotScore";
import { windColor, windDirectionToCardinal } from "../utils/wind";

interface Props {
  spots: Spot[];
  forecasts: Map<string, HourlyForecast>;
  hourIndex: number;
  /** Width in hours of each column. */
  windowHours?: number;
  /** Number of columns to show. */
  columns?: number;
  loading: boolean;
  error: string | null;
  onPickSpot: (spot: Spot) => void;
  onToggleFavorite: (id: string) => void;
  isFavorite: (id: string) => boolean;
  onJumpToHour: (i: number) => void;
}

interface Cell {
  startHour: number;
  endHour: number;
  avgWind: number;
  avgDir: number;
  score: number;
  isCurrent: boolean;
}

interface Row {
  spot: Spot;
  cells: Cell[];
  bestScore: number;
}

function meanDirection(degs: number[]): number {
  let x = 0;
  let y = 0;
  let n = 0;
  for (const d of degs) {
    if (!isFinite(d)) continue;
    const r = (d * Math.PI) / 180;
    x += Math.cos(r);
    y += Math.sin(r);
    n++;
  }
  if (n === 0) return NaN;
  const ang = (Math.atan2(y / n, x / n) * 180) / Math.PI;
  return (ang + 360) % 360;
}

function formatHourTick(iso: string | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    weekday: "short",
    hour: "2-digit",
  });
}

export default function SpotForecastTable({
  spots,
  forecasts,
  hourIndex,
  windowHours = 5,
  columns = 12,
  loading,
  error,
  onPickSpot,
  onToggleFavorite,
  isFavorite,
  onJumpToHour,
}: Props) {
  const rows = useMemo<Row[]>(() => {
    return spots.map((spot) => {
      const f = forecasts.get(spot.id);
      const cells: Cell[] = [];
      let bestScore = 0;
      for (let c = 0; c < columns; c++) {
        const startHour = c * windowHours;
        const endHour = startHour + windowHours;
        if (!f) {
          cells.push({
            startHour,
            endHour,
            avgWind: NaN,
            avgDir: NaN,
            score: 0,
            isCurrent: hourIndex >= startHour && hourIndex < endHour,
          });
          continue;
        }
        const speeds: number[] = [];
        const dirs: number[] = [];
        for (let i = startHour; i < endHour && i < f.windSpeed10m.length; i++) {
          const s = f.windSpeed10m[i];
          if (isFinite(s)) speeds.push(s);
          dirs.push(f.windDirection10m[i]);
        }
        const avgWind = speeds.length
          ? speeds.reduce((a, b) => a + b, 0) / speeds.length
          : NaN;
        const avgDir = meanDirection(dirs);
        const score = isFinite(avgWind) ? spotScore(spot, avgWind, avgDir) : 0;
        if (score > bestScore) bestScore = score;
        cells.push({
          startHour,
          endHour,
          avgWind,
          avgDir,
          score,
          isCurrent: hourIndex >= startHour && hourIndex < endHour,
        });
      }
      return { spot, cells, bestScore };
    });
  }, [spots, forecasts, hourIndex, columns, windowHours]);

  // Per-column best spot id (used to highlight the leader for each window).
  const bestPerCol = useMemo<(string | null)[]>(() => {
    const out: (string | null)[] = [];
    for (let c = 0; c < columns; c++) {
      let best: { id: string; score: number } | null = null;
      for (const r of rows) {
        const s = r.cells[c]?.score ?? 0;
        if (s > 0 && (!best || s > best.score)) best = { id: r.spot.id, score: s };
      }
      out.push(best?.id ?? null);
    }
    return out;
  }, [rows, columns]);

  // Header labels: pick the iso time at column start from the first forecast.
  const sample = useMemo<HourlyForecast | undefined>(() => {
    for (const f of forecasts.values()) return f;
    return undefined;
  }, [forecasts]);

  if (spots.length === 0) {
    return (
      <div className="kw-spots-table-empty">
        Pin a spot on the map or favorite one to see its forecast here.
      </div>
    );
  }

  return (
    <div className="kw-spots-table-wrap">
      <div className="kw-spots-table-head">
        <strong>Spots forecast</strong>
        <span className="kw-muted">
          avg wind every {windowHours}h · click a cell to jump
        </span>
        {loading && <span className="kw-muted">· loading…</span>}
        {error && <span className="kw-error-inline">· {error}</span>}
      </div>
      <div className="kw-spots-table-scroll">
        <table className="kw-spots-table">
          <thead>
            <tr>
              <th className="kw-spots-th-spot">Spot</th>
              {Array.from({ length: columns }).map((_, c) => (
                <th key={c}>
                  {formatHourTick(sample?.time[c * windowHours])}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.spot.id}>
                <th className="kw-spots-th-spot">
                  <button
                    type="button"
                    className={`kw-fav-toggle ${isFavorite(row.spot.id) ? "is-fav" : ""}`}
                    onClick={() => onToggleFavorite(row.spot.id)}
                    aria-label={
                      isFavorite(row.spot.id)
                        ? "Remove from favorites"
                        : "Add to favorites"
                    }
                  >
                    {isFavorite(row.spot.id) ? "★" : "☆"}
                  </button>
                  <button
                    type="button"
                    className="kw-spots-name"
                    onClick={() => onPickSpot(row.spot)}
                  >
                    {row.spot.symbol && (
                      <span className="kw-spots-symbol">{row.spot.symbol}</span>
                    )}
                    <span>{row.spot.name}</span>
                  </button>
                </th>
                {row.cells.map((cell, ci) => {
                  const isLeader = bestPerCol[ci] === row.spot.id && cell.score > 0;
                  return (
                    <td
                      key={ci}
                      className={[
                        "kw-spots-cell",
                        cell.isCurrent ? "is-current" : "",
                        isLeader ? "is-leader" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      onClick={() => onJumpToHour(cell.startHour)}
                    >
                      {isFinite(cell.avgWind) ? (
                        <>
                          <span
                            className="kw-pill"
                            style={{
                              background: windColor(cell.avgWind),
                              opacity: 0.6 + 0.4 * cell.score,
                            }}
                          >
                            {Math.round(cell.avgWind)}
                          </span>
                          <span className="kw-spots-dir">
                            {isFinite(cell.avgDir)
                              ? windDirectionToCardinal(cell.avgDir)
                              : ""}
                          </span>
                        </>
                      ) : (
                        <span className="kw-muted">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
