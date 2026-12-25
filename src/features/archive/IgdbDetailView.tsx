import { ReleaseWatch } from "../notifications/ReleaseWatch";
import { formatGameRelease } from "./gameRelease";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, CalendarDays, Gamepad2, Layers } from "lucide-react";
import { type GameEntry } from "../../services/collection";
import { noConsole, personalPlatforms } from "../../services/consoleArchive";
import { ConsolePlatformFields } from "./ConsolePlatformFields";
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
  watchTarget,
  details,
  initialTitle,
  openingArtwork,
  children,
}: ArtworkProps & {
  details?: GameDetails | undefined;
  children: ReactNode;
  fallbackUrl?: string | null;
  watchTarget?: string;
}) {
  return (
    <>
      <DetailArtwork
        kind="game"
        title={details?.title ?? initialTitle}
        poster={details?.cover ?? null}
        backdrop={details?.artwork ?? null}
        fallbackUrl={fallbackUrl}
        openingArtwork={openingArtwork}
      >
        <div className="profile-title">
          <h2>{initialTitle}</h2>
          {details && details.title !== initialTitle && <p>{details.title}</p>}
        </div>
        {details && (
          <dl className="game-catalog-facts">
            <div>
              <dt>
                <CalendarDays aria-hidden="true" size={16} />
                <span>IGDB catalog date</span>
              </dt>
              <dd>
                {details.release?.precision === "day" ? (
                  <time dateTime={details.release.value}>
                    {formatGameRelease(details)}
                  </time>
                ) : (
                  formatGameRelease(details)
                )}
              </dd>
            </div>
            {!!details.genres.length && (
              <div>
                <dt>
                  <Layers aria-hidden="true" size={16} />
                  <span>Genres</span>
                </dt>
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
              <div className="profile-platforms">
                <dt>
                  <Gamepad2 aria-hidden="true" size={17} />
                  <span>Catalog platforms</span>
                </dt>
                <dd>
                  <ul aria-label="Catalog platforms" role="list">
                    {details.platforms.map((name) => (
                      <li key={name}>{name}</li>
                    ))}
                  </ul>
                </dd>
              </div>
            )}
          </dl>
        )}
      </DetailArtwork>
      <div className="profile-record">
        {children}
        {watchTarget && <ReleaseWatch key={watchTarget} target={watchTarget} />}
        <section className="profile-overview">
          <h3>Overview</h3>
          <p className="tmdb-overview">
            {details
              ? (details.overview ?? "No overview available.")
              : "Saved IGDB metadata is unavailable."}
          </p>
        </section>
      </div>
    </>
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
        watchTarget={"game/" + entry.id}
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
  const [platforms, setPlatforms] = useState(noConsole);
  const canAdd = personalPlatforms(platforms).length > 0;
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
    if (busy.current || (!canAdd && !reloadNeeded)) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      if (!reloadNeeded) {
        try {
          await addGame(id, platforms);
        } catch (error) {
          if (!isDuplicateGame(error)) throw error;
          setError(gameMutationError(error));
        }
      }
      try {
        await onRefreshArchive(true);
        setReloadNeeded(false);
        setPlatforms(noConsole);
      } catch {
        setReloadNeeded(true);
        setError("Xbox / PlayStation could not be reloaded after saving.");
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
          watchTarget={"game/" + saved.entry.id}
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
                <ConsolePlatformFields
                  value={platforms}
                  onChange={setPlatforms}
                  disabled={pending || reloadNeeded}
                />
                <div className="movie-add-row">
                  <button
                    type="submit"
                    disabled={(!canAdd && !reloadNeeded) || pending}
                  >
                    {pending
                      ? "Saving…"
                      : reloadNeeded
                        ? "Reload Xbox / PlayStation"
                        : "Add to Xbox / PlayStation"}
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
