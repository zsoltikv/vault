import { useEffect, useState } from "react";
import {
  searchGames,
  type GameSearchPage,
  type GameSummary,
} from "../../services/igdb";
import { gameSearchError, rankGamePage } from "./igdbCatalog";
import { gameReleaseYear } from "./gameRelease";
import { PosterFrame } from "./PosterFrame";

type Outcome =
  { page: number; data: GameSearchPage } | { page: number; error: string };

export function IgdbSearchResults({
  active,
  query,
  delay,
  onOpen,
}: {
  active: boolean;
  query: string;
  delay: number;
  onOpen: (game: GameSummary, trigger: HTMLButtonElement) => void;
}) {
  const [page, setPage] = useState(1);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const settled = outcome?.page === page ? outcome : null;
  const data = settled && "data" in settled ? settled.data : null;
  const loading = !!query && !settled;

  useEffect(() => {
    if (!active || !query || settled) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const data = await searchGames(query, page, controller.signal);
        if (!controller.signal.aborted) {
          if (data.page !== page)
            throw new Error("Unexpected game search page");
          setOutcome({ page, data });
        }
      } catch (error) {
        if (!controller.signal.aborted)
          setOutcome({ page, error: gameSearchError(error) });
      }
    }, delay);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [active, delay, query, page, settled]);

  return (
    <section className="search-section" aria-label="IGDB Catalog">
      <div className="search-section-head">
        <h3>IGDB Catalog</h3>
      </div>
      {!query && (
        <p className="quiet">Type a title to search the IGDB game catalog.</p>
      )}
      {loading && (
        <div className="tmdb-loading">
          <p className="quiet" role="status">
            Searching IGDB catalog…
          </p>
          <div className="tmdb-poster-grid" aria-hidden="true">
            {[0, 1, 2, 3].map((n) => (
              <div key={n} className="tmdb-card-skeleton skeleton" />
            ))}
          </div>
        </div>
      )}
      {settled && "error" in settled && (
        <p className="tmdb-state error" role="alert">
          {settled.error}
        </p>
      )}
      {data && data.results.length === 0 && (
        <p className="quiet" role="status">
          No IGDB games matched this query.
        </p>
      )}
      {data && data.results.length > 0 && (
        <div
          className="tmdb-poster-grid"
          role="list"
          aria-label="IGDB game results"
        >
          {rankGamePage(data.results, query).map((game) => (
            <div key={game.id} className="tmdb-card" role="listitem">
              <button
                type="button"
                className="tmdb-card-trigger"
                aria-label={`${game.title} · ${gameReleaseYear(game) ?? "Year unknown"}`}
                onClick={(event) => onOpen(game, event.currentTarget)}
              >
                <div className="tmdb-card-poster">
                  <PosterFrame
                    kind="game"
                    path={game.cover}
                    title={game.title}
                  />
                </div>
                <div className="tmdb-card-info">
                  <span className="tmdb-card-kind">
                    {gameReleaseYear(game) ?? "Year unknown"}
                  </span>
                  <strong>{game.title}</strong>
                </div>
              </button>
            </div>
          ))}
        </div>
      )}
      {(page > 1 || data?.hasMore) && (
        <nav className="tmdb-pagination" aria-label="Game search results pages">
          <button
            type="button"
            aria-disabled={page <= 1}
            onClick={() => {
              if (page > 1) setPage(page - 1);
            }}
          >
            Earlier games
          </button>
          <span aria-live="polite">Page {page}</span>
          <button
            type="button"
            aria-disabled={!data?.hasMore}
            onClick={() => {
              if (data?.hasMore) setPage(page + 1);
            }}
          >
            More games
          </button>
        </nav>
      )}
    </section>
  );
}
