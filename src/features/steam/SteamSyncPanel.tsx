import { useEffect, useRef, useState } from "react";
import {
  steamSyncRunner,
  SteamSyncError,
  type SteamBatch,
  type SteamSyncOperation,
} from "../../services/steamSync";
import { SteamTimestamp } from "./SteamTelemetry";
import type { SteamShelfData } from "./steamShelf";

const operations = {
  sync: "Library and activity",
  "sync-achievements": "Achievements",
  "sync-stats": "Personal statistics",
} as const;

const errors = {
  busy: "Another Steam batch is active. Try again after it completes.",
  stale: "The Steam checkpoint changed. Retry to read the current checkpoint.",
  snapshot_changed:
    "The Steam library changed during import. Saved games were kept; retry to start a new import.",
  limited: "Steam rate limit reached. Retry after the waiting period.",
  unavailable:
    "Steam synchronization is unavailable or the data is private. Saved data was kept.",
  owner: "Owner access is required. Sign in again before retrying.",
  failed:
    "The last batch could not be confirmed. Retry from the saved checkpoint.",
};

type Tab = { stopped: boolean };
type Run = {
  operation: SteamSyncOperation;
  batch: SteamBatch | null;
  message: string;
  error: boolean;
  paused?: boolean;
};

function sourceSummary(
  rows: { availability: Record<string, string>; attempted_at: string }[] | null,
) {
  if (rows === null) return "Availability could not be loaded.";
  if (!rows.length) return "No observations recorded.";
  const complete = rows.filter((row) =>
    Object.values(row.availability).every(
      (value) =>
        value === "complete" || value === "empty" || value === "successful",
    ),
  ).length;
  return (
    complete +
    " of " +
    rows.length +
    " observed games have complete or confirmed empty data; the rest have partial or unavailable sources."
  );
}

