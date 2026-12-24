import { ArrowRight, Plus, Search } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { Entry } from "../../services/database";
import type { TmdbMetadataRow } from "../../services/collection";
import {
  consoles,
  gameStatuses,
  matchesConsole,
  personalPlatforms,
  type ConsolePlatform,
} from "../../services/consoleArchive";
import { gameImageUrl } from "../../services/igdb";
import type { GameDetails } from "../../services/igdb";
import { MemoryCore } from "../memory-core/MemoryCore";
import { GameCollections } from "../steam/GameCollections";
import { gameReleaseYear } from "./gameRelease";
import { ConsolePlatformMark } from "./ConsolePlatformMark";
import { compareCollectionTitles } from "./collectionTitle";
import { useCollectionEntrance } from "./useCollectionEntrance";
import { PosterFrame } from "./PosterFrame";
import { TmdbAttribution } from "./TmdbAttribution";
import { sortManualGames } from "./dashboard";

const collections = {
  movie: {
    label: "Movies",
    heading: (
      <>
        Cinematic <em>memories.</em>
      </>
    ),
    core: "movies",
    statuses: ["Watchlist", "Watched"],
  },
  tv: {
    label: "TV Shows",
    heading: (
      <>
        Continuing <em>stories.</em>
      </>
    ),
    core: "tv",
    statuses: ["Watchlist", "Watching", "Completed"],
  },
  game: {
    label: "Games",
    heading: (
      <>
        Digital <em>memories.</em>
      </>
    ),
    core: "games",
    statuses: gameStatuses,
  },
} as const;

export type ArchiveDensity = "gallery" | "compact";
const batch = 48;

