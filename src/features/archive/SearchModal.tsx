import { ConsolePlatformMark } from "./ConsolePlatformMark";
import { personalPlatforms } from "../../services/consoleArchive";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Film,
  Gamepad2,
  TvMinimal,
  Search,
  X,
} from "lucide-react";
import type {
  ExternalIdentifierRow,
  GameEntry,
  Season as ProgressSeason,
} from "../../services/collection";
import type { Entry } from "../../services/database";
import type { GameDetails } from "../../services/igdb";
import {
  addMedia,
  CatalogError,
  mediaDetails,
  searchMovies,
  searchShows,
  type Kind,
  type SearchPage,
} from "../../services/tmdb";
import { captureArtwork, type ArtworkOrigin } from "./SharedArtwork";
import { IgdbDetailView } from "./IgdbDetailView";
import { IgdbSearchResults } from "./IgdbSearchResults";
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

const searchDelay = 350;

type CatalogItem = { kind: Kind | "game"; id: number; title: string };
type CatalogSelection = CatalogItem & { artwork: ArtworkOrigin | null };

function catalogItemFromHistory(state: History["state"]): CatalogItem | null {
  const item: CatalogItem | undefined = state?.vaultCatalogDetail;
  return state?.vaultSearch &&
    item &&
    (item.kind === "game" || item.kind === "movie" || item.kind === "tv") &&
    Number.isSafeInteger(item.id) &&
    item.id > 0 &&
    typeof item.title === "string"
    ? item
    : null;
}

const categories: { id: SearchCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "movie", label: "Movies" },
  { id: "tv", label: "TV Shows" },
  { id: "game", label: "Games" },
];

const kindIcons = {
  movie: Film,
  tv: TvMinimal,
  game: Gamepad2,
};

