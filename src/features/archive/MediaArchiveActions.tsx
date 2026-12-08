import { useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import type { Entry } from "../../services/database";
import { removeMedia, updateStatus, type Kind } from "../../services/tmdb";
import { mutationErrorMessage } from "./tmdbCatalog";

const statusesByKind = {
  movie: ["Watchlist", "Watched"],
  tv: ["Watchlist", "Watching", "Completed"],
} as const;

type MediaEntry = Extract<Entry, { kind: Kind }>;

export function MediaArchiveActions({
  entry,
  onRefreshArchive,
  onRemoved,
  secondaryAction,
}: {
  entry: MediaEntry;
  onRefreshArchive: () => Promise<void>;
  onRemoved?: (() => void) | undefined;
  secondaryAction?: ReactNode;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "status" | "error";
    text: string;
  } | null>(null);

  const statuses = statusesByKind[entry.kind];
  const label = entry.kind === "movie" ? "Movie status" : "TV show status";

  async function handleStatus(status: MediaEntry["status"]) {
    if (pending || entry.status === status) return;
    setPending(status);
    setFeedback(null);
    try {
      await updateStatus(
        entry.id,
        entry.kind === "movie"
          ? {
              kind: "movie",
              status: status as "Watchlist" | "Watched",
            }
          : {
              kind: "tv",
              status: status as "Watchlist" | "Watching" | "Completed",
            },
      );
      await onRefreshArchive();
      setFeedback({ kind: "status", text: `Status updated to ${status}.` });
    } catch (err: unknown) {
      setFeedback({ kind: "error", text: mutationErrorMessage(err) });
    } finally {
      setPending(null);
    }
  }

  async function handleRemove() {
    if (pending) return;
    setPending("remove");
    setFeedback(null);
    try {
      await removeMedia(entry.id, entry.kind);
      await onRefreshArchive();
      setConfirming(false);
      onRemoved?.();
    } catch (err: unknown) {
      setFeedback({ kind: "error", text: mutationErrorMessage(err) });
      setPending(null);
    }
  }

  return (
    <div className="movie-actions">
      <div className="movie-status-row" role="group" aria-label={label}>
        {statuses.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={entry.status === status}
            disabled={pending !== null || entry.status === status}
            onClick={() => void handleStatus(status)}
          >
            {pending === status ? "Saving…" : status}
          </button>
        ))}
      </div>
      <div
        className="movie-utility-row"
        role="group"
        aria-label="Archive maintenance"
      >
        {secondaryAction}
        {!confirming && (
          <button
            type="button"
            className="movie-remove-trigger"
            disabled={pending !== null}
            onClick={() => {
              setConfirming(true);
              setFeedback(null);
            }}
          >
            <Trash2 size={14} /> Remove
          </button>
        )}
      </div>

      {confirming && (
        <div
          className="movie-confirm"
          role="region"
          aria-label="Confirm removal"
        >
          <p>Remove &ldquo;{entry.title}&rdquo; from your archive?</p>
          <div className="movie-confirm-actions">
            <button
              type="button"
              disabled={pending !== null}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="movie-confirm-delete"
              disabled={pending !== null}
              onClick={() => void handleRemove()}
            >
              {pending === "remove" ? "Removing…" : "Confirm removal"}
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <p
          className={
            feedback.kind === "error"
              ? "tmdb-state error"
              : "tmdb-state success"
          }
          role={feedback.kind === "error" ? "alert" : "status"}
        >
          {feedback.text}
        </p>
      )}
    </div>
  );
}
