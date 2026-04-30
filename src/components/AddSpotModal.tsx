import { useEffect, useState } from "react";
import { SPOT_SYMBOLS } from "../types";
import type { Spot, SpotSymbol } from "../types";
import { COMPASS_OPTIONS } from "../utils/spotScore";

interface Props {
  /** Initial location; required when creating a new spot. */
  initialLat: number;
  initialLon: number;
  /** Existing spot when editing. */
  existing?: Spot;
  onSave: (draft: {
    name: string;
    lat: number;
    lon: number;
    symbol: SpotSymbol;
    favoriteWindDeg: number | undefined;
    notes?: string;
  }) => void;
  onCancel: () => void;
  onDelete?: () => void;
}

const NO_DIR = -1;

export default function AddSpotModal({
  initialLat,
  initialLon,
  existing,
  onSave,
  onCancel,
  onDelete,
}: Props) {
  const [name, setName] = useState(existing?.name ?? "");
  const [symbol, setSymbol] = useState<SpotSymbol>(existing?.symbol ?? "🏄");
  const [windDeg, setWindDeg] = useState<number>(
    existing?.favoriteWindDeg ?? NO_DIR,
  );
  const [notes, setNotes] = useState(existing?.notes ?? "");

  useEffect(() => {
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") onCancel();
    }
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [onCancel]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onSave({
      name: trimmed,
      lat: existing?.lat ?? initialLat,
      lon: existing?.lon ?? initialLon,
      symbol,
      favoriteWindDeg: windDeg === NO_DIR ? undefined : windDeg,
      notes: notes.trim() || undefined,
    });
  }

  return (
    <div className="kw-modal-backdrop" onClick={onCancel}>
      <form
        className="kw-modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <header className="kw-modal-header">
          <span>{existing ? "Edit spot" : "New spot"}</span>
          <button
            type="button"
            className="kw-close"
            onClick={onCancel}
            aria-label="Cancel"
          >
            ×
          </button>
        </header>

        <label className="kw-field">
          <span>Name</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="My secret spot"
            required
            maxLength={64}
          />
        </label>

        <div className="kw-field">
          <span>Symbol</span>
          <div className="kw-symbol-grid">
            {SPOT_SYMBOLS.map((s) => (
              <button
                key={s}
                type="button"
                className={`kw-symbol-btn ${s === symbol ? "active" : ""}`}
                onClick={() => setSymbol(s)}
                aria-label={`Symbol ${s}`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        <label className="kw-field">
          <span>Favorite wind orientation</span>
          <select
            value={windDeg}
            onChange={(e) => setWindDeg(Number(e.target.value))}
          >
            <option value={NO_DIR}>Any direction</option>
            {COMPASS_OPTIONS.map((o) => (
              <option key={o.label} value={o.deg}>
                {o.label} ({o.deg}°)
              </option>
            ))}
          </select>
        </label>

        <label className="kw-field">
          <span>Notes (optional)</span>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Cross-onshore, shallow lagoon, etc."
            maxLength={120}
          />
        </label>

        <div className="kw-modal-coords kw-muted">
          {(existing?.lat ?? initialLat).toFixed(4)},{" "}
          {(existing?.lon ?? initialLon).toFixed(4)}
        </div>

        <footer className="kw-modal-footer">
          {onDelete && (
            <button
              type="button"
              className="kw-btn kw-btn-danger"
              onClick={onDelete}
            >
              Delete
            </button>
          )}
          <button type="button" className="kw-btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="kw-btn kw-btn-primary">
            {existing ? "Save" : "Add spot"}
          </button>
        </footer>
      </form>
    </div>
  );
}
