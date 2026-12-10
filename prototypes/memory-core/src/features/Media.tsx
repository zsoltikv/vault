import { ArrowDownRight, ArrowUpRight, ImageOff, Search } from "lucide-react";
import { groups, matches } from "./archive";
import type { Entry, Group } from "./archive";

const stills = import.meta.glob<string>("../art/still-*.webp", {
  eager: true,
  import: "default",
  query: "?url",
});

export function Still({
  entry,
  eager = false,
}: {
  entry: Entry;
  eager?: boolean;
}) {
  const url = stills[`../art/still-${String(entry.art).padStart(2, "0")}.webp`];
  if (!url)
    return (
      <span className="missing-plate">
        <ImageOff size={20} />
        <span>No artwork</span>
      </span>
    );
  return (
    <img
      src={url}
      alt=""
      width={384}
      height={341}
      loading={eager ? "eager" : "lazy"}
    />
  );
}

export function MediaTile({
  entry,
  open,
  rail = false,
  eager = false,
}: {
  entry: Entry;
  open: (id: string) => void;
  rail?: boolean;
  eager?: boolean;
}) {
  const watched = entry.seasons?.filter(Boolean).length;
  return (
    <button
      className={`media-tile${rail ? " media-tile-rail" : ""}`}
      onClick={() => open(entry.id)}
    >
      <span className="media-image">
        <Still entry={entry} eager={eager} />
        <span className="tile-arrow">
          <ArrowUpRight size={17} />
        </span>
      </span>
      <span className="media-title">{entry.title}</span>
      <span className="media-meta">
        <span>
          {entry.year} ·{" "}
          {rail ? `${watched}/${entry.seasons?.length} seasons` : entry.genre}
        </span>
        {!rail && <span className="status-label">{entry.status}</span>}
      </span>
      {rail && entry.seasons && (
        <progress
          aria-label={`Seasons watched for ${entry.title}`}
          value={watched}
          max={entry.seasons.length}
        />
      )}
    </button>
  );
}

export function SearchTrigger({ open }: { open: () => void }) {
  return (
    <button
      className="search-trigger"
      onClick={open}
      aria-keyshortcuts="Control+k Meta+k"
    >
      <Search size={19} />
      <span>Search your archive…</span>
      <kbd>⌘ / Ctrl K</kbd>
    </button>
  );
}

export function SearchResults({
  entries,
  term,
  open,
  scope,
}: {
  entries: Entry[];
  term: string;
  open: (id: string) => void;
  scope: Group | null;
}) {
  const query = term.trim();
  if (!query && !scope) {
    return (
      <p className="empty-state">
        Search for a film, a series, or a game by title, genre, or year.
      </p>
    );
  }
  const results = entries.filter(
    (entry) =>
      (!scope || scope === entry.group) &&
      (query ? matches(entry, query) : !entry.saved),
  );
  if (!results.length)
    return (
      <p className="empty-state">
        {query
          ? `No titles found for “${query}”.`
          : "All demo titles in this collection are already in your archive."}
      </p>
    );
  return (
    <div className="search-groups">
      <p className="mono" role="status">
        {query
          ? `${results.length} ${results.length === 1 ? "result" : "results"}`
          : "Available to add"}
      </p>
      {groups.map((group) => {
        const grouped = results.filter((entry) => entry.group === group);
        return grouped.length ? (
          <section key={group}>
            <h3>{group}</h3>
            {grouped.map((entry, index) => (
              <button
                className="search-result"
                key={entry.id}
                onClick={() => open(entry.id)}
              >
                <Still entry={entry} eager={index < 4} />
                <span>
                  <strong>{entry.title}</strong>
                  <small>
                    {entry.year} ·{" "}
                    {entry.saved ? entry.status : "Not in your archive"}
                  </small>
                </span>
                <ArrowDownRight size={18} />
              </button>
            ))}
          </section>
        ) : null;
      })}
    </div>
  );
}
