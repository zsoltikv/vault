import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { isPerfect } from "./archive";
import type { Entry } from "./archive";
import { MediaTile, SearchTrigger } from "./Media";

export function Overview({
  entries,
  open,
  search,
  art,
}: {
  entries: Entry[];
  open: (id: string) => void;
  search: () => void;
  art: ReactNode;
}) {
  const watching = entries.filter(
    (entry) =>
      entry.saved && entry.group === "TV Shows" && entry.status === "Watching",
  );
  const addedMovies =
    entries.filter((entry) => entry.saved && entry.group === "Movies").length -
    4;
  const addedShows =
    entries.filter((entry) => entry.saved && entry.group === "TV Shows")
      .length - 4;
  const metrics = [
    [213 + addedMovies, "Movies", "movies"],
    [51 + addedShows, "TV Shows", "tv"],
    [88, "Steam Games", "steam"],
    [
      String(entries.filter(isPerfect).length).padStart(2, "0"),
      "Perfect Games",
      "perfect",
    ],
  ] as const;

  return (
    <div className="overview">
      <section className="overview-hero" aria-label="The Memory Core">
        <div className="hero-heading">
          <h1>
            Everything
            <br />
            leaves a <em>trace.</em>
          </h1>
          <p className="eyebrow">The Living Archive</p>
        </div>
        {art}
        <div className="hero-search">
          <SearchTrigger open={search} />
        </div>
      </section>
      <nav className="metrics" aria-label="Illustrative collection totals">
        {metrics.map(([total, label, route]) => (
          <a href={`#/${route}`} key={route}>
            <span className="metric-number">{total}</span>
            <span className="metric-label">{label}</span>
            <ArrowRight size={16} />
          </a>
        ))}
      </nav>
      <section className="watching">
        <header className="section-heading">
          <h2>Currently Watching</h2>
          <a href="#/tv">
            View TV Shows <ArrowRight size={15} />
          </a>
        </header>
        {watching.length ? (
          <div className="watch-rail">
            {watching.map((entry) => (
              <MediaTile key={entry.id} entry={entry} open={open} rail eager />
            ))}
          </div>
        ) : (
          <p className="empty-state">No series are marked Watching.</p>
        )}
      </section>
    </div>
  );
}