export function CollectionShelf({
  kind,
  entries,
  density,
  setDensity,
  sort,
  setSort,
  metadata,
  games,
  gameMetadataUnavailable,
  open,
  find,
}: {
  kind: keyof typeof collections;
  entries: Entry[];
  density: ArchiveDensity;
  setDensity: (value: ArchiveDensity) => void;
  sort: string;
  setSort: (value: string) => void;
  metadata: Map<string, TmdbMetadataRow>;
  games: Map<string, GameDetails | undefined>;
  gameMetadataUnavailable: boolean;
  open: (entry: Entry, trigger: HTMLButtonElement) => void;
  find: (trigger: HTMLButtonElement) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [platform, setPlatform] = useState<ConsolePlatform | "All">("All");
  const [limit, setLimit] = useState(batch);
  const firstRevealed = useRef<number | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const { label, heading, core, statuses } = collections[kind];
  const chosenSort =
    kind !== "game" && sort === "Release date" ? "Recent" : sort;
  const text = query.trim().toLocaleLowerCase("en");
  const matches = entries.filter(
    (entry) =>
      entry.kind === kind &&
      (entry.kind === "game"
        ? matchesConsole(entry, platform, filter)
        : filter === "All" || entry.status === filter) &&
      entry.title.toLocaleLowerCase("en").includes(text),
  );
  if (kind === "game") sortManualGames(matches, chosenSort, games);
  else if (chosenSort === "Title")
    matches.sort((a, b) => compareCollectionTitles(a.title, b.title));

  useCollectionEntrance(
    grid,
    JSON.stringify([chosenSort, density, matches.map(({ id }) => id)]),
  );

  useLayoutEffect(() => {
    const index = firstRevealed.current;
    if (index === null) return;
    firstRevealed.current = null;
    const tiles =
      grid.current?.querySelectorAll<HTMLButtonElement>(".media-tile");
    tiles?.item(index)?.focus();
  }, [limit]);

  return (
    <div className="collection">
      <header className="collection-heading core-heading">
        <MemoryCore variant={core} />
        <p className="archive-label">{label}</p>
        <h1>{heading}</h1>
      </header>
      {kind === "game" && <GameCollections current="game" />}
      <div
        className={
          kind === "game"
            ? "collection-tools console-tools"
            : "collection-tools"
        }
        role="group"
        aria-label="Filter and sort titles"
      >
        <label className="input-shell">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            aria-label="Filter titles"
            placeholder="Filter titles…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(batch);
            }}
          />
        </label>
        <select
          aria-label="Filter by status"
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value);
            setLimit(batch);
          }}
        >
          <option value="All">All statuses</option>
          {statuses.map((status) => (
            <option key={status}>{status}</option>
          ))}
        </select>
        {kind === "game" && (
          <select
            aria-label="Filter by platform"
            value={platform}
            onChange={(event) => {
              setPlatform(
                consoles.find(({ id }) => id === event.target.value)?.id ??
                  "All",
              );
              setLimit(batch);
            }}
          >
            <option value="All">All platforms</option>
            {consoles.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Sort titles"
          value={chosenSort}
          onChange={(event) => {
            setSort(event.target.value);
            setLimit(batch);
          }}
        >
          <option>Recent</option>
          <option value="Title">Title (A–Z)</option>
          {kind === "game" && <option>Release date</option>}
        </select>
        <select
          aria-label="Collection view"
          value={density}
          onChange={(event) =>
            setDensity(event.target.value === "compact" ? "compact" : "gallery")
          }
        >
          <option value="gallery">Gallery view</option>
          <option value="compact">Compact view</option>
        </select>
        <span className="mono results-count" role="status">
          {matches.length > limit ? `${limit} of ` : ""}
          {matches.length} {matches.length === 1 ? "title" : "titles"}
        </span>
        <button type="button" onClick={(event) => find(event.currentTarget)}>
          <Plus size={17} aria-hidden="true" /> Find a title
        </button>
      </div>
      {kind === "game" && gameMetadataUnavailable && (
        <p className="tmdb-state error" role="alert">
          Saved game artwork and details could not be loaded.
        </p>
      )}
      {!matches.length ? (
        <p className="quiet archive-empty">
          {kind === "game" && filter === "All" && platform === "All" && !text
            ? "No games in Xbox / PlayStation yet. Search IGDB to add a game."
            : "No titles in this view."}
        </p>
      ) : (
        <div
          className={`media-grid gallery-grid ${kind === "tv" ? "series-gallery" : kind === "game" ? "console-gallery" : ""}`}
          data-density={density}
          data-collection-results
          ref={grid}
        >
          {matches.slice(0, limit).map((entry, index) => {
            const meta = metadata.get(entry.id);
            const game = games.get(entry.id);
            const backdrop = kind === "tv" ? meta?.backdrop_path : null;
            const path = backdrop || (game?.cover ?? meta?.poster_path ?? null);
            const fallbackPoster = backdrop
              ? (meta?.poster_path ?? null)
              : null;
            const landscape = gameImageUrl(game?.artwork ?? null, "720p");
            const personal = personalPlatforms(entry);
            const year =
              kind === "game"
                ? gameReleaseYear(game)
                : meta?.release_date?.slice(0, 4);
            return (
              <button
                key={entry.id}
                type="button"
                className={`media-tile media-tile-poster ${kind}`}
                data-artwork-role={
                  backdrop ? "backdrop" : kind === "tv" ? "preview" : "poster"
                }
                onClick={(event) => open(entry, event.currentTarget)}
              >
                <div className="media-tile-art" aria-hidden="true">
                  <PosterFrame
                    key={
                      kind === "game"
                        ? (path ?? "")
                        : JSON.stringify([path, fallbackPoster, landscape])
                    }
                    path={path}
                    title={entry.title}
                    kind={kind}
                    size={backdrop ? "w780" : "w500"}
                    backdrop={!!backdrop}
                    fallbackPosterPath={fallbackPoster}
                    landscapeFallback={landscape}
                  />
                  <ArrowRight className="tile-arrow" size={17} />
                </div>
                <div className="media-tile-body">
                  <span className="shelf-position" aria-hidden="true">
                    {String(index + 1).padStart(3, "0")}
                  </span>
                  <strong>{entry.title}</strong>
                  {kind === "game" ? (
                    <>
                      {year && <span>{year}</span>}
                      {personal.length ? (
                        <span className="console-records">
                          {personal.map(({ id, status }) => (
                            <span key={id} className="console-record">
                              <ConsolePlatformMark platform={id} /> {status}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span>
                          Platform not assigned
                          {entry.status !== "Backlog"
                            ? ` · ${entry.status}`
                            : ""}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="tile-status" data-status={entry.status}>
                      {entry.status}
                      {year ? ` · ${year}` : ""}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
      {matches.length > limit && (
        <div className="collection-more">
          <button
            type="button"
            onClick={() => {
              firstRevealed.current = limit;
              setLimit(limit + batch);
            }}
          >
            Show more titles
          </button>
        </div>
      )}
      {kind !== "game" && <TmdbAttribution />}
    </div>
  );
}
