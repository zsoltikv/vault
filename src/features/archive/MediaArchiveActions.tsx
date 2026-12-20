import { useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Check, Trash2 } from "lucide-react";
import type { Entry } from "../../services/database";
import { removeMedia, updateStatus, type Kind } from "../../services/tmdb";
import { removeGame, setConsoleMembership } from "../../services/igdb";
import {
  consoleMembership,
  gameStatuses,
  type ConsoleMembership,
} from "../../services/consoleArchive";
import { ConsolePlatformFields } from "./ConsolePlatformFields";
import { gameMutationError } from "./igdbCatalog";
import { mutationErrorMessage } from "./tmdbCatalog";

const statusesByKind = {
  movie: ["Watchlist", "Watched"],
  tv: ["Watchlist", "Watching", "Completed"],
} as const;

type MediaEntry = Extract<Entry, { kind: Kind | "game" }>;

export function MediaArchiveActions({
  entry,
  onRefreshArchive,
  onRemoved,
  secondaryAction,
}: {
  entry: MediaEntry;
  onRefreshArchive: (requireOwner?: boolean) => Promise<void>;
  onRemoved?: (() => void) | undefined;
  secondaryAction?: ReactNode;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [reloadNeeded, setReloadNeeded] = useState<string | null>(null);
  const busy = useRef(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const remove = useRef<HTMLButtonElement>(null);
  const [feedback, setFeedback] = useState<{
    kind: "status" | "error";
    text: string;
  } | null>(null);

  const game = entry.kind === "game";
  const saved = consoleMembership(entry);
  const revision = JSON.stringify(saved);
  const [edit, setEdit] = useState<{
    revision: string;
    value: ConsoleMembership;
  }>();
  const draft = edit?.revision === revision ? edit.value : saved;
  const platformless = !saved.xbox_status && !saved.playstation_status;
  const label = entry.kind === "movie" ? "Movie status" : "TV show status";

  async function run(action: string, write: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setPending(action);
    setFeedback(null);
    try {
      await write();
      try {
        await onRefreshArchive(game);
      } catch (error) {
        if (!game) throw error;
        setReloadNeeded(action);
        setFeedback({
          kind: "error",
          text: "Xbox / PlayStation could not be reloaded after saving.",
        });
        return;
      }
      setReloadNeeded(null);
      if (action === "remove") {
        setConfirming(false);
        onRemoved?.();
      } else {
        setEdit(undefined);
        setFeedback({
          kind: "status",
          text:
            action === "platforms"
              ? "Console platforms saved."
              : `Status updated to ${action}.`,
        });
      }
    } catch (error) {
      setFeedback({
        kind: "error",
        text: game ? gameMutationError(error) : mutationErrorMessage(error),
      });
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  function handleStatus(status: MediaEntry["status"]) {
    if (
      entry.kind === "game" ||
      entry.status === status ||
      reloadNeeded !== null
    )
      return;
    void run(status, () =>
      updateStatus(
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
      ),
    );
  }

  return (
    <div className="movie-actions">
      {game ? (
        <form
          className="console-actions"
          onSubmit={(event) => {
            event.preventDefault();
            if (
              JSON.stringify(draft) !== revision &&
              reloadNeeded === null &&
              !confirming
            )
              void run("platforms", () => setConsoleMembership(entry, draft));
          }}
        >
          {platformless && (
            <p className="quiet">
              Platform not assigned
              {gameStatuses.some((status) => status === entry.status)
                ? ` · Saved status: ${entry.status}`
                : ""}
            </p>
          )}
          <ConsolePlatformFields
            value={draft}
            onChange={(value) => setEdit({ revision, value })}
            disabled={pending !== null || reloadNeeded !== null || confirming}
          />
          <div className="movie-add-row">
            <button
              type="submit"
              disabled={
                JSON.stringify(draft) === revision ||
                pending !== null ||
                reloadNeeded !== null ||
                confirming
              }
            >
              {pending === "platforms" ? "Saving…" : "Save platforms"}
            </button>
          </div>
        </form>
      ) : (
        <div className="movie-status-row" role="group" aria-label={label}>
          {statusesByKind[entry.kind].map((status) => (
            <button
              key={status}
              type="button"
              aria-pressed={entry.status === status}
              disabled={
                pending !== null ||
                reloadNeeded !== null ||
                entry.status === status
              }
              onClick={() => handleStatus(status)}
            >
              {entry.status === status && (
                <Check size={16} aria-hidden="true" />
              )}
              {pending === status ? "Saving…" : status}
            </button>
          ))}
        </div>
      )}
      {secondaryAction && (
        <div className="movie-utility-row">{secondaryAction}</div>
      )}
      <div className="movie-removal-row">
        {!confirming && (
          <button
            type="button"
            className="movie-remove-trigger"
            ref={remove}
            disabled={pending !== null || reloadNeeded !== null}
            onClick={() => {
              flushSync(() => setConfirming(true));
              cancel.current?.focus();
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
          <p>
            Remove &ldquo;{entry.title}&rdquo; from{" "}
            {game ? "Xbox / PlayStation" : "your archive"}?
          </p>
          <div className="movie-confirm-actions">
            <button
              type="button"
              ref={cancel}
              disabled={pending !== null || reloadNeeded !== null}
              onClick={() => {
                flushSync(() => setConfirming(false));
                remove.current?.focus();
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="movie-confirm-delete"
              disabled={pending !== null || reloadNeeded !== null}
              onClick={() =>
                void run("remove", () =>
                  game
                    ? removeGame(entry.id)
                    : removeMedia(entry.id, entry.kind),
                )
              }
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
      {reloadNeeded && (
        <button
          type="button"
          disabled={pending !== null}
          onClick={() => void run(reloadNeeded, async () => {})}
        >
          Reload Xbox / PlayStation
        </button>
      )}
    </div>
  );
}
