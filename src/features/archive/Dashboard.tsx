import { ImageGateway } from "./gateway/ImageGateway";
import { useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import type { TmdbMetadataRow } from "../../services/collection";
import type { Entry } from "../../services/database";
import { imageUrl } from "../../services/tmdb";
import { PosterFrame } from "./PosterFrame";

const collections = [
  ["movie", "Movies"],
  ["tv", "TV Shows"],
  ["game", "Games"],
] as const;

function FeatureArtwork({ path }: { path: string | null | undefined }) {
  const [failed, setFailed] = useState(false);
  const url = failed ? null : imageUrl(path ?? null, "w780");
  return (
    <div className="feature-art" aria-hidden="true">
      {url && (
        <img
          src={url}
          alt=""
          fetchPriority="high"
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
  open,
  openSearch,
}: {
  entries: Entry[];
  metadata: TmdbMetadataRow[];
  open: (entry: Entry, trigger: HTMLButtonElement) => void;
  openSearch: (trigger: HTMLButtonElement) => void;
}) {
  const records = new Map(metadata.map((record) => [record.entry_id, record]));
  const watching = entries.filter(
    (entry) => entry.kind === "tv" && entry.status === "Watching",
  );
  const featured = watching[0];
  const featuredRecord = featured && records.get(featured.id);
  const artwork = featuredRecord?.backdrop_path ?? featuredRecord?.poster_path;
  const counts = {
    movie: entries.filter((entry) => entry.kind === "movie").length,
    tv: entries.filter((entry) => entry.kind === "tv").length,
    game: entries.filter((entry) => entry.kind === "game").length,
  };
  const queues = [
    {
      id: "recent",
      title: "Recently added",
      items: entries.slice(0, 6),
      href: "#movie",
    },
    {
      id: "watchlist",
      title: "Watchlist",
      items: entries.filter(
        (entry) => entry.kind !== "game" && entry.status === "Watchlist",
      ),
      href: "#movie",
    },
    {
      id: "playing",
      title: "Currently playing",
      items: entries.filter(
        (entry) => entry.kind === "game" && entry.status === "Playing",
      ),
      href: "#game",
    },
    {
      id: "backlog",
      title: "Game backlog",
      items: entries.filter(
        (entry) => entry.kind === "game" && entry.status === "Backlog",
      ),
      href: "#game",
    },
  ];
  function row(entry: Entry, showArtwork: boolean) {
    const record = records.get(entry.id);
    const year = record?.release_date?.slice(0, 4);
    return (
      <button
        key={entry.id}
        className="editorial-row"
        data-artwork-role="preview"
        onClick={(event) => open(entry, event.currentTarget)}
      >
        {showArtwork && entry.kind !== "game" && record && (
          <span className="editorial-art">
            <PosterFrame
              key={record.poster_path}
              path={record.poster_path}
              title={entry.title}
              kind={entry.kind}
              size="w185"
            />
          </span>
        )}
        <span className="editorial-title">
          {entry.title}
          <span className="sr-only"> {entry.status}</span>
          {year && <small className="editorial-year"> · {year}</small>}
        </span>
        <ArrowRight size={18} aria-hidden="true" />
      </button>
    );
  }
  return (
    <div className="editorial-dashboard">
      <div className="gateway-stage">
        <h1 className="sr-only">Dashboard</h1>
        <ImageGateway />
        <div className="gateway-wordmark" aria-hidden="true">
          VAULT
        </div>
        <div className="metrics" aria-label="Collection statistics">
          {collections.map(([kind]) => {
            const count = counts[kind];
            const title =
              kind === "movie"
                ? count === 1
                  ? "Movie"
                  : "Movies"
                : kind === "tv"
                  ? count === 1
                    ? "TV Show"
                    : "TV Shows"
                  : count === 1
                    ? "Game"
                    : "Games";
            return (
              <a key={kind} href={"#" + kind}>
                <b>{count}</b> {title}
              </a>
            );
          })}
        </div>
      </div>
      <button
        className="dashboard-search"
        onClick={(event) => openSearch(event.currentTarget)}
      >
        <Search size={22} aria-hidden="true" /> Search collection
      </button>
      <div className="dashboard-program">
        <section className="queue-watching">
          <h2>
            <a href="#tv">Currently watching</a>
          </h2>
          {featured ? (
            <button
              className="feature-link"
              data-artwork-role="backdrop"
              onClick={(event) => open(featured, event.currentTarget)}
            >
              <FeatureArtwork key={artwork} path={artwork} />
              <span className="feature-title">
                {featured.title}
                <span className="sr-only"> Watching</span>
                <ArrowRight aria-hidden="true" />
              </span>
            </button>
          ) : (
            <>
              <FeatureArtwork key={artwork} path={artwork} />
              <p className="quiet">No titles in this queue.</p>
            </>
          )}
          {watching.slice(1).map((entry) => row(entry, true))}
        </section>
        <div className="dashboard-index">
          {queues.map(({ id, title, items, href }) => (
            <section key={id} className={`queue-${id}`}>
              <h2>{id === "recent" ? title : <a href={href}>{title}</a>}</h2>
              <div>
                {items.map((entry) => row(entry, id !== "backlog"))}
                {!items.length && (
                  <p className="quiet">
                    {id === "recent"
                      ? "Your archive is empty. Saved titles will appear here."
                      : "No titles in this queue."}
                  </p>
                )}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
