import { VaultMark } from "../launch/VaultMark";
import { useOpening } from "../launch/Opening";
import { PushSettings } from "../notifications/PushSettings";
import { BackupSettings } from "../backup/BackupSettings";
import { flushSync } from "react-dom";
import {
  captureArtwork,
  SharedArtwork,
  type ArtworkOrigin,
} from "./SharedArtwork";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  House,
  Film,
  TvMinimal,
  Gamepad2,
  Settings,
  Search,
} from "lucide-react";
import type { Entry } from "../../services/database";
import {
  gameCatalogId,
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
import { SearchModal } from "./SearchModal";
import { TmdbAttribution } from "./TmdbAttribution";
import { TmdbDetailView } from "./TmdbDetailView";
import { SteamCollection } from "../steam/SteamCollection";
import { ArchiveDialog } from "./ArchiveDialog";
import { Dashboard } from "./Dashboard";
import { CollectionShelf, type ArchiveDensity } from "./CollectionShelf";
import { MemoryCore, useCoreMotion } from "../memory-core/MemoryCore";
import type { SearchCategory } from "./tmdbCatalog";
const pages = {
  dashboard: "Overview",
  movie: "Movies",
  tv: "TV Shows",
  game: "Games",
  settings: "Settings",
} as const;
type Page = keyof typeof pages | "steam" | "perfect";
const icons = {
  dashboard: House,
  movie: Film,
  tv: TvMinimal,
  game: Gamepad2,
  settings: Settings,
};
function route(): Page {
  const hash = location.hash.slice(1).split("/")[0] ?? "";
  return hash === "steam" || hash === "perfect" || Object.hasOwn(pages, hash)
    ? (hash as Page)
    : "dashboard";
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
  const opening = useOpening();
  const [page, setPage] = useState<Page>(route),
    [density, setDensity] = useState<ArchiveDensity>("gallery"),
    [sort, setSort] = useState("Title"),
    [search, setSearch] = useState(false),
    [searchCategory, setSearchCategory] = useState<SearchCategory>("all"),
    [searchSession, setSearchSession] = useState(0),
    [detail, setDetail] = useState<{
      id: string;
      artwork: ArtworkOrigin | null;
    } | null>(null);
  const closing = useRef(false);
  const mastSearch = useRef<HTMLButtonElement>(null);
  const { paused, setPaused } = useCoreMotion();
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
  useEffect(() => {
    function deepLink() {
      const id = location.hash.match(/^#game\/([0-9a-f-]{36})$/)?.[1];
      if (
        id &&
        entries.some((entry) => entry.kind === "game" && entry.id === id)
      ) {
        history.replaceState(null, "", "#game");
        history.pushState({ vaultArtworkDetail: id }, "", "#game");
        setDetail({ id, artwork: null });
      }
    }
    deepLink();
    window.addEventListener("hashchange", deepLink);
    return () => window.removeEventListener("hashchange", deepLink);
  }, [entries]);
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    function navigate() {
      setPage(route());
      setSearch(history.state?.vaultSearch === true);
      closing.current = false;
      dialogReturn.current = null;
      const id: unknown = history.state?.vaultArtworkDetail;
      setDetail(typeof id === "string" ? { id, artwork: null } : null);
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
    // Let a departing modal release the top layer before focusing the new page.
    if (opening) return;
    if (
      !history.state?.vaultSearch &&
      !history.state?.vaultArtworkDetail &&
      !history.state?.vaultSteamAppId
    ) {
      main.current?.focus({ preventScroll: true });
    }
  }, [page, opening]);
  useEffect(() => {
    if (activeDetail || !dialogReturn.current) return;
    const { trigger, fallback, x, y } = dialogReturn.current;
    dialogReturn.current = null;
    (trigger.isConnected ? trigger : (fallback ?? main.current))?.focus({
      preventScroll: true,
    });
    window.scrollTo({ left: x, top: y, behavior: "instant" });
  }, [activeDetail]);
  function openSearch(
    trigger: HTMLButtonElement,
    category: SearchCategory = "all",
  ) {
    if (history.state?.vaultSearch) return;
    history.pushState({ vaultSearch: true }, "");
    searchTrigger.current = trigger;
    // Keep showModal and input focus in the original tap on iOS.
    flushSync(() => {
      setSearchCategory(category);
      setSearchSession((session) => session + 1);
      setSearch(true);
    });
  }
  useEffect(() => {
    if (opening) return;
    function shortcut(event: KeyboardEvent) {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== "k" ||
        document.querySelector("dialog[open]")
      )
        return;
      const trigger =
        (page === "dashboard" &&
          document.querySelector<HTMLButtonElement>(".dashboard-search")) ||
        mastSearch.current;
      if (!trigger) return;
      event.preventDefault();
      trigger.click();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [page, opening]);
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
  const nav = (Object.keys(pages) as (keyof typeof pages)[]).map((key) => {
    const Icon = icons[key];
    return (
      <a
        key={key}
        href={"#" + key}
        aria-current={
          page === key ||
          ((page === "steam" || page === "perfect") && key === "game")
            ? "page"
            : undefined
        }
      >
        <Icon size={21} aria-hidden="true" />
        {pages[key]}
      </a>
    );
  });
  const collection =
    page === "movie" || page === "tv" || page === "game" ? page : null;
  return (
    <div
      className="workspace vault-layout"
      data-collection-motion={paused ? "paused" : undefined}
    >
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
      <header className="archive-header">
        <a className="archive-brand" href="#dashboard" aria-label="VAULT home">
          <svg
            aria-hidden="true"
            width="28"
            height="28"
            viewBox="0 0 14 14"
            fill="currentColor"
          >
            <VaultMark />
          </svg>{" "}
          VAULT <span className="brand-sub">The Living Archive</span>
        </a>
        <nav className="archive-nav" aria-label="Archive">
          {nav}
        </nav>
        <button
          className="global-search"
          ref={mastSearch}
          aria-label={
            page === "dashboard" ? "Open global search" : "Search collection"
          }
          aria-keyshortcuts="Control+k Meta+k"
          onClick={(event) => openSearch(event.currentTarget)}
        >
          <Search size={18} aria-hidden="true" />
          <span>Search</span>
          {page !== "dashboard" && <kbd aria-hidden="true">Ctrl / ⌘ K</kbd>}
        </button>
      </header>
      <main id="content" ref={main} tabIndex={-1}>
        <article key={page}>
          {page === "dashboard" ? (
            <Dashboard
              entries={entries}
              metadata={metadata}
              seasons={seasons}
              gamesByEntry={gamesByEntry}
              open={open}
              openSearch={openSearch}
            />
          ) : page === "steam" || page === "perfect" ? (
            <SteamCollection perfectOnly={page === "perfect"} />
          ) : collection ? (
            <CollectionShelf
              kind={collection}
              entries={entries}
              density={density}
              setDensity={setDensity}
              sort={sort}
              setSort={setSort}
              metadata={metadataByEntry}
              games={gamesByEntry}
              gameMetadataUnavailable={gameMetadata === null}
              open={open}
              find={(trigger) => openSearch(trigger, collection)}
            />
          ) : (
            <div className="collection settings">
              <header className="collection-heading core-heading">
                <MemoryCore variant="settings" />
                <p className="archive-label">Settings</p>
                <h1>
                  Archive <em>Control.</em>
                </h1>
              </header>
              <section className="settings-section">
                <h2>Private archive</h2>
                <p>
                  Signed in with GitHub. Collection data is stored in Supabase.
                </p>
                <button onClick={signOut}>Sign out</button>
                {actionError && <p role="alert">Sign-out failed. Try again.</p>}
              </section>
              <section className="settings-section">
                <h2>Appearance</h2>
                <label className="motion-setting">
                  <input
                    type="checkbox"
                    checked={!paused}
                    onChange={(event) => setPaused(!event.target.checked)}
                  />
                  Animate the Memory Core
                </label>
                <p>System reduced motion always takes precedence.</p>
              </section>
              <BackupSettings refreshArchive={refreshArchive} />
              <PushSettings />
              <section className="settings-section">
                <h2>About &amp; Credits</h2>
                <p>
                  TMDB and IGDB catalogs are connected. View the{" "}
                  <a href="#steam">Steam Collection</a>.
                </p>
                <TmdbAttribution />
              </section>
            </div>
          )}
        </article>
      </main>
      <footer className="archive-footer mono">
        VAULT / The Living Archive
      </footer>
      {(search || searchSession > 0) && (
        <SearchModal
          key={searchSession}
          active={search}
          initialCategory={searchCategory}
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
        <ArchiveDialog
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
        </ArchiveDialog>
      )}
    </div>
  );
}
