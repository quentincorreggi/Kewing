import { useMemo } from "react";
import type { HourlyForecast, Spot } from "../types";
import { spotScore } from "../utils/spotScore";
import { windColor, windFlowAngle } from "../utils/wind";

interface Props {
  spots: Spot[];
  forecasts: Map<string, HourlyForecast>;
  /** Local ISO timestamps, one per raw forecast hour (parallel to forecast arrays). */
  times: string[];
  /** Raw indices of the ridable daylight hours in `times`. */
  ridableIdx: number[];
  hourIndex: number;
  loading: boolean;
  error: string | null;
  onPickSpot: (spot: Spot) => void;
  onToggleFavorite: (id: string) => void;
  isFavorite: (id: string) => boolean;
  onJumpToHour: (i: number) => void;
}

// Each table column covers two consecutive ridable hours so the column grid
// lines up with the timeline slider above.
const HOURS_PER_COL = 2;

interface Cell {
  rawIndices: number[];
  avgWind: number;
  avgGust: number;
  avgDir: number;
  score: number;
  isCurrent: boolean;
}

interface Row {
  spot: Spot;
  cells: Cell[];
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

function formatColHeader(iso: string | undefined): {
  day: string;
  hour: string;
} {
  if (!iso) return { day: "", hour: "—" };
  const d = new Date(iso);
  return {
    day: d.toLocaleDateString(undefined, { weekday: "short" }),
    hour: d.toLocaleTimeString(undefined, { hour: "2-digit" }),
  };
}

export default function SpotForecastTable({
  spots,
  forecasts,
  times,
  ridableIdx,
  hourIndex,
  loading,
  error,
  onPickSpot,
  onToggleFavorite,
  isFavorite,
  onJumpToHour,
}: Props) {
  const colSlots = useMemo<number[][]>(() => {
    const out: number[][] = [];
    for (let i = 0; i < ridableIdx.length; i += HOURS_PER_COL) {
      out.push(ridableIdx.slice(i, i + HOURS_PER_COL));
    }
    return out;
  }, [ridableIdx]);

  const rows = useMemo<Row[]>(() => {
    return spots.map((spot) => {
      const f = forecasts.get(spot.id);
      const cells: Cell[] = colSlots.map((rawIndices) => {
        if (!f) {
          return {
            rawIndices,
            avgWind: NaN,
            avgGust: NaN,
            avgDir: NaN,
            score: 0,
            isCurrent: rawIndices.includes(hourIndex),
          };
        }
        const speeds: number[] = [];
        const gusts: number[] = [];
        const dirs: number[] = [];
        for (const i of rawIndices) {
          if (i >= f.windSpeed10m.length) continue;
          if (isFinite(f.windSpeed10m[i])) speeds.push(f.windSpeed10m[i]);
          if (isFinite(f.windGusts10m?.[i])) gusts.push(f.windGusts10m[i]);
          dirs.push(f.windDirection10m[i]);
        }
        const avgWind = speeds.length
          ? speeds.reduce((a, b) => a + b, 0) / speeds.length
          : NaN;
        const avgGust = gusts.length
          ? gusts.reduce((a, b) => a + b, 0) / gusts.length
          : NaN;
        const avgDir = meanDirection(dirs);
        const score = isFinite(avgWind) ? spotScore(spot, avgWind, avgDir) : 0;
        return {
          rawIndices,
          avgWind,
          avgGust,
          avgDir,
          score,
          isCurrent: rawIndices.includes(hourIndex),
        };
      });
      return { spot, cells };
    });
  }, [spots, forecasts, hourIndex, colSlots]);

  const bestPerCol = useMemo<(string | null)[]>(() => {
    return colSlots.map((_, c) => {
      let best: { id: string; score: number } | null = null;
      for (const r of rows) {
        const s = r.cells[c]?.score ?? 0;
        if (s > 0 && (!best || s > best.score)) best = { id: r.spot.id, score: s };
      }
      return best?.id ?? null;
    });
  }, [rows, colSlots]);

  const dayBoundaries = useMemo<Set<number>>(() => {
    const set = new Set<number>();
    let lastKey = "";
    colSlots.forEach((slot, c) => {
      const iso = times[slot[0]];
      if (!iso) return;
      const d = new Date(iso);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (key !== lastKey) {
        lastKey = key;
        if (c > 0) set.add(c);
      }
    });
    return set;
  }, [colSlots, times]);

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
          2h slots · 8AM–8PM · click a cell to jump
        </span>
        {loading && <span className="kw-muted">· loading…</span>}
        {error && <span className="kw-error-inline">· {error}</span>}
      </div>
      <div className="kw-spots-table-scroll">
        <table className="kw-spots-table">
          <thead>
            <tr>
              <th className="kw-spots-th-spot">Spot</th>
              {colSlots.map((slot, c) => {
                const { day, hour } = formatColHeader(times[slot[0]]);
                const isDayStart = c === 0 || dayBoundaries.has(c);
                return (
                  <th
                    key={c}
                    className={isDayStart ? "is-day-start" : ""}
                  >
                    <span className="kw-col-day">
                      {isDayStart ? day : " "}
                    </span>
                    <span className="kw-col-hour">{hour}</span>
                  </th>
                );
              })}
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
                  const isDayStart = ci === 0 || dayBoundaries.has(ci);
                  const cls = [
                    "kw-spots-cell",
                    cell.isCurrent ? "is-current" : "",
                    isLeader ? "is-leader" : "",
                    isDayStart ? "is-day-start" : "",
                  ]
                    .filter(Boolean)
                    .join(" ");
                  return (
                    <td
                      key={ci}
                      className={cls}
                      onClick={() => onJumpToHour(cell.rawIndices[0])}
                    >
                      {isFinite(cell.avgWind) ? (
                        <div className="kw-spots-cell-content">
                          <span
                            className="kw-spots-arrow"
                            style={{
                              background: windColor(cell.avgWind),
                              transform: isFinite(cell.avgDir)
                                ? `rotate(${windFlowAngle(cell.avgDir)}deg)`
                                : undefined,
                              opacity: 0.55 + 0.45 * cell.score,
                            }}
                            title={`${Math.round(cell.avgWind)} kn${
                              isFinite(cell.avgGust)
                                ? ` · gust ${Math.round(cell.avgGust)} kn`
                                : ""
                            }`}
                          >
                            <svg
                              viewBox="0 0 16 24"
                              width="14"
                              height="20"
                              aria-hidden
                            >
                              <path
                                d="M8 1 L2 12 L6 12 L6 23 L10 23 L10 12 L14 12 Z"
                                fill="#fff"
                                stroke="rgba(0,0,0,0.4)"
                                strokeWidth="0.7"
                              />
                            </svg>
                          </span>
                          <span className="kw-spots-speeds">
                            <span className="kw-spots-avg">
                              {Math.round(cell.avgWind)}
                            </span>
                            {isFinite(cell.avgGust) && (
                              <>
                                <span className="kw-spots-sep">·</span>
                                <span className="kw-spots-gust">
                                  {Math.round(cell.avgGust)}
                                </span>
                              </>
                            )}
                          </span>
                        </div>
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
