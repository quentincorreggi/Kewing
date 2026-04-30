import type { LayerKind } from "../types";

interface Props {
  value: LayerKind;
  onChange: (layer: LayerKind) => void;
}

const OPTIONS: { id: LayerKind; label: string; icon: string }[] = [
  { id: "wind", label: "Wind", icon: "🌬" },
  { id: "temperature", label: "Temp", icon: "🌡" },
  { id: "sun", label: "Sun", icon: "☀" },
];

export default function LayerSwitcher({ value, onChange }: Props) {
  return (
    <div className="kw-layer-switcher" role="tablist" aria-label="Forecast layer">
      {OPTIONS.map((o) => (
        <button
          key={o.id}
          role="tab"
          aria-selected={value === o.id}
          className={`kw-layer-btn ${value === o.id ? "active" : ""}`}
          onClick={() => onChange(o.id)}
        >
          <span className="kw-layer-icon" aria-hidden>{o.icon}</span>
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}