export function SteamSyncPanel({
  data,
  onRefresh,
}: {
  data: SteamShelfData;
  onRefresh: () => void;
}) {
  const active = useRef<Tab | null>(null);
  const mounted = useRef(false);
  const [run, setRun] = useState<Run | null>(null);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [retryAt, setRetryAt] = useState(() => steamSyncRunner.retryAt);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (active.current) active.current.stopped = true;
    };
  }, []);
  useEffect(() => {
    if (retryAt <= Date.now()) return;
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= retryAt) window.clearInterval(interval);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [retryAt]);

  async function start(operation: SteamSyncOperation) {
    if (active.current) return;
    const tab = { stopped: false };
    active.current = tab;
    setRunning(true);
    setStopping(false);
    let batch: SteamBatch | null = null;
    setRun({
      operation,
      batch,
      message: "Starting Steam batch…",
      error: false,
    });
    try {
      const outcome = await steamSyncRunner.run(
        operation,
        () => tab.stopped,
        (accepted) => {
          batch = accepted;
          if (mounted.current)
            setRun({
              operation,
              batch,
              message: "Batch recorded.",
              error: false,
            });
        },
      );
      if (mounted.current) {
        const paused = outcome.state === "paused";
        const message = paused
          ? "Paused. Resume from the saved checkpoint."
          : operation === "sync"
            ? "Library and activity synchronization finished."
            : outcome.batch?.processed === 0
              ? "No games remained in this sweep."
              : "Sweep finished. Individual sources may still be incomplete or unavailable.";
        setRun({ operation, batch, message, error: false, paused });
      }
    } catch (error) {
      const cause =
        error instanceof SteamSyncError ? error : new SteamSyncError("failed");
      if (mounted.current) {
        setNow(Date.now());
        setRetryAt(steamSyncRunner.retryAt);
        setRun({
          operation,
          batch,
          message: errors[cause.reason],
          error: true,
        });
      }
    } finally {
      active.current = null;
      if (mounted.current) {
        setRunning(false);
        onRefresh();
      }
    }
  }

  const activeIds = new Set(data.library.map((row) => row.app_id));
  const remaining = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const checkpoint = data.syncRun?.checkpoint;
  const resumes = {
    sync: data.syncRun?.state === "running",
    "sync-achievements": !!data.profile?.achievement_checkpoint,
    "sync-stats": !!data.profile?.stats_checkpoint,
  };
  return (
    <section
      className="steam-sync steam-detail-section"
      aria-label="Steam synchronization"
    >
      <h2>Steam synchronization</h2>
      <dl className="steam-facts">
        <div>
          <dt>Last successful library sync</dt>
          <dd>
            {data.lastLibrarySuccess === undefined ? (
              "Could not load sync history."
            ) : (
              <SteamTimestamp
                value={data.lastLibrarySuccess?.finished_at ?? null}
              />
            )}
          </dd>
        </div>
        <div>
          <dt>Last observed activity</dt>
          <dd>
            <SteamTimestamp value={data.recent?.observed_at ?? null} />
          </dd>
        </div>
        <div>
          <dt>Last completed achievement sweep</dt>
          <dd>
            <SteamTimestamp
              value={data.profile?.achievement_sweep_completed_at ?? null}
            />
          </dd>
        </div>
        <div>
          <dt>Last completed statistics sweep</dt>
          <dd>
            <SteamTimestamp
              value={data.profile?.stats_sweep_completed_at ?? null}
            />
          </dd>
        </div>
        <div>
          <dt>Achievements</dt>
          <dd>
            {sourceSummary(
              data.achievements?.filter((row) => activeIds.has(row.app_id)) ??
                null,
            )}
          </dd>
        </div>
        <div>
          <dt>Personal statistics</dt>
          <dd>
            {sourceSummary(
              data.statObservations?.filter((row) =>
                activeIds.has(row.app_id),
              ) ?? null,
            )}
          </dd>
        </div>
      </dl>
      {resumes.sync && (
        <p>
          Saved library checkpoint: {checkpoint?.processed ?? 0}
          {checkpoint?.total === undefined ? "" : " / " + checkpoint.total}{" "}
          games processed.
        </p>
      )}
      {data.profile?.achievement_checkpoint && (
        <p>
          Saved achievement checkpoint:{" "}
          {data.profile.achievement_checkpoint.processed} games processed.
        </p>
      )}
      {data.profile?.stats_checkpoint && (
        <p>
          Saved statistics checkpoint: {data.profile.stats_checkpoint.processed}{" "}
          games processed.
        </p>
      )}
      <div className="steam-sync-actions">
        {(Object.keys(operations) as SteamSyncOperation[]).map((operation) => (
          <button
            type="button"
            key={operation}
            disabled={running || remaining > 0}
            onClick={() => void start(operation)}
          >
            {resumes[operation] || (run?.operation === operation && run.paused)
              ? "Resume"
              : run?.operation === operation && run.error
                ? "Retry"
                : "Sync"}{" "}
            {operations[operation].toLowerCase()}
          </button>
        ))}
        <button
          type="button"
          disabled={!running || stopping}
          onClick={() => {
            if (active.current) {
              active.current.stopped = true;
              setStopping(true);
            }
          }}
        >
          Stop after this batch
        </button>
      </div>
      {remaining > 0 && <p>Retry available in {remaining} seconds.</p>}
      {run && (
        <p role={run.error ? "alert" : "status"}>
          {operations[run.operation]}:{" "}
          {stopping && running
            ? "Stopping after the current batch."
            : run.message}
          {run.batch &&
            " " +
              run.batch.processed +
              (run.batch.total === undefined ? "" : " / " + run.batch.total) +
              " games processed."}
          {run.batch?.availability &&
            " AppID " +
              run.batch.appId +
              ": " +
              Object.entries(run.batch.availability)
                .map(([source, value]) => source + " " + value)
                .join(", ") +
              "."}
        </p>
      )}
    </section>
  );
}
