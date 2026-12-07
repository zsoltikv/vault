import { useEffect, useRef, useState } from "react";
import { Film, Gamepad2, TvMinimal, X } from "lucide-react";
import type {
  ExternalIdentifierRow,
  Season as ProgressSeason,
} from "../../services/collection";
import type { Entry } from "../../services/database";
import {
  addMedia,
  CatalogError,
  mediaDetails,
  searchMovies,
  searchShows,
  type Kind,
  type SearchPage,
} from "../../services/tmdb";
import { PosterFrame } from "./PosterFrame";
import { TmdbAttribution } from "./TmdbAttribution";
import { TmdbDetailView } from "./TmdbDetailView";
import {
  catalogErrorMessage,
  findArchiveMatch,
  mergeSearchPages,
  mutationErrorMessage,
  type SearchCategory,
} from "./tmdbCatalog";

const categories: { id: SearchCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "movie", label: "Movies" },
  { id: "tv", label: "TV Shows" },
];

const kindIcons = {
  movie: Film,
  tv: TvMinimal,
  game: Gamepad2,
};

export function SearchModal({
  entries,
  seasons,
  externalMappings,
  initialQuery = "",
  onRefreshArchive,
  onClose,
  onOpenLocal,
}: {
  entries: Entry[];
  seasons: ProgressSeason[];
  externalMappings: ExternalIdentifierRow[];
  initialQuery?: string;
  onRefreshArchive: () => Promise<void>;
  onClose: () => void;
  onOpenLocal: (entry: Entry) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState<SearchCategory>("all");
  const [page, setPage] = useState(1);

  const [tmdbResults, setTmdbResults] = useState<SearchPage | null>(null);
  const [tmdbLoading, setTmdbLoading] = useState(false);
  const [tmdbError, setTmdbError] = useState<string | null>(null);
  const [selectedTmdb, setSelectedTmdb] = useState<{
    kind: Kind;
    id: number;
    title: string;
  } | null>(null);
  const [pendingCardKey, setPendingCardKey] = useState<string | null>(null);
  const [cardFeedback, setCardFeedback] = useState<{
    kind: "status" | "error";
    text: string;
  } | null>(null);

  const pageBounds = useRef({ movie: 1, tv: 1 });

  useEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    dialog.querySelector<HTMLInputElement>("input[type=search]")?.focus();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setTmdbResults(null);
      setTmdbLoading(false);
      setTmdbError(null);
      return;
    }

    const controller = new AbortController();
    setTmdbLoading(true);
    setTmdbError(null);

    const timer = window.setTimeout(async () => {
      try {
        if (category === "movie") {
          const data = await searchMovies(trimmed, page, controller.signal);
          if (controller.signal.aborted) return;
          pageBounds.current.movie = data.totalPages;
          setTmdbResults(data);
        } else if (category === "tv") {
          const data = await searchShows(trimmed, page, controller.signal);
          if (controller.signal.aborted) return;
          pageBounds.current.tv = data.totalPages;
          setTmdbResults(data);
        } else {
          const needMovies = page === 1 || page <= pageBounds.current.movie;
          const needShows = page === 1 || page <= pageBounds.current.tv;
          const [movies, shows] = await Promise.all([
            needMovies
              ? searchMovies(trimmed, page, controller.signal)
              : Promise.resolve(null),
            needShows
              ? searchShows(trimmed, page, controller.signal)
              : Promise.resolve(null),
          ]);
          if (controller.signal.aborted) return;
          if (movies) pageBounds.current.movie = movies.totalPages;
          if (shows) pageBounds.current.tv = shows.totalPages;
          setTmdbResults(mergeSearchPages(movies, shows, page));
        }
        setTmdbLoading(false);
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        if (err instanceof Error && err.name === "AbortError") return;
        setTmdbError(catalogErrorMessage(err));
        setTmdbResults(null);
        setTmdbLoading(false);
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, category, page]);

  const trimmed = query.trim();
  const localMatches = entries.filter((e) => {
    if (category !== "all" && e.kind !== category) return false;
    return e.title.toLowerCase().includes(trimmed.toLowerCase());
  });

  function handleQueryChange(value: string) {
    setQuery(value);
    setPage(1);
    setSelectedTmdb(null);
  }

  function handleCategoryChange(next: SearchCategory) {
    setCategory(next);
    setPage(1);
    setSelectedTmdb(null);
  }

  async function handleQuickAdd(
    kind: Kind,
    itemId: number,
    title: string,
    status: "Watchlist" | "Watched" | "Watching" | "Completed",
  ) {
    if (pendingCardKey !== null) return;
    const key = `${kind}-${itemId}`;
    setPendingCardKey(key);
    setCardFeedback(null);
    try {
      const details = await mediaDetails(kind, itemId);
      if (kind === "movie") {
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
      setCardFeedback({
        kind: "status",
        text: `"${title}" added to ${status}.`,
      });
    } catch (err: unknown) {
      if (err instanceof CatalogError && err.code === "duplicate") {
        await onRefreshArchive();
      }
      setCardFeedback({ kind: "error", text: mutationErrorMessage(err) });
    } finally {
      setPendingCardKey(null);
    }
  }

  return (
    <dialog
      ref={ref}
      className="search-dialog"
      aria-label={selectedTmdb ? selectedTmdb.title : "Search archive and TMDB"}
      onCancel={onClose}
      onKeyDownCapture={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <header>
        <div>
          <p className="archive-label">
            {selectedTmdb ? "TMDB Catalog" : "Global Search"}
          </p>
          <h2>
            {selectedTmdb
              ? selectedTmdb.kind === "movie"
                ? "Movie details"
                : "TV Show details"
              : "Search your universe"}
          </h2>
        </div>
        <button aria-label="Close dialog" onClick={onClose}>
          <X />
        </button>
      </header>

      {selectedTmdb ? (
        <TmdbDetailView
          kind={selectedTmdb.kind}
          id={selectedTmdb.id}
          initialTitle={selectedTmdb.title}
          entries={entries}
          seasons={seasons}
          externalMappings={externalMappings}
          onRefreshArchive={onRefreshArchive}
          onRemoved={() => setSelectedTmdb(null)}
          onBack={() => setSelectedTmdb(null)}
        />
      ) : (
        <div className="search-body">
          <div className="search-controls">
            <input
              autoFocus
              type="search"
              aria-label="Search titles"
              placeholder="Movies, TV shows, games…"
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
            />
            <div
              className="search-tabs"
              role="group"
              aria-label="Search category"
            >
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={category === cat.id}
                  onClick={() => handleCategoryChange(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <section className="search-section">
            <div className="search-section-head">
              <h3>In your archive</h3>
              <span>{localMatches.length}</span>
            </div>
            {localMatches.length > 0 ? (
              <div className="media-grid">
                {localMatches.map((e) => {
                  const Icon = kindIcons[e.kind];
                  return (
                    <button
                      key={e.id}
                      type="button"
                      className={"media-tile " + e.kind}
                      onClick={() => onOpenLocal(e)}
                    >
                      <Icon />
                      <strong>{e.title}</strong>
                      <span>{e.status}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="quiet">No matching titles.</p>
            )}
          </section>

          <section className="search-section tmdb-section">
            <div className="search-section-head">
              <h3>TMDB Catalog</h3>
              {tmdbResults && tmdbResults.totalPages > 0 && (
                <span>
                  Page {tmdbResults.page} of {tmdbResults.totalPages}
                </span>
              )}
            </div>

            {!trimmed && (
              <p className="quiet">
                Type a title to search the TMDB film and television catalog.
              </p>
            )}

            {trimmed && tmdbLoading && (
              <div className="tmdb-loading" aria-busy="true">
                <p className="quiet">Searching TMDB catalog…</p>
                <div className="tmdb-poster-grid">
                  {[0, 1, 2, 3].map((n) => (
                    <div key={n} className="tmdb-card-skeleton skeleton" />
                  ))}
                </div>
              </div>
            )}

            {trimmed && !tmdbLoading && tmdbError && (
              <div className="tmdb-state error" role="alert">
                <p>{tmdbError}</p>
              </div>
            )}

            {trimmed &&
              !tmdbLoading &&
              !tmdbError &&
              tmdbResults &&
              tmdbResults.results.length === 0 && (
                <p className="quiet">No TMDB titles matched this query.</p>
              )}

            {trimmed &&
              !tmdbLoading &&
              !tmdbError &&
              tmdbResults &&
              tmdbResults.results.length > 0 && (
                <>
                  {cardFeedback && (
                    <p
                      className={
                        cardFeedback.kind === "error"
                          ? "tmdb-state error"
                          : "tmdb-state success"
                      }
                      role={cardFeedback.kind === "error" ? "alert" : "status"}
                    >
                      {cardFeedback.text}
                    </p>
                  )}
                  <div className="tmdb-poster-grid">
                    {tmdbResults.results.map((item) => {
                      const match = findArchiveMatch(
                        entries,
                        externalMappings,
                        item.kind,
                        item.id,
                      );
                      const isPending =
                        pendingCardKey === `${item.kind}-${item.id}`;
                      const quickStatuses =
                        item.kind === "movie"
                          ? (["Watchlist", "Watched"] as const)
                          : (["Watchlist", "Watching", "Completed"] as const);
                      return (
                        <div
                          key={`${item.kind}-${item.id}`}
                          className="tmdb-card"
                        >
                          <button
                            type="button"
                            className="tmdb-card-trigger"
                            onClick={() =>
                              setSelectedTmdb({
                                kind: item.kind,
                                id: item.id,
                                title: item.title,
                              })
                            }
                          >
                            <div className="tmdb-card-poster">
                              <PosterFrame
                                path={item.poster}
                                title={item.title}
                                kind={item.kind}
                                size="w500"
                              />
                              {match && (
                                <span className="archive-badge">
                                  In archive
                                </span>
                              )}
                            </div>
                            <div className="tmdb-card-info">
                              <span className="tmdb-card-kind">
                                {item.kind === "movie" ? "Movie" : "TV"}
                                {item.year ? ` · ${item.year}` : ""}
                              </span>
                              <strong>{item.title}</strong>
                            </div>
                          </button>
                          {!match && (
                            <div
                              className={
                                item.kind === "tv"
                                  ? "tmdb-card-actions tmdb-card-actions-tv"
                                  : "tmdb-card-actions"
                              }
                              role="group"
                              aria-label={`Add ${item.title}`}
                            >
                              {quickStatuses.map((status) => (
                                <button
                                  key={status}
                                  type="button"
                                  disabled={pendingCardKey !== null}
                                  onClick={() =>
                                    void handleQuickAdd(
                                      item.kind,
                                      item.id,
                                      item.title,
                                      status,
                                    )
                                  }
                                >
                                  {isPending ? "…" : `+ ${status}`}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {tmdbResults.totalPages > 1 && (
                    <nav
                      className="tmdb-pagination"
                      aria-label="Search results pages"
                    >
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                      >
                        Previous
                      </button>
                      <span>
                        Page {tmdbResults.page} of {tmdbResults.totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={page >= tmdbResults.totalPages}
                        onClick={() =>
                          setPage((p) =>
                            Math.min(tmdbResults.totalPages, p + 1),
                          )
                        }
                      >
                        Next
                      </button>
                    </nav>
                  )}
                </>
              )}

            <TmdbAttribution />
          </section>
        </div>
      )}
    </dialog>
  );
}
