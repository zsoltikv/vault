import { flushSync } from "react-dom";
import {
  captureArtwork,
  SharedArtwork,
  type ArtworkOrigin,
} from "./SharedArtwork";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  House,
  Film,
  TvMinimal,
  Gamepad2,
  Settings,
  Search,
  X,
} from "lucide-react";
import type { Entry } from "../../services/database";
import {
  gameCatalogId,
  gameStatuses,
  manualContext,
  parseGameId,
} from "../../services/collection";
import type {
  CollectionEntry,
  ExternalIdentifierRow,
  GameEntry,
  Season,
  TmdbMetadataRow,
} from "../../services/collection";
import type { GameDetails } from "../../services/igdb";
import { SavedGameDetail } from "./IgdbDetailView";
import { MediaArchiveActions } from "./MediaArchiveActions";
import { PosterFrame } from "./PosterFrame";
import { SearchModal } from "./SearchModal";
import { TmdbAttribution } from "./TmdbAttribution";
import { TmdbDetailView } from "./TmdbDetailView";
import { sortManualGames } from "./dashboard";
import { Dashboard } from "./Dashboard";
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
  dashboard: House,
  movie: Film,
  tv: TvMinimal,
  game: Gamepad2,
  settings: Settings,
};
const filters = {
  game: gameStatuses,
  movie: ["Watchlist", "Watched"],
  tv: ["Watchlist", "Watching", "Completed"],
};
function route(): Page {
  const hash = location.hash.slice(1);
  return Object.hasOwn(pages, hash) ? (hash as Page) : "dashboard";
}
function Modal({
  title,
  close,
  children,
  cinematic = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  cinematic?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={cinematic ? "cinematic-detail" : undefined}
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
  gamesByEntry,
  open,
  empty,
  className = "",
}: {
  items: Entry[];
  metadataByEntry: Map<string, TmdbMetadataRow>;
  gamesByEntry: Map<string, GameDetails | undefined>;
  open: (e: Entry, trigger: HTMLButtonElement) => void;
  empty: string;
  className?: string;
}) {
  if (!items.length) return <p className="quiet archive-empty">{empty}</p>;
  return (
    <div className={`media-grid ${className}`.trim()}>
      {items.map((e) => {
        const Icon = icons[e.kind];
        const meta = metadataByEntry.get(e.id);
        const game = gamesByEntry.get(e.id);
        const year = (game?.releasedAt ?? meta?.release_date)?.slice(0, 4);
        if (meta || e.kind === "game") {
          return (
            <button
              key={e.id}
              className={"media-tile media-tile-poster " + e.kind}
              data-artwork-role="poster"
              onClick={(event) => open(e, event.currentTarget)}
            >
              <div className="media-tile-art">
                <PosterFrame
                  key={game?.cover ?? meta?.poster_path ?? ""}
                  path={game?.cover ?? meta?.poster_path ?? null}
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
            className={"media-tile " + e.kind}
            onClick={(event) => open(e, event.currentTarget)}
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
type Props = {
  entries: CollectionEntry[];
  seasons: Season[];
  metadata: TmdbMetadataRow[];
  gameMetadata: Map<number, GameDetails> | null;
  externalMappings: ExternalIdentifierRow[];
  refreshArchive: (requireOwner?: boolean) => Promise<void>;
  signOut: () => void;
  actionError: boolean;
};
export function Archive({
  entries: collectionEntries,
  seasons,
  metadata,
  gameMetadata,
  externalMappings,
  refreshArchive,
  signOut,
  actionError,
}: Props) {
  const entries = useMemo(
    () =>
      collectionEntries.filter(
        (entry) =>
          entry.kind !== "game" || entry.collection_context === manualContext,
      ),
    [collectionEntries],
  );
  const [page, setPage] = useState<Page>(route),
    [filter, setFilter] = useState("All"),
    [sort, setSort] = useState("Recent"),
    [search, setSearch] = useState(false),
    [searchSession, setSearchSession] = useState(0),
    [detail, setDetail] = useState<{
      id: string;
      artwork: ArtworkOrigin | null;
    } | null>(null);
  const closing = useRef(false);
  const searchTrigger = useRef<HTMLButtonElement | null>(null);
  const dialogReturn = useRef<{
    trigger: HTMLButtonElement;
    fallback: HTMLElement | null;
    x: number;
    y: number;
  } | null>(null);
  const activeDetail = detail
    ? (entries.find((e) => e.id === detail.id) ?? null)
    : null;
  const hasTmdbDetails =
    !!activeDetail &&
    activeDetail.kind !== "game" &&
    activeDetail.primary_provider === "tmdb" &&
    /^\d+$/.test(activeDetail.primary_external_id);
  const metadataByEntry = new Map(metadata.map((m) => [m.entry_id, m]));
  const gameAliases = new Map<string, number>();
  const savedGames = new Map<
    number,
    { entry: GameEntry; details: GameDetails | undefined }
  >();
  const gamesByEntry = new Map<string, GameDetails | undefined>();
  for (const alias of externalMappings) {
    if (alias.kind !== "game" || alias.provider !== "igdb") continue;
    const id = parseGameId(alias.external_id);
    if (id !== null && !gameAliases.has(alias.entry_id))
      gameAliases.set(alias.entry_id, id);
  }
  for (const entry of entries) {
    if (entry.kind !== "game") continue;
    const id = gameCatalogId(entry) ?? gameAliases.get(entry.id);
    if (id === undefined) continue;
    const details = gameMetadata?.get(id);
    savedGames.set(id, { entry, details });
    gamesByEntry.set(entry.id, details);
  }
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    function navigate() {
      setPage(route());
      setFilter("All");
      setSearch(history.state?.vaultSearch === true);
      closing.current = false;
      dialogReturn.current = null;
      const id: unknown = history.state?.vaultArtworkDetail;
      setDetail(typeof id === "string" ? { id, artwork: null } : null);
      main.current?.focus();
      window.scrollTo(0, 0);
    }
    function restore(event: PopStateEvent) {
      closing.current = false;
      if (route() !== page) return;
      setSearch(event.state?.vaultSearch === true);
      const id: unknown = event.state?.vaultArtworkDetail;
      setDetail(typeof id === "string" ? { id, artwork: null } : null);
    }
    window.addEventListener("hashchange", navigate);
    window.addEventListener("popstate", restore);
    return () => {
      window.removeEventListener("hashchange", navigate);
      window.removeEventListener("popstate", restore);
    };
  }, [page]);
  useEffect(() => {
    if (activeDetail || !dialogReturn.current) return;
    const { trigger, fallback, x, y } = dialogReturn.current;
    dialogReturn.current = null;
    (trigger.isConnected ? trigger : (fallback ?? main.current))?.focus({
      preventScroll: true,
    });
    window.scrollTo({ left: x, top: y, behavior: "instant" });
  }, [activeDetail]);
  function openSearch(trigger: HTMLButtonElement) {
    if (history.state?.vaultSearch) return;
    history.pushState({ vaultSearch: true }, "");
    searchTrigger.current = trigger;
    // Keep showModal and input focus in the original tap on iOS.
    flushSync(() => {
      setSearchSession((session) => session + 1);
      setSearch(true);
    });
  }
  function closeSearch() {
    if (closing.current) return;
    if (history.state?.vaultSearch) {
      closing.current = true;
      history.go(history.state.vaultCatalogDetail ? -2 : -1);
    } else setSearch(false);
  }

  function open(entry: Entry, trigger?: HTMLButtonElement) {
    if (trigger) {
      // Keep the existing hash route and the gallery mounted behind the dialog.
      const state = { ...history.state, vaultArtworkDetail: entry.id };
      if (history.state?.vaultArtworkDetail) history.replaceState(state, "");
      else history.pushState(state, "");
      dialogReturn.current = {
        trigger,
        fallback:
          trigger.closest("dialog")?.querySelector("input[type=search]") ??
          null,
        x: window.scrollX,
        y: window.scrollY,
      };
    }
    setDetail({
      id: entry.id,
      artwork: trigger ? captureArtwork(trigger) : null,
    });
  }
  function closeDetail(id: string) {
    // An async removal for a previous title must not dismiss a newer title.
    if (history.state?.vaultArtworkDetail === id) {
      if (closing.current) return;
      closing.current = true;
      history.back();
    } else setDetail((current) => (current?.id === id ? null : current));
  }
  const nav = (Object.keys(pages) as Page[]).map((key) => {
    const Icon = icons[key];
    return (
      <a
        key={key}
        href={"#" + key}
        aria-current={page === key ? "page" : undefined}
      >
        <Icon size={21} aria-hidden="true" />
        {pages[key]}
      </a>
    );
  });
  const collections = page in filters ? (page as keyof typeof filters) : null;
  const matches = entries.filter(
    (e) => e.kind === collections && (filter === "All" || e.status === filter),
  );
  if (collections === "game") sortManualGames(matches, sort, gamesByEntry);
  else if (sort === "Title")
    matches.sort((a, b) => a.title.localeCompare(b.title));
  const grid = (items: Entry[], empty: string, className = "") => (
    <MediaGrid
      items={items}
      metadataByEntry={metadataByEntry}
      gamesByEntry={gamesByEntry}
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
      <header
        className={
          page === "dashboard"
            ? "archive-header on-dashboard"
            : "archive-header"
        }
      >
        <nav className="archive-nav" aria-label="Archive">
          {nav}
        </nav>
        <button
          className="global-search"
          onClick={(event) => openSearch(event.currentTarget)}
        >
          <Search size={20} aria-hidden="true" /> Search collection
        </button>
      </header>
      <main id="content" ref={main} tabIndex={-1}>
        <article key={page}>
          {page === "dashboard" ? (
            <Dashboard
              entries={entries}
              metadata={metadata}
              gamesByEntry={gamesByEntry}
              open={open}
              openSearch={openSearch}
            />
          ) : collections ? (
            <>
              <p className="archive-label">
                {page === "game" ? "My Collection" : "Personal collection"}
              </p>
              <h1>{pages[page]}</h1>
              <div
                className={
                  page === "game" ? "controls game-controls" : "controls"
                }
                role="group"
                aria-label="Filter and sort titles"
              >
                <div role="group" aria-label="Filter titles">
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
                  value={
                    page !== "game" && sort === "Release date" ? "Recent" : sort
                  }
                  onChange={(e) => setSort(e.target.value)}
                >
                  <option>Recent</option>
                  <option>Title</option>
                  {page === "game" && <option>Release date</option>}
                </select>
              </div>
              {page === "game" && gameMetadata === null && (
                <p className="tmdb-state error" role="alert">
                  Saved game artwork and details could not be loaded.
                </p>
              )}
              {grid(
                matches,
                page === "game" && filter === "All"
                  ? "No games in My Collection yet. Search IGDB to add a game."
                  : "No titles in this view.",
              )}
            </>
          ) : (
            <>
              <p className="archive-label">Account</p>
              <h1>Settings</h1>
              <section className="settings-section">
                <h2>Private archive</h2>
                <p>
                  Signed in with GitHub. Collection data is stored in Supabase.
                </p>
                <button onClick={signOut}>Sign out</button>
                {actionError && <p role="alert">Sign-out failed. Try again.</p>}
              </section>
              <section className="settings-section">
                <h2>Integrations</h2>
                <p>
                  TMDB and IGDB catalogs are connected. Steam and Xbox are not
                  connected.
                </p>
              </section>
              <section className="settings-section">
                <h2>About &amp; Credits</h2>
                <TmdbAttribution />
              </section>
            </>
          )}
        </article>
      </main>
      {(search || searchSession > 0) && (
        <SearchModal
          key={searchSession}
          active={search}
          trigger={searchTrigger.current}
          entries={entries}
          savedGames={savedGames}
          seasons={seasons}
          externalMappings={externalMappings}
          onRefreshArchive={refreshArchive}
          onClose={closeSearch}
          onOpenLocal={open}
        />
      )}
      {activeDetail && (
        <Modal
          key={activeDetail.id}
          title={activeDetail.title}
          cinematic
          close={() => closeDetail(activeDetail.id)}
        >
          {activeDetail.kind !== "game" &&
            detail?.artwork &&
            detail.artwork.role !== "preview" &&
            !hasTmdbDetails && <SharedArtwork origin={detail.artwork} />}
          {activeDetail.kind !== "game" && !hasTmdbDetails && (
            <>
              <p className="archive-label">{pages[activeDetail.kind]}</p>
              <p>{activeDetail.status}</p>
            </>
          )}
          {activeDetail.kind === "game" && (
            <SavedGameDetail
              entry={activeDetail}
              details={gamesByEntry.get(activeDetail.id)}
              openingArtwork={detail?.artwork ?? null}
              onRefreshArchive={refreshArchive}
              onRemoved={() => closeDetail(activeDetail.id)}
            />
          )}
          {activeDetail.kind !== "game" && hasTmdbDetails ? (
            <TmdbDetailView
              kind={activeDetail.kind}
              id={Number(activeDetail.primary_external_id)}
              initialTitle={activeDetail.title}
              openingArtwork={detail?.artwork ?? null}
              entries={entries}
              seasons={seasons}
              externalMappings={externalMappings}
              onRefreshArchive={refreshArchive}
              onRemoved={() => closeDetail(activeDetail.id)}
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
                onRemoved={() => closeDetail(activeDetail.id)}
              />
            </>
          ) : null}
        </Modal>
      )}
    </div>
  );
}
