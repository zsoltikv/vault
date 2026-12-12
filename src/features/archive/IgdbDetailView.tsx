import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { gameStatuses, type GameEntry } from "../../services/collection";
import { addGame, type GameDetails } from "../../services/igdb";
import { DetailArtwork } from "./DetailArtwork";
import {
  gameMutationError,
  isDuplicateGame,
  useGameDetails,
} from "./igdbCatalog";
import { MediaArchiveActions } from "./MediaArchiveActions";
import type { ArtworkOrigin } from "./SharedArtwork";

type ArtworkProps = {
  initialTitle: string;
  openingArtwork: ArtworkOrigin | null;
};

export function GameArtwork({
  fallbackUrl = null,
  details,
  initialTitle,
  openingArtwork,
  children,
}: ArtworkProps & {
  details?: GameDetails | undefined;
  children: ReactNode;
  fallbackUrl?: string | null;
}) {
  return (
    <DetailArtwork
      kind="game"
      title={details?.title ?? initialTitle}
      poster={details?.cover ?? null}
      backdrop={details?.artwork ?? null}
      fallbackUrl={fallbackUrl}
      openingArtwork={openingArtwork}
    >
      {details && details.title !== initialTitle && (
        <h3 className="tmdb-detail-title">{details.title}</h3>
      )}
      <p className="tmdb-overview">
        {details
          ? (details.overview ?? "No overview available.")
          : "Saved IGDB metadata is unavailable."}
      </p>
      {details && (
        <dl className="game-catalog-facts">
          {details.releasedAt && (
            <div>
              <dt>Released</dt>
              <dd>
                <time dateTime={details.releasedAt}>{details.releasedAt}</time>
              </dd>
            </div>
          )}
          {!!details.genres.length && (
            <div>
              <dt>Genres</dt>
              <dd>
                <ul aria-label="Genres" role="list">
                  {details.genres.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              </dd>
            </div>
          )}
          {!!details.platforms.length && (
            <div>
              <dt>Platforms</dt>
              <dd>
                <ul aria-label="Platforms" role="list">
                  {details.platforms.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              </dd>
            </div>
          )}
        </dl>
      )}
      {children}
    </DetailArtwork>
  );
}

type SavedGame = {
  entry: GameEntry;
  details: GameDetails | undefined;
};

type RefreshArchive = (requireOwner?: boolean) => Promise<void>;

export function SavedGameDetail({
  entry,
  details,
  openingArtwork,
  onRefreshArchive,
  onRemoved,
}: SavedGame &
  Pick<ArtworkProps, "openingArtwork"> & {
    onRefreshArchive: RefreshArchive;
    onRemoved: () => void;
  }) {
  return (
    <div className="tmdb-detail igdb-detail">
      <GameArtwork
        details={details}
        initialTitle={entry.title}
        openingArtwork={openingArtwork}
      >
        <MediaArchiveActions
          entry={entry}
          onRefreshArchive={onRefreshArchive}
          onRemoved={onRemoved}
        />
      </GameArtwork>
    </div>
  );
}

export function IgdbDetailView({
  id,
  initialTitle,
  openingArtwork,
  saved,
  onBack,
  onRefreshArchive,
}: ArtworkProps & {
  id: number;
  saved: SavedGame | undefined;
  onBack: () => void;
  onRefreshArchive: RefreshArchive;
}) {
  const outcome = useGameDetails(saved ? null : id);
  const [status, setStatus] = useState<GameEntry["status"] | "">("");
  const [pending, setPending] = useState(false);
  const [reloadNeeded, setReloadNeeded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const back = useRef<HTMLButtonElement>(null);
  const membership = useRef(!!saved);
  const isSaved = !!saved;

  useLayoutEffect(() => {
    if (membership.current !== isSaved) {
      membership.current = isSaved;
      back.current?.focus();
    }
  }, [isSaved]);

  async function submit() {
    if (busy.current || !status) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      if (!reloadNeeded) {
        try {
          await addGame(id, status);
        } catch (error) {
          if (!isDuplicateGame(error)) throw error;
          setError(gameMutationError(error));
        }
      }
      try {
        await onRefreshArchive(true);
        setReloadNeeded(false);
        setStatus("");
      } catch {
        setReloadNeeded(true);
        setError("My Collection could not be reloaded after saving.");
      }
    } catch (error) {
      setError(gameMutationError(error));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <div className="tmdb-detail igdb-detail">
      <button ref={back} type="button" className="tmdb-back" onClick={onBack}>
        <ArrowLeft size={16} aria-hidden="true" /> Back to results
      </button>

      {saved ? (
        <GameArtwork
          details={saved.details}
          initialTitle={initialTitle}
          openingArtwork={openingArtwork}
        >
          <MediaArchiveActions
            entry={saved.entry}
            onRefreshArchive={onRefreshArchive}
            onRemoved={() => setError(null)}
          />
        </GameArtwork>
      ) : (
        <>
          {!outcome && (
            <div className="tmdb-detail-loading">
              <div
                className="tmdb-detail-skeleton-poster skeleton"
                aria-hidden="true"
              />
              <p className="quiet" role="status">
                Loading IGDB details for {initialTitle}…
              </p>
            </div>
          )}
          {outcome?.kind === "unavailable" && (
            <p className="quiet" role="status">
              {outcome.message}
            </p>
          )}
          {outcome?.kind === "error" && (
            <p className="tmdb-state error" role="alert">
              {outcome.message}
            </p>
          )}
          {outcome?.kind === "ready" && (
            <GameArtwork
              details={outcome.details}
              initialTitle={initialTitle}
              openingArtwork={openingArtwork}
            >
              <form
                className="movie-actions"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit();
                }}
              >
                <div className="movie-add-row game-add-controls">
                  <label>
                    Initial status
                    <select
                      required
                      disabled={pending || reloadNeeded}
                      value={status}
                      onChange={(event) =>
                        setStatus(event.target.value as typeof status)
                      }
                    >
                      <option value="" disabled>
                        Choose a status
                      </option>
                      {gameStatuses.map((status) => (
                        <option key={status}>{status}</option>
                      ))}
                    </select>
                  </label>
                  <button type="submit" disabled={!status || pending}>
                    {pending
                      ? "Saving…"
                      : reloadNeeded
                        ? "Reload My Collection"
                        : "Add to My Collection"}
                  </button>
                </div>
              </form>
            </GameArtwork>
          )}
        </>
      )}
      {error && (
        <p className="tmdb-state error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
