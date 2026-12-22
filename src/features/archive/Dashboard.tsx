import { ConsolePlatformMark } from "./ConsolePlatformMark";
import { MemoryCore } from "../memory-core/MemoryCore";
import { useEffect, useState } from "react";
import { loadSteamOverview } from "../../services/steam";
import {
  ArrowRight,
  ArrowUpRight,
  Search,
  Film,
  TvMinimal,
  Gamepad2,
  Medal,
} from "lucide-react";
import type { GameDetails } from "../../services/igdb";
import type { Season, TmdbMetadataRow } from "../../services/collection";
import {
  gameStatuses,
  matchesConsole,
  personalPlatforms,
} from "../../services/consoleArchive";
import type { Entry } from "../../services/database";
import { imageUrl } from "../../services/tmdb";
import { PosterFrame } from "./PosterFrame";

function FeatureArtwork({
  path,
  eager,
}: {
  path: string | null | undefined;
  eager: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const url = failed ? null : imageUrl(path ?? null, "w780");
  return (
    <div className="feature-art" aria-hidden="true">
      {url && (
        <img
          src={url}
          alt=""
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

export function Dashboard({
  entries,
  metadata,
  seasons,
  gamesByEntry,
  open,
  openSearch,
}: {
  entries: Entry[];
  metadata: TmdbMetadataRow[];
  seasons: Season[];
  gamesByEntry: Map<string, GameDetails | undefined>;
  open: (entry: Entry, trigger: HTMLButtonElement) => void;
  openSearch: (trigger: HTMLButtonElement) => void;
}) {
  const records = new Map(metadata.map((record) => [record.entry_id, record]));
  const watching = entries.filter(
    (entry) => entry.kind === "tv" && entry.status === "Watching",
  );
  const [steam, setSteam] = useState<
    Awaited<ReturnType<typeof loadSteamOverview>> | "unavailable"
  >();
  useEffect(() => {
    const controller = new AbortController();
    void loadSteamOverview(controller.signal).then(
      (summary) => {
        if (!controller.signal.aborted) setSteam(summary);
      },
      () => {
        if (!controller.signal.aborted) setSteam("unavailable");
      },
    );
    return () => controller.abort();
  }, []);
  const games = entries.filter((entry) => entry.kind === "game");
  const gamesByStatus = (status: string) =>
    games.filter((entry) => matchesConsole(entry, "All", status));
  const counts = {
    movie: entries.filter((entry) => entry.kind === "movie").length,
    tv: entries.filter((entry) => entry.kind === "tv").length,
  };
  const watchlist = entries.filter(
    (entry) => entry.kind !== "game" && entry.status === "Watchlist",
  );
  const gameQueues = [
    ["playing", "Currently playing", "Playing"],
    ["wishlist", "Game wishlist", "Wishlist"],
  ] as const;
  function row(entry: Entry, status?: string) {
    const record = records.get(entry.id);
    const game = gamesByEntry.get(entry.id);
    const path = game?.cover ?? record?.poster_path ?? null;
    const year = (game?.releasedAt ?? record?.release_date)?.slice(0, 4);
    const memberships = personalPlatforms(entry).filter(
      (record) => record.status === status,
    );
    return (
      <button
        key={entry.id}
        className="editorial-row"
        data-artwork-role="preview"
        onClick={(event) => open(entry, event.currentTarget)}
      >
        {(entry.kind === "game" || record) && (
          <span className="editorial-art">
            <PosterFrame
              key={path}
              path={path}
              title={entry.title}
              kind={entry.kind}
              size="w185"
            />
          </span>
        )}
        <span className="editorial-title">
          {entry.title}
          {entry.kind !== "game" && (
            <span className="sr-only"> {entry.status}</span>
          )}
          {entry.kind === "game" && (
            <span className="console-records editorial-year">
              {memberships.length
                ? memberships.map(({ id, status }) => (
                    <span key={id} className="console-record">
                      <ConsolePlatformMark platform={id} /> {status}
                    </span>
                  ))
                : "Platform not assigned"}
            </span>
          )}
          {year && <small className="editorial-year"> · {year}</small>}
        </span>
        <ArrowRight size={18} aria-hidden="true" />
      </button>
    );
  }
  return (
    <div className="editorial-dashboard">
      <section className="overview-hero" aria-label="The Memory Core">
        <div className="hero-heading">
          <h1>
            Everything
            <br />
            leaves a <em>trace.</em>
          </h1>
        </div>
        <MemoryCore variant="overview" />
        <div className="hero-search">
          <button
            className="dashboard-search"
            aria-label="Search collection"
            onClick={(event) => openSearch(event.currentTarget)}
          >
            <Search size={19} aria-hidden="true" />
            <span>
              <span className="terminal-prompt" aria-hidden="true">
                &gt;{" "}
              </span>
              Search collection
              <span className="terminal-prompt" aria-hidden="true">
                _
              </span>
            </span>
            <kbd aria-hidden="true">Ctrl / ⌘ K</kbd>
          </button>
        </div>
      </section>
      <nav className="metrics" aria-label="Collection statistics">
        {(
          [
            [
              "#movie",
              counts.movie,
              counts.movie === 1 ? "Movie" : "Movies",
              Film,
            ],
            [
              "#tv",
              counts.tv,
              counts.tv === 1 ? "TV Show" : "TV Shows",
              TvMinimal,
            ],
            [
              "#steam",
              typeof steam === "object" ? steam.games : null,
              "Steam Games",
              Gamepad2,
            ],
            [
              "#perfect",
              typeof steam === "object" ? steam.perfect : null,
              typeof steam === "object" && steam.includesPreviouslyVerified
                ? "Perfect Games (includes last verified)"
                : "Perfect Games",
              Medal,
            ],
          ] as const
        ).map(([href, count, label, Icon]) => (
          <a key={href} href={href}>
            <Icon className="metric-icon" size={21} aria-hidden="true" />
            <b className="metric-number">
              {count ?? (
                <>
                  <span aria-hidden="true">—</span>
                  <span className="sr-only">
                    {steam === undefined ? "Loading" : "Unavailable"}
                  </span>
                </>
              )}
            </b>{" "}
            <span className="metric-label">{label}</span>
            <ArrowUpRight
              className="metric-link"
              size={16}
              aria-hidden="true"
            />
          </a>
        ))}
      </nav>
      <div className="dashboard-program">
        <section className="queue-watching">
          <div className="watch-heading">
            <h2>
              Currently <em>Watching</em>
            </h2>
            <a href="#tv">
              View TV Shows <ArrowRight size={15} aria-hidden="true" />
            </a>
          </div>
          {watching.length ? (
            <div className="watch-rail">
              {watching.map((entry, index) => {
                const record = records.get(entry.id);
                const artwork = record?.backdrop_path ?? record?.poster_path;
                const tracked = seasons.filter(
                  (season) =>
                    season.entry_id === entry.id && season.season_number > 0,
                );
                const watched = tracked.filter(
                  (season) => season.watched,
                ).length;
                return (
                  <button
                    key={entry.id}
                    className="feature-link"
                    data-artwork-role={
                      record?.backdrop_path ? "backdrop" : "preview"
                    }
                    onClick={(event) => open(entry, event.currentTarget)}
                  >
                    <FeatureArtwork
                      key={artwork}
                      path={artwork}
                      eager={index < 3}
                    />
                    <span className="feature-caption">
                      <span className="feature-title">
                        {entry.title}
                        {entry.kind !== "game" && (
                          <span className="sr-only"> {entry.status}</span>
                        )}
                        <ArrowRight size={18} aria-hidden="true" />
                      </span>
                      <span className="watch-progress">
                        Watching
                        {tracked.length
                          ? ` · ${watched} / ${tracked.length} tracked seasons watched`
                          : ""}
                      </span>
                      {tracked.length > 0 && (
                        <progress
                          aria-hidden="true"
                          className="trace-progress"
                          value={watched}
                          max={tracked.length}
                        />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="quiet archive-empty">No titles in this queue.</p>
          )}
        </section>
        <div className="dashboard-index">
          <section className="queue-watchlist">
            <h2>
              <a href="#movie">Watchlist</a>
            </h2>
            {watchlist.map((entry) => row(entry))}
            {!watchlist.length && (
              <p className="quiet">No titles in this queue.</p>
            )}
          </section>
          <div className="dashboard-games">
            {gameQueues.map(([id, title, status]) => {
              const items = gamesByStatus(status);
              return (
                <section key={id} className={`queue-${id}`}>
                  <h2>
                    <a href="#game">{title}</a>
                  </h2>
                  {items.map((entry) => row(entry, status))}
                  {!items.length && (
                    <p className="quiet">No titles in this queue.</p>
                  )}
                </section>
              );
            })}
            <section aria-labelledby="game-status-summary">
              <h2 id="game-status-summary">Console title statuses</h2>
              <a className="manual-total" href="#game">
                {games.length} {games.length === 1 ? "Game" : "Games"} · Xbox /
                PlayStation
              </a>
              <p className="quiet">
                {gameStatuses
                  .map((status) => `${status}: ${gamesByStatus(status).length}`)
                  .join(" · ")}
                <br />A title can count in more than one status.
              </p>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
