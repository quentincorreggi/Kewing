import { useMemo } from "react";
import type { HourlyForecast, Spot } from "../types";
import { spotScore } from "../utils/spotScore";

interface Props {
  times: string[];
  /** Raw hour indices (into `times`) that are inside the ridable daylight window. */
  ridableIdx: number[];
  hourIndex: number;
  spots: Spot[];
  forecasts: Map<string, HourlyForecast>;
  onChange: (i: number) => void;
  onPickSpot?: (spot: Spot) => void;
}

interface BestSlot {
  startDisplay: number;
  endDisplay: number;
  startRaw: number;
  spot: Spot | null;
  score: number;
}

// Half-day buckets when displaying the best-spot strip — 6 ridable hours per
// slot means an AM (8–14) and PM (14–20) cell per day.
const SLOT_DISPLAY_HOURS = 6;

function formatTime(iso: string): { day: string; hour: string } {
  const d = new Date(iso);
  const day = d.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const hour = d.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  return { day, hour };
}

function bestSpotInRawRange(
  spots: Spot[],
  forecasts: Map<string, HourlyForecast>,
  rawIndices: number[],
): { spot: Spot | null; score: number } {
  let best: { spot: Spot; score: number } | null = null;
  for (const spot of spots) {
    const f = forecasts.get(spot.id);
    if (!f) continue;
    let sum = 0;
    let n = 0;
    for (const i of rawIndices) {
      if (i >= f.windSpeed10m.length) continue;
      const s = spotScore(spot, f.windSpeed10m[i], f.windDirection10m[i]);
      if (isFinite(s)) {
        sum += s;
        n++;
      }
    }
    if (n === 0) continue;
    const avg = sum / n;
    if (!best || avg > best.score) best = { spot, score: avg };
  }
  return { spot: best?.spot ?? null, score: best?.score ?? 0 };
}

function nearestDisplayIdx(ridableIdx: number[], rawIdx: number): number {
  if (ridableIdx.length === 0) return 0;
  const direct = ridableIdx.indexOf(rawIdx);
  if (direct >= 0) return direct;
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < ridableIdx.length; i++) {
    const d = Math.abs(ridableIdx[i] - rawIdx);
    if (d < bestDiff) {
      bestDiff = d;
      best = i;
    }
  }
  return best;
}

export default function Timeline({
  times,
  ridableIdx,
  hourIndex,
  spots,
  forecasts,
  onChange,
  onPickSpot,
}: Props) {
  const N = ridableIdx.length;

  const slots = useMemo<BestSlot[]>(() => {
    if (!N) return [];
    const out: BestSlot[] = [];
    for (let i = 0; i < N; i += SLOT_DISPLAY_HOURS) {
      const start = i;
      const end = Math.min(i + SLOT_DISPLAY_HOURS, N);
      const rawIndices = ridableIdx.slice(start, end);
      const { spot, score } = bestSpotInRawRange(spots, forecasts, rawIndices);
      out.push({
        startDisplay: start,
        endDisplay: end,
        startRaw: ridableIdx[start],
        spot,
        score,
      });
    }
    return out;
  }, [ridableIdx, N, spots, forecasts]);

  // Day tick markers — one per calendar day at its first ridable slot.
  const ticks = useMemo<{ display: number; label: string }[]>(() => {
    const out: { display: number; label: string }[] = [];
    let lastKey = "";
    for (let i = 0; i < N; i++) {
      const d = new Date(times[ridableIdx[i]]);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (key !== lastKey) {
        lastKey = key;
        out.push({
          display: i,
          label: d.toLocaleDateString(undefined, { weekday: "short" }),
        });
      }
    }
    return out;
  }, [N, ridableIdx, times]);

  if (!times.length || !N) {
    return (
      <div className="kw-timeline kw-timeline-empty">
        <span>Loading timeline…</span>
      </div>
    );
  }

  const safeDisplay = nearestDisplayIdx(
    ridableIdx,
    Math.min(Math.max(hourIndex, 0), times.length - 1),
  );
  const currentRaw = ridableIdx[safeDisplay];
  const current = formatTime(times[currentRaw]);
  const currentSlot = slots.find(
    (s) => safeDisplay >= s.startDisplay && safeDisplay < s.endDisplay,
  );

  const denom = Math.max(1, N - 1);

  return (
    <div className="kw-timeline">
      <div className="kw-timeline-readout">
        <strong>{current.day}</strong>
        <span>{current.hour}</span>
        {currentSlot?.spot ? (
          <button
            type="button"
            className="kw-best-now"
            onClick={() => onPickSpot?.(currentSlot.spot!)}
            title={`Best spot now: ${currentSlot.spot.name}`}
          >
            <span className="kw-best-now-label">Best</span>
            <span className="kw-best-now-symbol">
              {currentSlot.spot.symbol ?? "★"}
            </span>
            <span className="kw-best-now-name">{currentSlot.spot.name}</span>
          </button>
        ) : null}
      </div>
      <div className="kw-timeline-slider-wrap">
        {slots.length > 0 && (
          <div className="kw-timeline-bestbar" aria-hidden>
            {slots.map((slot, i) => {
              const left = (slot.startDisplay / denom) * 100;
              const width =
                ((slot.endDisplay - slot.startDisplay) / denom) * 100;
              const intensity = Math.min(1, slot.score * 1.4);
              return (
                <button
                  key={i}
                  type="button"
                  className={`kw-bestbar-cell ${slot.spot ? "has-spot" : ""}`}
                  style={{
                    left: `${left}%`,
                    width: `${width}%`,
                    background: slot.spot
                      ? `rgba(93, 211, 93, ${0.18 + 0.55 * intensity})`
                      : "transparent",
                  }}
                  onClick={() => onChange(slot.startRaw)}
                  title={
                    slot.spot
                      ? `Best ${slot.spot.name} (${(slot.score * 100).toFixed(0)}%)`
                      : "No favored spot"
                  }
                >
                  {slot.spot?.symbol ?? (slot.spot ? "★" : "")}
                </button>
              );
            })}
          </div>
        )}
        <input
          className="kw-timeline-slider"
          type="range"
          min={0}
          max={denom}
          step={1}
          value={safeDisplay}
          onChange={(e) => onChange(ridableIdx[Number(e.target.value)])}
          aria-label="Forecast hour"
        />
        <div className="kw-timeline-ticks">
          {ticks.map((t, i) => {
            const next = ticks[i + 1]?.display ?? N;
            const isActive = safeDisplay >= t.display && safeDisplay < next;
            // Center each tick label on the day's midpoint so it doesn't pile
            // up on the slot boundary.
            const center = (t.display + next - 1) / 2;
            const jump = ridableIdx[Math.round(center)];
            return (
              <button
                key={t.display}
                className={`kw-tick ${isActive ? "active" : ""}`}
                style={{ left: `${(center / denom) * 100}%` }}
                onClick={() => onChange(jump)}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="kw-timeline-actions">
        <button onClick={() => onChange(ridableIdx[0])} className="kw-mini-btn">
          Now
        </button>
        <button
          onClick={() =>
            onChange(ridableIdx[Math.max(0, safeDisplay - 1)])
          }
          className="kw-mini-btn"
          aria-label="Previous hour"
        >
          −1h
        </button>
        <button
          onClick={() =>
            onChange(ridableIdx[Math.min(N - 1, safeDisplay + 1)])
          }
          className="kw-mini-btn"
          aria-label="Next hour"
        >
          +1h
        </button>
      </div>
    </div>
  );
}
