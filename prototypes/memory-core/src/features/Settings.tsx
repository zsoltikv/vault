import type { ReactNode } from "react";
import { Download, LogOut, UserRound } from "lucide-react";
import { useState } from "react";
import type { Entry } from "./archive";
import { Dialog } from "./Dialog";

export function Settings({
  entries,
  art,
  paused,
  setPaused,
  contrast,
  setContrast,
  signOut,
}: {
  entries: Entry[];
  art: ReactNode;
  paused: boolean;
  setPaused: (value: boolean) => void;
  contrast: boolean;
  setContrast: (value: boolean) => void;
  signOut: () => void;
}) {
  const [preview, setPreview] = useState(false);
  const [feedback, setFeedback] = useState("");
  const backup = {
    version: 1,
    format: "vault-memory-core-demo",
    synthetic: true,
    entries: entries
      .filter((entry) => entry.saved)
      .map(({ id, title, group, status, seasons }) => ({
        id,
        title,
        group,
        status,
        ...(seasons ? { seasons } : {}),
      })),
  };

  function download() {
    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "vault-memory-core-demo.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setPreview(false);
    setFeedback("Synthetic backup downloaded.");
  }

  return (
    <section className="settings page-content">
      <header className="collection-heading core-heading">
        {art}
        <p className="eyebrow">Settings</p>
        <h1>Archive control.</h1>
      </header>
      <section className="settings-section">
        <h2>Account</h2>
        <div className="settings-row">
          <UserRound size={25} />
          <div>
            <strong>Demo owner</strong>
            <p>Demo session only. No GitHub account is connected.</p>
          </div>
          <button className="button secondary" onClick={signOut}>
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </section>
      <section className="settings-section">
        <h2>Appearance</h2>
        <label className="settings-row setting-checkbox">
          <span>
            <strong>Pause the sculpture</strong>
            <small>
              Keep the Memory Core still. System reduced motion is always
              respected.
            </small>
          </span>
          <input
            type="checkbox"
            checked={paused}
            onChange={(event) => setPaused(event.target.checked)}
          />
        </label>
        <label className="settings-row setting-checkbox">
          <span>
            <strong>Brighter labels</strong>
            <small>Raise the contrast of captions and archive labels.</small>
          </span>
          <input
            type="checkbox"
            checked={contrast}
            onChange={(event) => setContrast(event.target.checked)}
          />
        </label>
      </section>
      <section className="settings-section">
        <h2>Backup</h2>
        <div className="settings-row backup-record">
          <div>
            <strong>Demo archive snapshot</strong>
            <p>Demo JSON only. Not a restore file.</p>
          </div>
          <button
            className="button secondary"
            onClick={() => {
              setPreview(true);
              setFeedback("");
            }}
          >
            <Download size={16} /> Preview export
          </button>
        </div>
        <p className="form-feedback" role="status">
          {feedback}
        </p>
      </section>
      {preview && (
        <Dialog
          label="Backup preview"
          close={() => setPreview(false)}
          variant="backup-dialog"
        >
          <div className="simple-dialog">
            <p className="eyebrow">Synthetic data only</p>
            <h2>Backup preview</h2>
            <p className="muted">
              {backup.entries.length} entries · JSON · no account data or Steam
              telemetry
            </p>
            <pre tabIndex={0} aria-label="Demo backup JSON">
              {JSON.stringify(backup, null, 2)}
            </pre>
            <div className="dialog-actions">
              <button
                className="button secondary"
                onClick={() => setPreview(false)}
              >
                Cancel
              </button>
              <button className="button primary" onClick={download}>
                <Download size={17} /> Download demo JSON
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}
