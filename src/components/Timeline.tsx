import { useMemo } from "react";
import type { HourlyForecast, Spot } from "../types";
import { spotScore } from "../utils/spotScore";

interface Props {
  times: string[];
  hourIndex: number;
  spots: Spot[];
  forecasts: Map<string, HourlyForecast>;
  onChange: (i: number) => void;
  onPickSpot?: (spot: Spot) => void;
}

interface BestSlot {
  startIdx: number;
  endIdx: number;
  spot: Spot | null;
  score: number;
}

const SLOT_HOURS = 6;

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

function bestSpotInRange(
  spots: Spot[],
  forecasts: Map<string, HourlyForecast>,
  start: number,
  end: number,
): { spot: Spot | null; score: number } {
  let best: { spot: Spot; score: number } | null = null;
  for (const spot of spots) {
    const f = forecasts.get(spot.id);
    if (!f) continue;
    let sum = 0;
    let n = 0;
    for (let i = start; i < end && i < f.windSpeed10m.length; i++) {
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

export default function Timeline({
  times,
  hourIndex,
  spots,
  forecasts,
  onChange,
  onPickSpot,
}: Props) {
  const slots = useMemo<BestSlot[]>(() => {
    if (!times.length) return [];
    const out: BestSlot[] = [];
    for (let i = 0; i < times.length; i += SLOT_HOURS) {
      const start = i;
      const end = Math.min(i + SLOT_HOURS, times.length);
      const { spot, score } = bestSpotInRange(spots, forecasts, start, end);
      out.push({ startIdx: start, endIdx: end, spot, score });
    }
    return out;
  }, [times, spots, forecasts]);

  if (!times.length) {
    return (
      <div className="kw-timeline kw-timeline-empty">
        <span>Loading timeline…</span>
      </div>
    );
  }

  const safeIdx = Math.min(Math.max(hourIndex, 0), times.length - 1);
  const current = formatTime(times[safeIdx]);
  const currentSlot = slots.find(
    (s) => safeIdx >= s.startIdx && safeIdx < s.endIdx,
  );

  // Day tick markers (every 24h step relative to first hour).
  const ticks: { idx: number; label: string }[] = [];
  for (let i = 0; i < times.length; i += 24) {
    ticks.push({
      idx: i,
      label: new Date(times[i]).toLocaleDateString(undefined, { weekday: "short" }),
    });
  }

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
              const left = (slot.startIdx / Math.max(1, times.length - 1)) * 100;
              const width =
                ((slot.endIdx - slot.startIdx) / Math.max(1, times.length - 1)) * 100;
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
                  onClick={() => onChange(slot.startIdx)}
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
          max={times.length - 1}
          step={1}
          value={safeIdx}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label="Forecast hour"
        />
        <div className="kw-timeline-ticks">
          {ticks.map((t) => (
            <button
              key={t.idx}
              className={`kw-tick ${safeIdx >= t.idx && safeIdx < t.idx + 24 ? "active" : ""}`}
              style={{ left: `${(t.idx / (times.length - 1)) * 100}%` }}
              onClick={() => onChange(t.idx + 12)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="kw-timeline-actions">
        <button onClick={() => onChange(0)} className="kw-mini-btn">Now</button>
        <button
          onClick={() => onChange(Math.max(0, safeIdx - 1))}
          className="kw-mini-btn"
          aria-label="Previous hour"
        >−1h</button>
        <button
          onClick={() => onChange(Math.min(times.length - 1, safeIdx + 1))}
          className="kw-mini-btn"
          aria-label="Next hour"
        >+1h</button>
      </div>
    </div>
  );
}
