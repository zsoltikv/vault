import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Plus, RefreshCw } from "lucide-react";
import type {
  ExternalIdentifierRow,
  Season as ProgressSeason,
} from "../../services/collection";
import type { Entry } from "../../services/database";
import {
  addMedia,
  CatalogError,
  imageUrl,
  mediaDetails,
  refreshMedia,
  setSeasonWatched,
  type Details,
  type Kind,
  type Season as CatalogSeason,
} from "../../services/tmdb";
import { MediaArchiveActions } from "./MediaArchiveActions";
import { PosterFrame } from "./PosterFrame";
import { SharedArtwork, type ArtworkOrigin } from "./SharedArtwork";
import { TmdbAttribution } from "./TmdbAttribution";
import {
  catalogErrorMessage,
  findArchiveMatch,
  mutationErrorMessage,
  summarizeSeasonProgress,
} from "./tmdbCatalog";

const tvStatuses = ["Watchlist", "Watching", "Completed"] as const;

export function TmdbDetailView({
  kind,
  id,
  initialTitle,
  entries,
  seasons = [],
  externalMappings,
  onRefreshArchive,
  onRemoved,
  onBack,
  openingArtwork = null,
}: {
  kind: Kind;
  id: number;
  initialTitle: string;
  entries: Entry[];
  seasons?: ProgressSeason[];
  externalMappings: ExternalIdentifierRow[];
  onRefreshArchive: () => Promise<void>;
  onRemoved?: () => void;
  onBack?: () => void;
  openingArtwork?: ArtworkOrigin | null;
}) {
  const [details, setDetails] = useState<Details | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [backdropFailed, setBackdropFailed] = useState(false);

  const [adding, setAdding] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingSeason, setPendingSeason] = useState<number | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    kind: "status" | "error";
    text: string;
  } | null>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const posterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setDetails(null);
    setBackdropFailed(false);
    setActionFeedback(null);

    mediaDetails(kind, id, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setDetails(data);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof Error && err.name === "AbortError") return;
        setError(catalogErrorMessage(err));
        setLoading(false);
      });

    return () => controller.abort();
  }, [kind, id]);

  const archiveMatch = findArchiveMatch(entries, externalMappings, kind, id);
  const backdropUrl =
    details && !backdropFailed ? imageUrl(details.backdrop, "w780") : null;

  async function handleAdd(
    status: "Watchlist" | "Watched" | "Watching" | "Completed",
  ) {
    if (!details || adding) return;
    setAdding(status);
    setActionFeedback(null);
    try {
      if (details.kind === "movie") {
        await addMedia(details, {
          kind: "movie",
          status: status as "Watchlist" | "Watched",
        });
      } else {
        await addMedia(details, {
          kind: "tv",
          status: status as "Watchlist" | "Watching" | "Completed",
        });
      }
      await onRefreshArchive();
      setActionFeedback({ kind: "status", text: `Added to ${status}.` });
    } catch (err: unknown) {
      if (err instanceof CatalogError && err.code === "duplicate") {
        await onRefreshArchive();
      }
      setActionFeedback({ kind: "error", text: mutationErrorMessage(err) });
    } finally {
      setAdding(null);
    }
  }

  async function handleRefreshMetadata() {
    if (!details || !archiveMatch || refreshing) return;
    setRefreshing(true);
    setActionFeedback(null);
    try {
      await refreshMedia(details);
      await onRefreshArchive();
      setActionFeedback({
        kind: "status",
        text: "Metadata refreshed without changing status or season progress.",
      });
    } catch (err: unknown) {
      setActionFeedback({ kind: "error", text: mutationErrorMessage(err) });
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSeasonToggle(seasonNumber: number, watched: boolean) {
    if (!archiveMatch || pendingSeason !== null) return;
    setPendingSeason(seasonNumber);
    setActionFeedback(null);
    try {
      await setSeasonWatched(archiveMatch.id, seasonNumber, watched);
      await onRefreshArchive();
    } catch (err: unknown) {
      setActionFeedback({ kind: "error", text: mutationErrorMessage(err) });
    } finally {
      setPendingSeason(null);
    }
  }

  const entryProgress = archiveMatch
    ? seasons.filter((s) => s.entry_id === archiveMatch.id)
    : [];
  const seasonSummary =
    details && details.kind === "tv"
      ? summarizeSeasonProgress(details.seasons, entryProgress)
      : null;

  function renderSeasonItem(season: CatalogSeason, watched: boolean) {
    const isSavedShow = archiveMatch && archiveMatch.kind === "tv";
    const isSpecial = season.number === 0;
    const heading = isSpecial ? "Specials" : `Season ${season.number}`;
    return (
      <li key={season.number} className="tmdb-season-item">
        <div className="tmdb-season-poster">
          <PosterFrame
            path={season.poster}
            title={season.name || heading}
            kind="tv"
            size="w185"
          />
        </div>
        <div className="tmdb-season-info">
          <strong>{heading}</strong>
          {season.name && season.name !== heading && <span>{season.name}</span>}
          {season.episodeCount !== null && (
            <small>
              {season.episodeCount}{" "}
              {season.episodeCount === 1 ? "episode" : "episodes"}
            </small>
          )}
        </div>
        {isSavedShow && (
          <button
            type="button"
            className="season-toggle"
            aria-pressed={watched}
            disabled={pendingSeason !== null}
            onClick={() => void handleSeasonToggle(season.number, !watched)}
          >
            {pendingSeason === season.number
              ? "Saving…"
              : watched
                ? "Watched"
                : "Mark watched"}
          </button>
        )}
      </li>
    );
  }

  return (
    <div className="tmdb-detail">
      {onBack && (
        <button type="button" className="tmdb-back" onClick={onBack}>
          <ArrowLeft size={16} /> Back to results
        </button>
      )}

      {loading && (
        <div className="tmdb-detail-loading" aria-busy="true">
          <div className="tmdb-detail-skeleton-poster skeleton" />
          <div className="tmdb-detail-skeleton-body">
            <p className="quiet">Loading TMDB details for {initialTitle}…</p>
          </div>
        </div>
      )}

      {!loading && error && (
        <div className="tmdb-state error" role="alert">
          <p>{error}</p>
        </div>
      )}

      {!loading && !error && details && (
        <>
          {backdropUrl && (
            <div ref={backdropRef} className="tmdb-backdrop" aria-hidden="true">
              <img
                src={backdropUrl}
                alt=""
                onError={() => setBackdropFailed(true)}
              />
            </div>
          )}

          <div className="tmdb-detail-layout">
            <div ref={posterRef} className="tmdb-detail-poster">
              <PosterFrame
                key={details.poster ?? ""}
                path={details.poster}
                title={details.title}
                kind={details.kind}
                size="w500"
              />
            </div>

            <div className="tmdb-detail-meta">
              <div className="tmdb-detail-badges">
                <span className="archive-label">
                  {details.kind === "movie" ? "Movie" : "TV Show"}
                </span>
                {archiveMatch && (
                  <span className="archive-badge">
                    In archive · {archiveMatch.status}
                  </span>
                )}
              </div>

              {(onBack || details.title !== initialTitle) && (
                <h3 className="tmdb-detail-title">{details.title}</h3>
              )}
              {details.originalTitle &&
                details.originalTitle !== details.title && (
                  <p className="tmdb-original-title">{details.originalTitle}</p>
                )}

              <div className="tmdb-facts">
                {details.date ? (
                  <span>{details.date}</span>
                ) : details.year ? (
                  <span>{details.year}</span>
                ) : null}
                {details.runtime !== null && <span>{details.runtime} min</span>}
              </div>

              {details.genres.length > 0 && (
                <ul className="tmdb-genres" aria-label="Genres">
                  {details.genres.map((g) => (
                    <li key={g.id}>{g.name}</li>
                  ))}
                </ul>
              )}

              <p className="tmdb-overview">
                {details.overview || "No overview available."}
              </p>

              <div className="tmdb-movie-controls">
                {!archiveMatch ? (
                  <div className="movie-add-row">
                    {details.kind === "movie" ? (
                      <>
                        <button
                          type="button"
                          disabled={adding !== null}
                          onClick={() => void handleAdd("Watchlist")}
                        >
                          <Plus size={14} />{" "}
                          {adding === "Watchlist"
                            ? "Adding…"
                            : "Add to Watchlist"}
                        </button>
                        <button
                          type="button"
                          disabled={adding !== null}
                          onClick={() => void handleAdd("Watched")}
                        >
                          <Check size={14} />{" "}
                          {adding === "Watched" ? "Saving…" : "Mark as Watched"}
                        </button>
                      </>
                    ) : (
                      tvStatuses.map((status) => (
                        <button
                          key={status}
                          type="button"
                          disabled={adding !== null}
                          onClick={() => void handleAdd(status)}
                        >
                          <Plus size={14} />{" "}
                          {adding === status ? "Saving…" : `Add to ${status}`}
                        </button>
                      ))
                    )}
                  </div>
                ) : archiveMatch.kind !== "game" ? (
                  <MediaArchiveActions
                    entry={archiveMatch}
                    onRefreshArchive={onRefreshArchive}
                    onRemoved={onRemoved}
                    secondaryAction={
                      <button
                        type="button"
                        className="tmdb-refresh-btn"
                        disabled={refreshing}
                        onClick={() => void handleRefreshMetadata()}
                      >
                        <RefreshCw size={13} />{" "}
                        {refreshing ? "Refreshing…" : "Refresh metadata"}
                      </button>
                    }
                  />
                ) : null}

                {actionFeedback && (
                  <p
                    className={
                      actionFeedback.kind === "error"
                        ? "tmdb-state error"
                        : "tmdb-state success"
                    }
                    role={actionFeedback.kind === "error" ? "alert" : "status"}
                  >
                    {actionFeedback.text}
                  </p>
                )}
              </div>
            </div>
          </div>

          {openingArtwork && (
            <SharedArtwork
              origin={openingArtwork}
              targetRef={
                openingArtwork.role === "poster" || !backdropUrl
                  ? posterRef
                  : backdropRef
              }
              targetUrl={
                openingArtwork.role === "poster"
                  ? imageUrl(details.poster, "w500")
                  : backdropUrl
              }
            />
          )}

          {details.kind === "tv" && seasonSummary && (
            <section className="tmdb-seasons">
              <div className="tmdb-seasons-head">
                <h4>Seasons</h4>
                {archiveMatch && (
                  <span className="tmdb-season-progress-summary">
                    {seasonSummary.regularWatched} of{" "}
                    {seasonSummary.regularTotal}{" "}
                    {seasonSummary.regularTotal === 1 ? "season" : "seasons"}{" "}
                    watched
                    {seasonSummary.specialsTotal > 0
                      ? ` · ${seasonSummary.specialsWatched} of ${seasonSummary.specialsTotal} specials`
                      : ""}
                  </span>
                )}
              </div>

              {seasonSummary.regular.length > 0 ? (
                <ul className="tmdb-season-list">
                  {seasonSummary.regular.map((season) =>
                    renderSeasonItem(
                      season,
                      seasonSummary.watchedSet.has(season.number),
                    ),
                  )}
                </ul>
              ) : (
                <p className="quiet">No numbered season metadata available.</p>
              )}

              {seasonSummary.specials.length > 0 && (
                <div className="tmdb-specials">
                  <h5>Specials</h5>
                  <ul className="tmdb-season-list">
                    {seasonSummary.specials.map((season) =>
                      renderSeasonItem(
                        season,
                        seasonSummary.watchedSet.has(season.number),
                      ),
                    )}
                  </ul>
                </div>
              )}
            </section>
          )}
        </>
      )}

      <TmdbAttribution />
    </div>
  );
}
