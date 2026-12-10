import { ArrowUpRight, Clock3, Search } from "lucide-react";
import { useRef, useState } from "react";
import type { Entry, Group } from "./archive";
import { Dialog } from "./Dialog";
import { SearchResults } from "./Media";

const shelves = [
  ["Movies", "movies"],
  ["TV Shows", "tv"],
  ["Games", "games"],
] as const;

export function ArchiveSearch({
  entries,
  close,
  open,
  scope,
  recent,
  remember,
}: {
  entries: Entry[];
  close: () => void;
  open: (id: string) => void;
  scope: Group | null;
  recent: readonly string[];
  remember: (term: string) => void;
}) {
  const [term, setTerm] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const heading = scope ? `Find titles · ${scope}` : "Search the archive";

  return (
    <Dialog label={heading} close={close} variant="search-dialog">
      <div className="simple-dialog">
        <h2>{heading}</h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            remember(term);
          }}
        >
          <label className="input-shell search-input">
            <Search size={22} />
            <input
              type="search"
              ref={field}
              data-initial-focus
              aria-label="Search titles"
              placeholder="Title, genre, or year…"
              value={term}
              onChange={(event) => setTerm(event.target.value)}
            />
          </label>
        </form>
        <SearchResults
          entries={entries}
          scope={scope}
          term={term}
          open={(id) => {
            remember(term);
            open(id);
          }}
        />
        {!scope && !term.trim() && (
          <div className="search-access">
            {recent.length > 0 && (
              <section>
                <h3>Recent searches</h3>
                <div className="recent-searches">
                  {recent.map((query) => (
                    <button
                      type="button"
                      className="button secondary"
                      key={query}
                      onClick={() => {
                        field.current?.focus({ preventScroll: true });
                        setTerm(query);
                      }}
                    >
                      <Clock3 size={14} />
                      {query}
                    </button>
                  ))}
                </div>
              </section>
            )}
            <nav aria-label="Browse collections">
              <h3>Browse collections</h3>
              <div className="browse-links">
                {shelves.map(([label, path]) => (
                  <a
                    key={path}
                    href={`#/${path}`}
                    onClick={(event) => {
                      if (location.hash === `#/${path}`) {
                        event.preventDefault();
                        close();
                      }
                    }}
                  >
                    {label}
                    <ArrowUpRight size={15} />
                  </a>
                ))}
              </div>
            </nav>
          </div>
        )}
      </div>
    </Dialog>
  );
}
