import { useEffect, useRef, useState } from "react";
import {
  applyRestore,
  exportBackup,
  previewRestore,
} from "../../services/backup";
import {
  readBackup,
  type BackupBucket,
  type BackupDocument,
  type RestorePreview,
} from "../../services/backupContract";

const labels: Record<BackupBucket, string> = {
  entries: "Collection entries",
  identifiers: "External identifiers",
  seasons: "TV season progress",
  tmdb: "TMDB details",
  tmdb_seasons: "TMDB seasons",
  igdb: "IGDB details",
  ownership: "Legacy Steam links",
  steam_statuses: "Steam statuses",
  console_platforms: "Console platform records",
};

function Summary({ preview }: { preview: RestorePreview }) {
  return (
    <ul className="backup-summary">
      {(Object.keys(labels) as BackupBucket[]).map((bucket) => {
        const counts = preview.counts[bucket];
        if (!counts) return null;
        const { add, match, keep, update } = counts;
        if (!add && !match && !keep && !update) return null;
        return (
          <li key={bucket}>
            <strong>{labels[bucket]}:</strong> {add} to add, {match} unchanged,{" "}
            {keep} conflicting (keep existing), {update} to update
          </li>
        );
      })}
    </ul>
  );
}

export function BackupSettings({
  refreshArchive,
}: {
  refreshArchive: (requireOwner: boolean) => Promise<void>;
}) {
  const [backup, setBackup] = useState<BackupDocument>();
  const [preview, setPreview] = useState<RestorePreview>();
  const [download, setDownload] = useState<{ url: string; name: string }>();
  const [busy, setBusy] = useState("");
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const mounted = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(
    () => () => {
      if (download) URL.revokeObjectURL(download.url);
    },
    [download],
  );

  async function run(label: string, operation: () => Promise<void>) {
    setBusy(label);
    setFeedback("");
    setError("");
    try {
      await operation();
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "The backup request failed.",
      );
    } finally {
      setBusy("");
    }
  }

  function cancel() {
    setBackup(undefined);
    setPreview(undefined);
    setError("");
    if (input.current) input.current.value = "";
    input.current?.focus();
  }

  const cancelButton = (
    <button type="button" disabled={!!busy} onClick={cancel}>
      Cancel
    </button>
  );

  return (
    <section
      className="settings-section backup-settings"
      aria-labelledby="backup-heading"
    >
      <h2 id="backup-heading">Backup &amp; Restore</h2>
      <p>
        Backup files contain private collection data and are not encrypted. Keep
        them somewhere only you can access.
      </p>
      <button
        type="button"
        disabled={!!busy}
        onClick={() =>
          void run("Preparing backup…", async () => {
            setDownload(undefined);
            const data = await exportBackup();
            if (!mounted.current) return;
            const url = URL.createObjectURL(
              new Blob([JSON.stringify(data)], {
                type: "application/json;charset=utf-8",
              }),
            );
            const stamp = new Date(data.exported_at as string)
              .toISOString()
              .replaceAll(":", "-")
              .replace(/\.\d+Z$/, "Z");
            setDownload({ url, name: `vault-backup-${stamp}.json` });
            setFeedback("Backup ready to download.");
          })
        }
      >
        Export backup
      </button>
      {download && (
        <p>
          <a download={download.name} href={download.url}>
            Download JSON
          </a>
        </p>
      )}
      <label htmlFor="vault-backup-file">Choose a VAULT JSON backup</label>
      <input
        id="vault-backup-file"
        ref={input}
        type="file"
        accept=".json,application/json"
        disabled={!!busy}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (!file) return;
          setBackup(undefined);
          setPreview(undefined);
          void run("Validating backup…", async () => {
            const document = await readBackup(file);
            setBackup(document);
            setPreview(await previewRestore(document));
          });
        }}
      />
      {preview && (
        <div className="restore-review">
          <h3>Restore preview</h3>
          <p>
            Keep existing values where they differ. Add missing records and
            restore Steam statuses only for unassigned, active games. Nothing is
            deleted.
          </p>
          <Summary preview={preview} />
          {preview.blocked > 0 && (
            <p role="alert">
              {preview.blocked} identity conflicts block restore. No records
              have changed.
            </p>
          )}
          {preview.missingSteamAppIds.length > 0 && (
            <p role="alert">
              Synchronize these missing or inactive Steam AppIDs before
              restoring: {preview.missingSteamAppIds.join(", ")}.
            </p>
          )}
          <button
            type="button"
            disabled={
              !!busy ||
              preview.blocked > 0 ||
              preview.missingSteamAppIds.length > 0
            }
            onClick={() => {
              if (!backup) return;
              void run("Restoring backup…", async () => {
                setPreview(undefined);
                const result = await applyRestore(backup, preview.revision);
                setBackup(undefined);
                if (input.current) input.current.value = "";
                const counts = Object.values(result.counts);
                const added = counts.reduce(
                  (total, count) => total + count.add,
                  0,
                );
                const kept = counts.reduce(
                  (total, count) => total + count.keep,
                  0,
                );
                const updated = result.counts.steam_statuses.update;
                setFeedback(
                  `Restore complete. Added records: ${added}. Restored Steam statuses: ${updated}. Existing conflicts kept: ${kept}.`,
                );
                try {
                  await refreshArchive(true);
                } catch {
                  setError(
                    "The restore succeeded, but the archive could not be refreshed. Reload the page to see the saved changes.",
                  );
                }
              });
            }}
          >
            Confirm restore
          </button>
          {cancelButton}
        </div>
      )}
      {backup && !preview && (
        <button
          type="button"
          disabled={!!busy}
          onClick={() =>
            void run("Checking archive…", async () => {
              setPreview(await previewRestore(backup));
            })
          }
        >
          Preview again
        </button>
      )}
      {!preview && (backup || error) && cancelButton}
      <p role="status">{busy || feedback}</p>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
