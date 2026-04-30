interface Props {
  times: string[];
  hourIndex: number;
  onChange: (i: number) => void;
}

function formatTime(iso: string): { day: string; hour: string } {
  const d = new Date(iso);
  const day = d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  const hour = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return { day, hour };
}

export default function Timeline({ times, hourIndex, onChange }: Props) {
  if (!times.length) {
    return (
      <div className="kw-timeline kw-timeline-empty">
        <span>Loading timeline…</span>
      </div>
    );
  }

  const safeIdx = Math.min(Math.max(hourIndex, 0), times.length - 1);
  const current = formatTime(times[safeIdx]);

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
      </div>
      <div className="kw-timeline-slider-wrap">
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
