import { useEffect, useState } from "react";
import { ArrowLeft, Plus, Check } from "lucide-react";
import type { ExternalIdentifierRow } from "../../services/collection";
import type { Entry } from "../../services/database";
import {
  addMedia,
  CatalogError,
  imageUrl,
  mediaDetails,
  type Details,
  type Kind,
} from "../../services/tmdb";
import { MovieArchiveActions } from "./MovieArchiveActions";
import { PosterFrame } from "./PosterFrame";
import { TmdbAttribution } from "./TmdbAttribution";
import {
  catalogErrorMessage,
  findArchiveMatch,
  mutationErrorMessage,
} from "./tmdbCatalog";

export function TmdbDetailView({
  kind,
  id,
  initialTitle,
  entries,
  externalMappings,
  onRefreshArchive,
  onRemoved,
  onBack,
}: {
  kind: Kind;
  id: number;
  initialTitle: string;
  entries: Entry[];
  externalMappings: ExternalIdentifierRow[];
  onRefreshArchive: () => Promise<void>;
  onRemoved?: () => void;
  onBack?: () => void;
}) {
  const [details, setDetails] = useState<Details | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [backdropFailed, setBackdropFailed] = useState(false);

  const [adding, setAdding] = useState<"Watchlist" | "Watched" | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    kind: "status" | "error";
    text: string;
  } | null>(null);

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

  async function handleAddMovie(status: "Watchlist" | "Watched") {
    if (!details || details.kind !== "movie" || adding) return;
    setAdding(status);
    setActionFeedback(null);
    try {
      await addMedia(details, { kind: "movie", status });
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
            <div className="tmdb-backdrop" aria-hidden="true">
              <img
                src={backdropUrl}
                alt=""
                onError={() => setBackdropFailed(true)}
              />
            </div>
          )}

          <div className="tmdb-detail-layout">
            <div className="tmdb-detail-poster">
              <PosterFrame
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

              <h3 className="tmdb-detail-title">{details.title}</h3>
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

              {details.kind === "movie" && (
                <div className="tmdb-movie-controls">
                  {!archiveMatch ? (
                    <>
                      <div className="movie-add-row">
                        <button
                          type="button"
                          disabled={adding !== null}
                          onClick={() => void handleAddMovie("Watchlist")}
                        >
                          <Plus size={14} />{" "}
                          {adding === "Watchlist"
                            ? "Adding…"
                            : "Add to Watchlist"}
                        </button>
                        <button
                          type="button"
                          disabled={adding !== null}
                          onClick={() => void handleAddMovie("Watched")}
                        >
                          <Check size={14} />{" "}
                          {adding === "Watched" ? "Saving…" : "Mark as Watched"}
                        </button>
                      </div>
                      {actionFeedback && (
                        <p
                          className={
                            actionFeedback.kind === "error"
                              ? "tmdb-state error"
                              : "tmdb-state success"
                          }
                          role={
                            actionFeedback.kind === "error" ? "alert" : "status"
                          }
                        >
                          {actionFeedback.text}
                        </p>
                      )}
                    </>
                  ) : archiveMatch.kind === "movie" ? (
                    <MovieArchiveActions
                      entry={archiveMatch}
                      onRefreshArchive={onRefreshArchive}
                      onRemoved={onRemoved}
                    />
                  ) : null}
                </div>
              )}
            </div>
          </div>

          {details.kind === "tv" && (
            <section className="tmdb-seasons">
              <h4>Seasons</h4>
              {details.seasons.length > 0 ? (
                <ul className="tmdb-season-list">
                  {details.seasons.map((season) => (
                    <li key={season.number} className="tmdb-season-item">
                      <div className="tmdb-season-poster">
                        <PosterFrame
                          path={season.poster}
                          title={season.name || `Season ${season.number}`}
                          kind="tv"
                          size="w185"
                        />
                      </div>
                      <div>
                        <strong>Season {season.number}</strong>
                        {season.name &&
                          season.name !== `Season ${season.number}` && (
                            <span>{season.name}</span>
                          )}
                        {season.episodeCount !== null && (
                          <small>
                            {season.episodeCount}{" "}
                            {season.episodeCount === 1 ? "episode" : "episodes"}
                          </small>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="quiet">No season metadata available.</p>
              )}
            </section>
          )}
        </>
      )}

      <TmdbAttribution />
    </div>
  );
}
