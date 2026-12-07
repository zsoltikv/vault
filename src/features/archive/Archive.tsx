import { followPointer, resetPointer } from "./motion";
import { flushSync } from "react-dom";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Aperture,
  Film,
  TvMinimal,
  Gamepad2,
  Settings,
  Search,
  X,
  ArrowUpRight,
  Layers3,
  ChevronRight,
} from "lucide-react";
import type { Entry } from "../../services/database";
import type {
  ExternalIdentifierRow,
  Season,
  TmdbMetadataRow,
} from "../../services/collection";
import { imageUrl } from "../../services/tmdb";
import { MediaArchiveActions } from "./MediaArchiveActions";
import { PosterFrame } from "./PosterFrame";
import { SearchModal } from "./SearchModal";
import { TmdbAttribution } from "./TmdbAttribution";
import { TmdbDetailView } from "./TmdbDetailView";
import { selectDashboardBackdrop } from "./dashboard";
import "../../styles/archive.css";
const pages = {
  dashboard: "Dashboard",
  movie: "Movies",
  tv: "TV Shows",
  game: "Games",
  settings: "Settings",
} as const;
type Page = keyof typeof pages;
const icons = {
  dashboard: Aperture,
  movie: Film,
  tv: TvMinimal,
  game: Gamepad2,
  settings: Settings,
};
const filters = {
  movie: ["Watchlist", "Watched"],
  tv: ["Watchlist", "Watching", "Completed"],
  game: ["Wishlist", "Backlog", "Playing", "Completed"],
};
const kinds = ["movie", "tv", "game"] as const;
function route(): Page {
  const hash = location.hash.slice(1);
  return Object.hasOwn(pages, hash) ? (hash as Page) : "dashboard";
}
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onKeyDownCapture={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button aria-label="Close dialog" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
function MediaGrid({
  items,
  metadataByEntry,
  open,
  empty,
  className = "",
}: {
  items: Entry[];
  metadataByEntry: Map<string, TmdbMetadataRow>;
  open: (e: Entry) => void;
  empty: string;
  className?: string;
}) {
  if (!items.length) return <p className="quiet">{empty}</p>;
  return (
    <div className={`media-grid ${className}`.trim()}>
      {items.map((e) => {
        const Icon = icons[e.kind];
        const meta = metadataByEntry.get(e.id);
        const year = meta?.release_date?.slice(0, 4);
        if (meta && e.kind !== "game") {
          return (
            <button
              key={e.id}
              onPointerMove={followPointer}
              onPointerLeave={resetPointer}
              className={"media-tile media-tile-poster " + e.kind}
              onClick={() => open(e)}
            >
              <div className="media-tile-art">
                <PosterFrame
                  path={meta.poster_path}
                  title={e.title}
                  kind={e.kind}
                  size="w500"
                />
              </div>
              <div className="media-tile-body">
                <strong>{e.title}</strong>
                <span>
                  {e.status}
                  {year ? ` · ${year}` : ""}
                </span>
              </div>
            </button>
          );
        }
        return (
          <button
            key={e.id}
            onPointerMove={followPointer}
            onPointerLeave={resetPointer}
            className={"media-tile " + e.kind}
            onClick={() => open(e)}
          >
            <Icon />
            <strong>{e.title}</strong>
            <span>{e.status}</span>
          </button>
        );
      })}
    </div>
  );
}
function DashboardHero({ backdropPath }: { backdropPath: string | null }) {
  const [failed, setFailed] = useState(false);
  const backdropUrl = failed ? null : imageUrl(backdropPath, "w780");

  return (
    <div className="panorama">
      {backdropUrl && (
        <img
          className="panorama-artwork"
          src={backdropUrl}
          alt=""
          aria-hidden="true"
          loading="eager"
          fetchPriority="high"
          decoding="async"
          onError={() => setFailed(true)}
        />
      )}
      <div className="dust" />
      <div className="panorama-content">
        <p className="archive-label">Private collection</p>
        <h1>
          Your media.
          <br />
          <em>Your universe.</em>
        </h1>
        <a
          href="#movie"
          onPointerMove={followPointer}
          onPointerLeave={resetPointer}
        >
          Browse movies <ArrowUpRight size={16} />
        </a>
      </div>
    </div>
  );
}
function Count({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    let id = 0;
    function frame(now: number) {
      const t = Math.min(1, (now - start) / 450);
      setShown(Math.round(value * t));
      if (t < 1) id = requestAnimationFrame(frame);
    }
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }, [value]);
  return (
    <>
      <b aria-hidden="true">{shown}</b>
      <span className="sr-only">{value}</span>
    </>
  );
}
type Props = {
  entries: Entry[];
  seasons: Season[];
  metadata: TmdbMetadataRow[];
  externalMappings: ExternalIdentifierRow[];
  refreshArchive: () => Promise<void>;
  signOut: () => void;
  actionError: boolean;
};
export function Archive({
  entries,
  seasons,
  metadata,
  externalMappings,
  refreshArchive,
  signOut,
  actionError,
}: Props) {
  const [page, setPage] = useState<Page>(route),
    [filter, setFilter] = useState("All"),
    [sort, setSort] = useState("Recent"),
    [search, setSearch] = useState(false),
    [detail, open] = useState<Entry | null>(null);
  const activeDetail = detail
    ? (entries.find((e) => e.id === detail.id) ?? null)
    : null;
  const metadataByEntry = new Map(metadata.map((m) => [m.entry_id, m]));
  const dashboardBackdrop = selectDashboardBackdrop(entries, metadata);
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    function navigate() {
      setPage(route());
      setFilter("All");
      setSearch(false);
      open(null);
      main.current?.focus();
      window.scrollTo(0, 0);
    }
    function change() {
      if (
        document.startViewTransition &&
        matchMedia("(prefers-reduced-motion:no-preference)").matches
      ) {
        document.startViewTransition(() => flushSync(navigate));
      } else navigate();
    }
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  const nav = (Object.keys(pages) as Page[]).map((key) => {
    const Icon = icons[key];
    return (
      <a
        key={key}
        href={"#" + key}
        aria-current={page === key ? "page" : undefined}
      >
        <Icon size={19} />
        {pages[key]}
      </a>
    );
  });
  const collections = page !== "dashboard" && page !== "settings" ? page : null;
  const matches = entries.filter(
    (e) => e.kind === collections && (filter === "All" || e.status === filter),
  );
  if (sort === "Title") matches.sort((a, b) => a.title.localeCompare(b.title));
  const grid = (items: Entry[], empty: string, className = "") => (
    <MediaGrid
      items={items}
      metadataByEntry={metadataByEntry}
      open={open}
      empty={empty}
      className={className}
    />
  );
  return (
    <div className="workspace">
      <a
        href="#content"
        className="skip"
        onClick={(e) => {
          e.preventDefault();
          main.current?.focus();
        }}
      >
        Skip to content
      </a>
      <aside>
        <a className="wordmark" href="#dashboard">
          <img alt="" src={import.meta.env.BASE_URL + "mark.svg"} />
          VAULT
        </a>
        <nav aria-label="Archive">{nav}</nav>
        <small>PERSONAL ARCHIVE</small>
      </aside>
      <main id="content" ref={main} tabIndex={-1}>
        <header className="toolbar">
          <span>
            VAULT <ChevronRight size={14} /> {pages[page]}
          </span>
          <div>
            <button
              title="Search collection"
              onClick={() => {
                setSearch(true);
              }}
            >
              <Search size={17} /> Search
            </button>
            <a
              title="Account settings"
              aria-label="Account settings"
              href="#settings"
            >
              <Settings size={19} />
            </a>
          </div>
        </header>
        <article key={page}>
          {page === "dashboard" ? (
            <>
              <DashboardHero
                key={dashboardBackdrop?.backdrop_path ?? "original-panorama"}
                backdropPath={dashboardBackdrop?.backdrop_path ?? null}
              />
              <div className="metrics">
                {kinds.map((k) => {
                  const Icon = icons[k];
                  return (
                    <a href={"#" + k} key={k}>
                      <Icon />
                      <Count
                        value={entries.filter((e) => e.kind === k).length}
                      />
                      <span>{pages[k]}</span>
                    </a>
                  );
                })}
              </div>
              <section>
                <h2>Recently added</h2>
                {grid(
                  entries.slice(0, 6),
                  "Your archive is empty. Saved titles will appear here.",
                )}
              </section>
              <div className="queues">
                {[
                  {
                    id: "watching",
                    title: "Currently watching",
                    href: "#tv",
                    items: entries.filter(
                      (entry) =>
                        entry.kind === "tv" && entry.status === "Watching",
                    ),
                  },
                  {
                    id: "playing",
                    title: "Currently playing",
                    href: "#game",
                    items: entries.filter(
                      (entry) =>
                        entry.kind === "game" && entry.status === "Playing",
                    ),
                  },
                  {
                    id: "watchlist",
                    title: "Watchlist",
                    href: "#movie",
                    items: entries.filter(
                      (entry) =>
                        entry.kind !== "game" && entry.status === "Watchlist",
                    ),
                  },
                  {
                    id: "backlog",
                    title: "Game backlog",
                    href: "#game",
                    items: entries.filter(
                      (entry) =>
                        entry.kind === "game" && entry.status === "Backlog",
                    ),
                  },
                ].map((queue) => (
                  <section className={`queue-${queue.id}`} key={queue.id}>
                    <h3>
                      <a href={queue.href}>
                        {queue.title} <ArrowUpRight size={14} />
                      </a>
                    </h3>
                    {grid(
                      queue.items,
                      "No titles in this queue.",
                      "queue-grid",
                    )}
                  </section>
                ))}
              </div>
            </>
          ) : collections ? (
            <>
              <p className="archive-label">Personal collection</p>
              <h1>{pages[page]}</h1>
              <div className="controls">
                <div>
                  {["All", ...filters[collections]].map((s) => (
                    <button
                      key={s}
                      aria-pressed={filter === s}
                      onClick={() => setFilter(s)}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <select
                  aria-label="Sort titles"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                >
                  <option>Recent</option>
                  <option>Title</option>
                </select>
              </div>
              {grid(matches, "No titles in this view.")}
            </>
          ) : (
            <>
              <p className="archive-label">Account</p>
              <h1>Settings</h1>
              <section>
                <h2>Private archive</h2>
                <p>
                  Signed in with GitHub. Collection data is stored in Supabase.
                </p>
                <button onClick={signOut}>Sign out</button>
                {actionError && <p role="alert">Sign-out failed. Try again.</p>}
              </section>
              <section>
                <h2>Integrations</h2>
                <p>
                  TMDB catalog search and details are connected. IGDB, Steam and
                  Xbox are not connected.
                </p>
              </section>
              <section>
                <h2>About &amp; Credits</h2>
                <TmdbAttribution />
              </section>
            </>
          )}
          {(page === "dashboard" || page === "game") && (
            <section className="steam">
              <Layers3 />
              <div>
                <h3>Steam statistics</h3>
                <p>
                  Not connected · Playtime, achievements and rarity are
                  unavailable.
                </p>
              </div>
            </section>
          )}
        </article>
      </main>
      {search && !activeDetail && (
        <SearchModal
          entries={entries}
          seasons={seasons}
          externalMappings={externalMappings}
          onRefreshArchive={refreshArchive}
          onClose={() => setSearch(false)}
          onOpenLocal={(entry) => open(entry)}
        />
      )}
      {activeDetail && (
        <Modal title={activeDetail.title} close={() => open(null)}>
          <p className="archive-label">{pages[activeDetail.kind]}</p>
          <p>{activeDetail.status}</p>
          {activeDetail.kind === "game" && (
            <p>
              Steam playtime, achievements, rarity and perfect-game data are
              unavailable.
            </p>
          )}
          {activeDetail.kind !== "game" &&
          activeDetail.primary_provider === "tmdb" &&
          /^\d+$/.test(activeDetail.primary_external_id) ? (
            <TmdbDetailView
              kind={activeDetail.kind}
              id={Number(activeDetail.primary_external_id)}
              initialTitle={activeDetail.title}
              entries={entries}
              seasons={seasons}
              externalMappings={externalMappings}
              onRefreshArchive={refreshArchive}
              onRemoved={() => open(null)}
            />
          ) : activeDetail.kind !== "game" ? (
            <>
              {activeDetail.kind === "tv" && (
                <section>
                  <h3>Season progress</h3>
                  {seasons
                    .filter((s) => s.entry_id === activeDetail.id)
                    .map((s) => (
                      <p key={s.season_number}>
                        {s.season_number === 0
                          ? "Specials"
                          : `Season ${s.season_number}`}{" "}
                        · {s.watched ? "Watched" : "Not watched"}
                      </p>
                    ))}
                  {!seasons.some((s) => s.entry_id === activeDetail.id) && (
                    <p>No seasons recorded.</p>
                  )}
                </section>
              )}
              <MediaArchiveActions
                entry={activeDetail}
                onRefreshArchive={refreshArchive}
                onRemoved={() => open(null)}
              />
            </>
          ) : null}
        </Modal>
      )}
    </div>
  );
}