export function SearchModal({
  entries,
  savedGames,
  active,
  trigger,
  seasons,
  externalMappings,
  initialQuery = "",
  initialCategory = "all",
  onRefreshArchive,
  onClose,
  onOpenLocal,
}: {
  entries: Entry[];
  savedGames: ReadonlyMap<
    number,
    { entry: GameEntry; details: GameDetails | undefined }
  >;
  active: boolean;
  trigger: HTMLButtonElement | null;
  seasons: ProgressSeason[];
  externalMappings: ExternalIdentifierRow[];
  initialQuery?: string;
  initialCategory?: SearchCategory;
  onRefreshArchive: (requireOwner?: boolean) => Promise<void>;
  onClose: () => void;
  onOpenLocal: (entry: Entry, trigger: HTMLButtonElement) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const scrollport = useRef<HTMLDivElement>(null);
  const backTarget = useRef<{
    trigger: HTMLButtonElement;
    scrollTop: number;
  } | null>(null);
  const backPending = useRef(false);
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState<SearchCategory>(initialCategory);
  const [page, setPage] = useState(1);

  const [tmdbResults, setTmdbResults] = useState<SearchPage | null>(null);
  const [tmdbLoading, setTmdbLoading] = useState(false);
  const [tmdbError, setTmdbError] = useState<string | null>(null);
  const [selection, setSelection] = useState<CatalogSelection | null>(() => {
    const item = catalogItemFromHistory(history.state);
    return item ? { ...item, artwork: null } : null;
  });
  const [pendingCardKey, setPendingCardKey] = useState<string | null>(null);
  const [cardFeedback, setCardFeedback] = useState<{
    kind: "status" | "error";
    text: string;
  } | null>(null);

  const pageBounds = useRef({ movie: 1, tv: 1 });

  useLayoutEffect(() => {
    if (!active) return;
    const dialog = ref.current!;
    const viewport = window.visualViewport;
    function fitViewport() {
      if (!viewport) return;
      if (viewport.scale !== 1) {
        dialog.style.removeProperty("--search-height");
        dialog.style.removeProperty("--search-top");
        return;
      }
      dialog.style.setProperty("--search-height", `${viewport.height}px`);
      dialog.style.setProperty("--search-top", `${viewport.offsetTop}px`);
    }
    fitViewport();
    window.addEventListener("resize", fitViewport);
    viewport?.addEventListener("resize", fitViewport);
    viewport?.addEventListener("scroll", fitViewport);
    dialog.showModal();
    input.current?.focus({ preventScroll: true });
    const restoreFocus = requestAnimationFrame(() => {
      // WebKit can restore body focus after a history traversal opens the sheet.
      if (dialog.open && !dialog.contains(document.activeElement))
        input.current?.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(restoreFocus);
      window.removeEventListener("resize", fitViewport);
      viewport?.removeEventListener("resize", fitViewport);
      viewport?.removeEventListener("scroll", fitViewport);
      dialog.close();
      // A breakpoint crossing can replace the visible dashboard search trigger.
      const returnTo =
        trigger?.isConnected && trigger.getClientRects().length
          ? trigger
          : Array.from(
              dialog
                .closest(".workspace")
                ?.querySelectorAll<HTMLButtonElement>(
                  ".global-search, .dashboard-search",
                ) ?? [],
            ).find((button) => button.getClientRects().length);
      returnTo?.focus({ preventScroll: true });
    };
  }, [active, trigger]);

  useEffect(() => {
    function restore(event: PopStateEvent) {
      backPending.current = false;
      const item = catalogItemFromHistory(event.state);
      setSelection(item ? { ...item, artwork: null } : null);
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  useLayoutEffect(() => {
    if (!active) return;
    const target = backTarget.current;
    if (selection) {
      scrollport.current?.scrollTo(0, 0);
      ref.current
        ?.querySelector<HTMLButtonElement>(".tmdb-back")
        ?.focus({ preventScroll: true });
    } else if (target) {
      if (scrollport.current) scrollport.current.scrollTop = target.scrollTop;
      (target.trigger.isConnected ? target.trigger : input.current)?.focus({
        preventScroll: true,
      });
    }
  }, [active, selection]);

  function openCatalogItem(
    { kind, id, title }: CatalogItem,
    trigger: HTMLButtonElement,
  ) {
    const item = { kind, id, title };
    backTarget.current = {
      trigger,
      scrollTop: scrollport.current?.scrollTop ?? 0,
    };
    history.pushState({ vaultSearch: true, vaultCatalogDetail: item }, "");
    setSelection({ ...item, artwork: captureArtwork(trigger, "poster") });
  }

  function backToResults() {
    if (backPending.current) return;
    if (history.state?.vaultCatalogDetail) {
      backPending.current = true;
      history.back();
    } else setSelection(null);
  }

  useEffect(() => {
    if (!active) return;
    if (category === "game") return;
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
    }, searchDelay);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [active, query, category, page]);

  const trimmed = query.trim();
  const localMatches = entries.filter((e) => {
    if (category !== "all" && e.kind !== category) return false;
    return e.title.toLowerCase().includes(trimmed.toLowerCase());
  });

  function handleQueryChange(value: string) {
    setQuery(value);
    setPage(1);
  }

  function handleCategoryChange(next: SearchCategory) {
    setCategory(next);
    setPage(1);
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
      inert={!active}
      aria-hidden={!active || undefined}
      aria-label={selection ? selection.title : "Search archive and catalogs"}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDownCapture={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          if (selection) backToResults();
          else onClose();
        }
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <header className="search-mast">
        <h2>{selection ? selection.title : "Search the archive"}</h2>
        <button aria-label="Close dialog" onClick={onClose}>
          <X aria-hidden="true" />
        </button>
      </header>
      <div ref={scrollport} className="search-scroll">
        {active && selection && (
          <div
            className="search-detail"
            key={`${selection.kind}-${selection.id}`}
          >
            {selection.kind === "game" ? (
              <IgdbDetailView
                id={selection.id}
                initialTitle={selection.title}
                openingArtwork={selection.artwork}
                saved={savedGames.get(selection.id)}
                onRefreshArchive={onRefreshArchive}
                onBack={backToResults}
              />
            ) : (
              <TmdbDetailView
                kind={selection.kind}
                id={selection.id}
                initialTitle={selection.title}
                openingArtwork={selection.artwork}
                entries={entries}
                seasons={seasons}
                externalMappings={externalMappings}
                onRefreshArchive={onRefreshArchive}
                onRemoved={() => {
                  const item = catalogItemFromHistory(history.state);
                  if (item?.kind === selection.kind && item.id === selection.id)
                    backToResults();
                }}
                onBack={backToResults}
              />
            )}
          </div>
        )}
        <div className="search-body" hidden={!!selection}>
          <div className="search-controls">
            <div className="search-field">
              <Search aria-hidden="true" />
              <input
                ref={input}
                autoFocus
                type="search"
                aria-label="Search titles"
                placeholder="Movies, TV shows, games…"
                value={query}
                onChange={(e) => handleQueryChange(e.target.value)}
              />
            </div>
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
            {!query.trim() && (
              <nav className="search-browse" aria-label="Browse archive">
                {(
                  [
                    ["movie", "Browse Movies"],
                    ["tv", "Browse TV Shows"],
                    ["game", "Browse Games"],
                  ] as const
                ).map(([route, label]) => (
                  <a
                    key={route}
                    href={"#" + route}
                    onClick={(event) => {
                      if (location.hash !== "#" + route) return;
                      event.preventDefault();
                      onClose();
                    }}
                  >
                    {label} <ArrowUpRight size={15} aria-hidden="true" />
                  </a>
                ))}
              </nav>
            )}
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
                  const memberships = personalPlatforms(e);
                  return (
                    <button
                      key={e.id}
                      type="button"
                      className="search-archive-row"
                      onClick={(event) => {
                        event.currentTarget.focus({ preventScroll: true });
                        onOpenLocal(e, event.currentTarget);
                      }}
                    >
                      <Icon size={18} aria-hidden="true" />
                      <strong>{e.title}</strong>
                      {e.kind === "game" ? (
                        <span className="console-records">
                          {memberships.length
                            ? memberships.map(({ id, status }) => (
                                <span key={id} className="console-record">
                                  <ConsolePlatformMark platform={id} /> {status}
                                </span>
                              ))
                            : "Platform not assigned"}
                        </span>
                      ) : (
                        <span>{e.status}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="quiet">No matching titles.</p>
            )}
          </section>

          <div className="search-catalogs">
            {category !== "game" && (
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
                          role={
                            cardFeedback.kind === "error" ? "alert" : "status"
                          }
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
                              : ([
                                  "Watchlist",
                                  "Watching",
                                  "Completed",
                                ] as const);
                          return (
                            <div
                              key={`${item.kind}-${item.id}`}
                              className="tmdb-card"
                            >
                              <button
                                type="button"
                                className="tmdb-card-trigger"
                                onClick={(event) =>
                                  openCatalogItem(item, event.currentTarget)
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
            )}
            {(category === "all" || category === "game") && (
              <IgdbSearchResults
                key={JSON.stringify([category, trimmed])}
                active={active}
                query={trimmed}
                delay={searchDelay}
                onOpen={({ id, title }, trigger) =>
                  openCatalogItem({ kind: "game", id, title }, trigger)
                }
              />
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
