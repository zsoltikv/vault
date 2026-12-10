import type { ReactNode } from "react";
import { ArrowRight, Plus, RefreshCw, Search, Trophy } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { isPerfect, matches, statuses } from "./archive";
import type { Entry, Group } from "./archive";
import { MediaTile, Still } from "./Media";
import type { Route } from "../app/navigation";

export type ArchiveDensity = "gallery" | "compact";
const batchSize = 48;

const collections = {
  Movies: {
    title: "Cinematic memories.",
    hint: "Movies",
    route: "movies",
    provider: "TMDB",
  },
  "TV Shows": {
    title: "Continuing stories.",
    hint: "TV Shows",
    route: "tv",
    provider: "TMDB",
  },
  "My Collection": {
    title: "Digital memories.",
    hint: "Games",
    route: "games",
    provider: "IGDB",
  },
  "Steam Collection": {
    title: "Steam Collection.",
    hint: "Games",
    route: "steam",
    provider: "Steam",
  },
} as const;

export function Gallery({
  group,
  density,
  setDensity,
  stress,
  art,
  entries,
  open,
  search,
  perfectOnly,
  sync,
  syncCount,
}: {
  group: Group;
  density: ArchiveDensity;
  setDensity: (value: ArchiveDensity) => void;
  stress: boolean;
  art: ReactNode;
  entries: Entry[];
  open: (id: string) => void;
  search: () => void;
  perfectOnly: boolean;
  sync: () => void;
  syncCount: number;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("All statuses");
  const [limit, setLimit] = useState(batchSize);
  const grid = useRef<HTMLDivElement>(null);
  const firstRevealed = useRef<number | null>(null);
  const [sort, setSort] = useState("Archive order");
  useLayoutEffect(() => {
    const index = firstRevealed.current;
    if (index === null) return;
    firstRevealed.current = null;
    const tiles =
      grid.current?.querySelectorAll<HTMLButtonElement>(".media-tile");
    tiles?.[index]?.focus();
  }, [limit]);
  const info = collections[group];
  const steam = group === "Steam Collection";
  const games = steam || group === "My Collection";
  const shelf = entries.filter(
    (entry) =>
      entry.saved &&
      entry.group === group &&
      (!perfectOnly || isPerfect(entry)),
  );
  const visible = shelf.filter(
    (entry) =>
      (status === "All statuses" || entry.status === status) &&
      matches(entry, query),
  );
  if (sort === "Title A–Z")
    visible.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === "Newest release") visible.sort((a, b) => b.year - a.year);
  if (sort === "Most playtime")
    visible.sort((a, b) => (b.steam?.hours ?? -1) - (a.steam?.hours ?? -1));

  return (
    <section
      className={`collection page-content${steam ? " steam-collection" : ""}`}
    >
      <header className="collection-heading core-heading">
        {art}
        <p className="eyebrow">{info.hint}</p>
        <div className="heading-row">
          <h1>{perfectOnly ? "Perfect Games." : info.title}</h1>
          {steam ? (
            <button className="button secondary" onClick={sync}>
              <RefreshCw size={16} />{" "}
              {syncCount ? "Sync again" : "Sync Steam demo"}
            </button>
          ) : (
            <button className="button secondary" onClick={search}>
              <Plus size={19} /> Find a title
            </button>
          )}
        </div>
      </header>
      {games && (
        <nav aria-label="Game collections" className="collection-tabs">
          <ShelfTab route="games" selected={!steam}>
            My Collection
          </ShelfTab>
          <ShelfTab route="steam" selected={steam && !perfectOnly}>
            Steam Collection
          </ShelfTab>
          <ShelfTab route="perfect" selected={perfectOnly}>
            <Trophy size={15} /> Perfect Games
          </ShelfTab>
        </nav>
      )}
      {steam && (
        <p className="shelf-hint" role="status">
          {syncCount
            ? `Demo sync complete · run ${syncCount}. No Steam connection was made.`
            : perfectOnly
              ? "All known achievements unlocked. Manual statuses are unchanged."
              : "Imported library and telemetry · synthetic snapshot"}
        </p>
      )}
      {stress && group === "Movies" && (
        <p className="shelf-hint">Synthetic layout test · not owner data</p>
      )}
      <div className="collection-tools">
        <label className="input-shell">
          <Search size={17} />
          <input
            type="search"
            aria-label="Filter titles"
            placeholder="Filter titles…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(batchSize);
            }}
          />
        </label>
        <select
          aria-label="Filter by status"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setLimit(batchSize);
          }}
        >
          {["All statuses", ...statuses[group]].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        <select
          aria-label="Sort titles"
          value={sort}
          onChange={(event) => {
            setSort(event.target.value);
            setLimit(batchSize);
          }}
        >
          {[
            "Archive order",
            "Title A–Z",
            "Newest release",
            ...(steam ? ["Most playtime"] : []),
          ].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        {!steam && (
          <select
            aria-label="Collection view"
            value={density}
            onChange={(event) =>
              setDensity(
                event.target.value === "compact" ? "compact" : "gallery",
              )
            }
          >
            <option value="gallery">Gallery view</option>
            <option value="compact">Compact view</option>
          </select>
        )}
        <span className="mono results-count" role="status">
          {!steam && visible.length > limit ? `${limit} of ` : ""}
          {visible.length} {visible.length === 1 ? "title" : "titles"}
        </span>
      </div>
      {!visible.length && (
        <p className="empty-state">
          No titles match these filters.{" "}
          <button
            className="text-button"
            onClick={() => {
              setQuery("");
              setStatus("All statuses");
            }}
          >
            Clear filters
          </button>
        </p>
      )}
      {steam ? (
        <div className="steam-index">
          {visible.map((entry) => (
            <button
              className="steam-row"
              key={entry.id}
              onClick={() => open(entry.id)}
            >
              <Still entry={entry} />
              <span className="steam-title">
                <strong>{entry.title}</strong>
                <small className="status-label">{entry.status}</small>
              </span>
              <span className="steam-hours">
                <strong>
                  {entry.steam?.hours == null
                    ? "Unavailable"
                    : `${entry.steam.hours} h`}
                </strong>
                <small>Playtime</small>
              </span>
              {isPerfect(entry) && (
                <Trophy
                  className="steam-perfect"
                  size={17}
                  aria-label="Perfect game"
                />
              )}
              <ArrowRight className="row-arrow" size={18} />
            </button>
          ))}
        </div>
      ) : (
        <div
          className={`gallery-grid${group === "TV Shows" ? " series-gallery" : ""}`}
          data-density={density}
          ref={grid}
        >
          {visible.slice(0, limit).map((entry, index) => (
            <MediaTile
              key={entry.id}
              entry={entry}
              open={open}
              eager={index < 4}
            />
          ))}
        </div>
      )}
      {!steam && visible.length > limit && (
        <div className="collection-more">
          <button
            className="button secondary"
            onClick={() => {
              firstRevealed.current = limit;
              setLimit((value) => value + batchSize);
            }}
          >
            Show more titles
          </button>
        </div>
      )}
      <p className="attribution">
        {info.provider} attribution placement · Fictional titles and original
        artwork. No provider connection.
      </p>
    </section>
  );
}

function ShelfTab({
  route,
  selected,
  children,
}: {
  route: Route;
  selected: boolean;
  children: React.ReactNode;
}) {
  return (
    <a href={`#/${route}`} aria-current={selected ? "page" : undefined}>
      {children}
    </a>
  );
}
