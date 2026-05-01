import { useState } from "react";
import type { UseSyncResult } from "../hooks/useSync";

interface Props {
  sync: UseSyncResult;
  onClose: () => void;
}

function formatRelative(iso: string | null): string {
  if (!iso) return "never";
  const ms = Date.now() - new Date(iso).getTime();
  if (!isFinite(ms) || ms < 0) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} d ago`;
}

export default function SyncModal({ sync, onClose }: Props) {
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingReplace, setPendingReplace] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!sync.enabled) {
    return (
      <div className="kw-modal-backdrop" onClick={onClose}>
        <div className="kw-modal" onClick={(e) => e.stopPropagation()}>
          <header className="kw-modal-header">
            <span>Sync not configured</span>
            <button
              type="button"
              className="kw-close"
              onClick={onClose}
              aria-label="Close"
            >
              ×
            </button>
          </header>
          <p className="kw-muted" style={{ margin: 0, fontSize: 12 }}>
            To sync spots across devices, set <code>VITE_SUPABASE_URL</code> and{" "}
            <code>VITE_SUPABASE_ANON_KEY</code> in <code>.env.local</code>, then
            rebuild the app.
          </p>
          <footer className="kw-modal-footer">
            <button type="button" className="kw-btn" onClick={onClose}>
              Close
            </button>
          </footer>
        </div>
      </div>
    );
  }

  async function handleCreate() {
    setBusy(true);
    try {
      await sync.createCode();
    } finally {
      setBusy(false);
    }
  }

  async function handleAdopt(force = false) {
    const trimmed = pasted.trim();
    if (!trimmed) return;
    if (!force && sync.code) {
      setPendingReplace(trimmed);
      return;
    }
    setBusy(true);
    try {
      await sync.useCode(trimmed);
      setPasted("");
      setPendingReplace(null);
    } catch {
      /* error already surfaced via sync.error */
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy() {
    if (!sync.code) return;
    try {
      await navigator.clipboard.writeText(sync.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="kw-modal-backdrop" onClick={onClose}>
      <div className="kw-modal" onClick={(e) => e.stopPropagation()}>
        <header className="kw-modal-header">
          <span>Sync spots across devices</span>
          <button
            type="button"
            className="kw-close"
            onClick={onClose}
            aria-label="Close"
          >
            ×
          </button>
        </header>

        {sync.code ? (
          <div className="kw-sync-block">
            <div className="kw-muted kw-sync-label">Your sync code</div>
            <div className="kw-sync-code">
              <code>{sync.code}</code>
              <button
                type="button"
                className="kw-btn kw-btn-small"
                onClick={handleCopy}
              >
                {copied ? "Copied!" : "Copy"}
              </button>
            </div>
            <div className="kw-muted kw-sync-status">
              {sync.status === "syncing" && <>Syncing…</>}
              {sync.status === "synced" && (
                <>Synced {formatRelative(sync.lastSyncedAt)}</>
              )}
              {sync.status === "error" && (
                <span className="kw-error-inline">
                  {sync.error ?? "Sync error"}
                </span>
              )}
              {sync.status === "idle" && <>Idle</>}
            </div>
            <p className="kw-muted kw-sync-help">
              Enter this code on another device to load your spots there.
              Anyone with this code can read and edit your spots — keep it
              private.
            </p>
            <div className="kw-sync-divider" />
            <div className="kw-muted kw-sync-label">Use a different code</div>
            <div className="kw-sync-input-row">
              <input
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                placeholder="XXXX-XXXX-XXXX"
                disabled={busy}
              />
              <button
                type="button"
                className="kw-btn"
                disabled={busy || !pasted.trim()}
                onClick={() => handleAdopt(false)}
              >
                Switch
              </button>
            </div>
            {pendingReplace && (
              <div className="kw-sync-warning">
                Switch to <code>{pendingReplace}</code>? Your local spots will
                be replaced if that code already has data.
                <div className="kw-sync-warning-actions">
                  <button
                    type="button"
                    className="kw-btn"
                    onClick={() => setPendingReplace(null)}
                    disabled={busy}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="kw-btn kw-btn-primary"
                    onClick={() => handleAdopt(true)}
                    disabled={busy}
                  >
                    Switch
                  </button>
                </div>
              </div>
            )}
            <footer className="kw-modal-footer">
              <button
                type="button"
                className="kw-btn kw-btn-danger"
                onClick={sync.disconnect}
                disabled={busy}
              >
                Disconnect
              </button>
              <button type="button" className="kw-btn" onClick={onClose}>
                Done
              </button>
            </footer>
          </div>
        ) : (
          <div className="kw-sync-block">
            <p className="kw-muted kw-sync-help">
              Save your spots in the cloud and load them on any device by
              entering a sync code. No account or password — just keep the code
              somewhere safe.
            </p>

            <button
              type="button"
              className="kw-btn kw-btn-primary kw-sync-cta"
              onClick={handleCreate}
              disabled={busy}
            >
              {busy ? "Creating…" : "Get a sync code"}
            </button>

            <div className="kw-sync-divider" />

            <div className="kw-muted kw-sync-label">
              Already have a code? Enter it
            </div>
            <div className="kw-sync-input-row">
              <input
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                placeholder="XXXX-XXXX-XXXX"
                disabled={busy}
              />
              <button
                type="button"
                className="kw-btn kw-btn-primary"
                disabled={busy || !pasted.trim()}
                onClick={() => handleAdopt(true)}
              >
                Load
              </button>
            </div>

            {sync.error && (
              <div className="kw-sync-warning">
                <span className="kw-error-inline">{sync.error}</span>
              </div>
            )}

            <footer className="kw-modal-footer">
              <button type="button" className="kw-btn" onClick={onClose}>
                Close
              </button>
            </footer>
          </div>
        )}
      </div>
    </div>
  );
}
