import { ReleaseWatch } from "../notifications/ReleaseWatch";
import { useCollectionEntrance } from "../archive/useCollectionEntrance";
import {
  formatAchievementPercent,
  formatDuration,
} from "../archive/archiveFormat";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Medal, Trophy } from "lucide-react";
import { loadSteamCollection, saveSteamStatus } from "../../services/steam";
import {
  isCurrentAchievementSnapshot,
  steamStatuses,
  type SteamAchievementSummary,
  type SteamLibraryRow,
  type SteamStatus,
} from "../../services/steamRows";
import { gameImageUrl, type GameDetails } from "../../services/igdb";
import { ArchiveDialog } from "../archive/ArchiveDialog";
import { SteamSyncPanel } from "./SteamSyncPanel";
import {
  steamShelf,
  steamSorts,
  steamTitle,
  type SteamSort,
} from "./steamShelf";
import { SteamGameDetail } from "./SteamGameDetail";
import { PosterFrame } from "../archive/PosterFrame";
import { MemoryCore } from "../memory-core/MemoryCore";
import { GameCollections } from "./GameCollections";

type Collection = Awaited<ReturnType<typeof loadSteamCollection>>;

export function SteamCollection({ perfectOnly }: { perfectOnly: boolean }) {
  const [attempt, retry] = useState(0);
  const [view, setView] = useState<Collection | "error" | null>(null);
  const [refreshError, setRefreshError] = useState(false);
  const writesDuringLoad = useRef(new Map<number, SteamStatus>());
  useEffect(() => {
    const controller = new AbortController();
    writesDuringLoad.current.clear();
    loadSteamCollection(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setView({
            ...data,
            library: data.library.map((game) => {
              const status = writesDuringLoad.current.get(game.app_id);
              return status === undefined ? game : { ...game, status };
            }),
          });
          setRefreshError(false);
        }
      },
      () => {
        if (!controller.signal.aborted) {
          setView((current) => current ?? "error");
          setRefreshError(true);
        }
      },
    );
    return () => controller.abort();
  }, [attempt]);

  const synchronization =
    view && view !== "error" ? (
      <details className="steam-sync-disclosure">
        <summary>Steam synchronization</summary>
        <SteamSyncPanel
          data={view}
          onRefresh={() => retry((value) => value + 1)}
        />
      </details>
    ) : null;

  return (
    <div className="collection steam-collection">
      <header className="collection-heading core-heading">
        <MemoryCore variant="games" />
        <p className="archive-label">
          {perfectOnly ? "Steam · Achievement archive" : "Games"}
        </p>
        <h1>
          {perfectOnly ? (
            <>
              Perfect <em>Games.</em>
            </>
          ) : (
            <>
              Steam <em>Collection.</em>
            </>
          )}
        </h1>
      </header>
      <GameCollections current={perfectOnly ? "perfect" : "steam"} />
      {view === null ? (
        <p role="status">Loading Steam collection…</p>
      ) : view === "error" ? (
        <>
          <p role="alert">Could not load the Steam collection.</p>
          <button
            onClick={() => {
              setView(null);
              retry(attempt + 1);
            }}
          >
            Try again
          </button>
        </>
      ) : (
        <>
          {!perfectOnly && synchronization}
          {refreshError && (
            <p role="alert">
              Could not refresh the collection. Showing saved results.{" "}
              <button onClick={() => retry((value) => value + 1)}>
                Retry collection load
              </button>
            </p>
          )}
          <SteamLibrary
            data={view}
            perfectOnly={perfectOnly}
            onStatus={(id, status) => {
              writesDuringLoad.current.set(id, status);
              setView((current) =>
                current && current !== "error"
                  ? {
                      ...current,
                      library: current.library.map((game) =>
                        game.app_id === id ? { ...game, status } : game,
                      ),
                    }
                  : current,
              );
            }}
          />
          {perfectOnly && synchronization}
        </>
      )}
    </div>
  );
}

export function steamDetailAppId(state: unknown): number | null {
  if (
    typeof state !== "object" ||
    state === null ||
    !("vaultSteamAppId" in state)
  )
    return null;
  const id = state.vaultSteamAppId;
  return typeof id === "number" &&
    Number.isInteger(id) &&
    id > 0 &&
    id <= 4294967295
    ? id
    : null;
}

function readDetailAppId() {
  return typeof window === "undefined"
    ? null
    : steamDetailAppId(window.history.state);
}

export function SteamLibrary({
  data,
  onStatus,
  perfectOnly = false,
}: {
  data: Collection;
  onStatus?: (id: number, status: SteamStatus) => void;
  perfectOnly?: boolean;
}) {
  const { profile, library, metadata, recent, syncRun } = data;
  const [detailId, setDetailId] = useState(readDetailAppId);
  useEffect(() => {
    function deepLink() {
      const id = Number(location.hash.match(/^#steam\/([1-9]\d{0,9})$/)?.[1]);
      if (!data.library.some((row) => row.app_id === id)) return;
      history.replaceState(null, "", "#steam");
      history.pushState({ vaultSteamAppId: id }, "", "#steam");
      setDetailId(id);
    }
    deepLink();
    window.addEventListener("hashchange", deepLink);
    return () => window.removeEventListener("hashchange", deepLink);
  }, [data]);
  const closingDetail = useRef(false);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<SteamStatus | "All">("All");
  const [hideIgnored, setHideIgnored] = useState(false);
  const [sort, setSort] = useState<SteamSort>("Title");
  const summaries = new Map(data.achievements?.map((row) => [row.app_id, row]));
  const matches = steamShelf(data, query, filter, sort).filter((row) =>
    perfectOnly
      ? summaries.get(row.app_id)?.perfect_game === true
      : !hideIgnored || filter === "Ignored" || row.status !== "Ignored",
  );
  const selected = library.find((game) => game.app_id === detailId);
  const selectedFiltered =
    selected !== undefined && !matches.includes(selected);
  const visible = selectedFiltered ? [...matches, selected] : matches;
  const focusSearch = useRef(false);
  const results = useRef<HTMLUListElement>(null);
  useCollectionEntrance(
    results,
    JSON.stringify([sort, matches.map(({ app_id }) => app_id)]),
  );

  useEffect(() => {
    if (detailId === null && focusSearch.current) {
      focusSearch.current = false;
      search.current?.focus();
    }
  }, [detailId]);
  useEffect(() => {
    function restore() {
      focusSearch.current = selectedFiltered && readDetailAppId() === null;
      closingDetail.current = false;
      setDetailId(readDetailAppId());
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [selectedFiltered]);

  function openDetail(appId: number, trigger: HTMLButtonElement) {
    trigger.focus({ preventScroll: true });
    history.pushState({ vaultSteamAppId: appId }, "");
    setDetailId(appId);
  }

  function closeDetail() {
    if (closingDetail.current) return;
    closingDetail.current = true;
    history.back();
  }
  return (
    <>
      <div className="steam-identity">
        {profile && (
          <div className="steam-profile">
            {profile.avatar_url && (
              <img
                key={profile.avatar_url}
                src={profile.avatar_url}
                alt=""
                width="48"
                height="48"
                referrerPolicy="no-referrer"
                onError={(event) => {
                  event.currentTarget.hidden = true;
                }}
              />
            )}
            <h2>{profile.display_name ?? "Steam profile"}</h2>
          </div>
        )}
        {!profile ? (
          <p>No Steam profile has been imported.</p>
        ) : (
          <>
            <p>
              {library.length} {library.length === 1 ? "game" : "games"} in the
              imported library ·{" "}
              {recent === null
                ? "Recent activity unavailable"
                : recent.games.length + " recently played"}
            </p>
            {syncRun?.state === "running" && (
              <p role="status">
                Library import is unfinished. This list may be incomplete.
              </p>
            )}
            {(syncRun?.state === "partial" || syncRun?.state === "failed") && (
              <p role="status">
                The latest library import did not finish. Showing saved games.
              </p>
            )}
            {library.length === 0 && <p>No Steam games have been imported.</p>}
          </>
        )}
      </div>
      {library.length > 0 && (
        <div
          className="steam-shelf-controls"
          role="group"
          aria-label="Find Steam games"
        >
          <label className="steam-search">
            <span>Search Steam games</span>
            <input
              ref={search}
              type="search"
              placeholder="Search Steam games…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label>
            Status{" "}
            <select
              value={filter}
              onChange={(event) => {
                const status = steamStatuses.find(
                  (option) => option === event.target.value,
                );
                setFilter(status ?? "All");
              }}
            >
              <option>All</option>
              {steamStatuses.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
          <label>
            Sort by{" "}
            <select
              value={sort}
              onChange={(event) => {
                const value = steamSorts.find(
                  (option) => option === event.target.value,
                );
                if (value) setSort(value);
              }}
            >
              {steamSorts.map((value) => (
                <option key={value} value={value}>
                  {value === "Title" ? "Title (A–Z)" : value}
                </option>
              ))}
            </select>
          </label>
          {!perfectOnly && (
            <label className="steam-hide-ignored">
              <input
                type="checkbox"
                checked={hideIgnored}
                onChange={(event) => setHideIgnored(event.target.checked)}
              />
              Hide ignored games
            </label>
          )}
          {!perfectOnly && (
            <p className="steam-result-count" role="status">
              {matches.length} {matches.length === 1 ? "game" : "games"} shown
            </p>
          )}
        </div>
      )}
      {sort === "Achievement completion" && data.achievements === null && (
        <p role="status">
          Achievement completion is unavailable. Showing games by title.
        </p>
      )}
      {perfectOnly && data.achievements === null ? (
        <p role="status">Perfect Games are unavailable.</p>
      ) : (
        (library.length > 0 || perfectOnly) &&
        matches.length === 0 && (
          <p role="status">
            {perfectOnly
              ? "No verified Perfect Games match this view."
              : "No Steam games match these filters."}
          </p>
        )
      )}
      {visible.length > 0 && (
        <ul
          className={perfectOnly ? "steam-index perfect-index" : "steam-index"}
          data-collection-results
          ref={results}
          aria-label={perfectOnly ? "Perfect Games" : "Imported Steam games"}
        >
          {visible.map((game) => {
            const details =
              game.igdb_id === null ? undefined : metadata.get(game.igdb_id);
            return (
              <SteamGame
                key={game.app_id}
                game={game}
                title={steamTitle(game, metadata)}
                details={details}
                summary={summaries.get(game.app_id)}
                perfectOnly={perfectOnly}
                detailOpen={detailId === game.app_id}
                openDetail={openDetail}
                closeDetail={closeDetail}
                onStatus={onStatus}
              />
            );
          })}
        </ul>
      )}
    </>
  );
}

function SteamGame({
  game,
  title,
  details,
  summary,
  perfectOnly,
  detailOpen,
  openDetail,
  closeDetail,
  onStatus,
}: {
  game: SteamLibraryRow;
  title: string;
  details: GameDetails | undefined;
  summary: SteamAchievementSummary | undefined;
  perfectOnly: boolean;
  detailOpen: boolean;
  openDetail: (appId: number, trigger: HTMLButtonElement) => void;
  closeDetail: () => void;
  onStatus: ((id: number, status: SteamStatus) => void) | undefined;
}) {
  const CompletionMark = perfectOnly ? Medal : Trophy;
  const currentSnapshot = summary && isCurrentAchievementSnapshot(summary);
  const [status, setStatus] = useState(game.status);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  async function changeStatus(next: SteamStatus) {
    setPending(true);
    setError(false);
    try {
      const saved = await saveSteamStatus(game.app_id, next);
      setStatus(saved.status);
      onStatus?.(game.app_id, saved.status);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  const displayStatus = onStatus ? game.status : status;
  const landscape = gameImageUrl(details?.artwork ?? null, "720p");
  const statusControl = (id: string) => (
    <div
      className="steam-status"
      data-assigned={
        displayStatus !== "Backlog" &&
        displayStatus !== "Unassigned" &&
        displayStatus !== "Ignored"
      }
    >
      <label htmlFor={id}>Personal status</label>
      <select
        id={id}
        aria-label={"Status for " + title}
        value={displayStatus}
        disabled={pending}
        onChange={(event) => {
          const next = steamStatuses.find(
            (option) => option === event.target.value,
          );
          if (next !== undefined) void changeStatus(next);
        }}
      >
        {displayStatus === "Backlog" && (
          <option value="Backlog" disabled>
            No active status
          </option>
        )}
        {steamStatuses.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      {pending && <span role="status">Saving status…</span>}
      {error && (
        <span role="alert">Could not confirm the status. Try again.</span>
      )}
    </div>
  );

  return (
    <li className="steam-row">
      <div className="media-tile-art" aria-hidden="true">
        <PosterFrame
          kind="game"
          title={title}
          path={details?.cover ?? null}
          fallbackUrl={game.icon_url}
          landscapeFallback={landscape}
        />
      </div>
      <div className="steam-title">
        <button
          type="button"
          className="steam-detail-trigger"
          aria-haspopup="dialog"
          aria-label={"View " + title}
          onClick={(event) => openDetail(game.app_id, event.currentTarget)}
        >
          <strong>{title}</strong>
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </div>
      <div className="steam-row-telemetry">
        {summary?.perfect_game === true && (
          <span className="steam-perfect">
            <CompletionMark size={perfectOnly ? 19 : 15} aria-hidden="true" />
            {currentSnapshot
              ? "Verified Perfect Game"
              : "Previously verified Perfect Game"}
          </span>
        )}
        <span>
          {game.total_minutes === null
            ? "Playtime unavailable"
            : formatDuration(game.total_minutes) + " played"}
        </span>
        {summary?.completion_percent != null && (
          <span>
            {formatAchievementPercent(
              summary.completion_percent,
              summary.unlocked_count,
              summary.achievement_total,
            )}{" "}
            achievements
            {!currentSnapshot && " · Last verified"}
          </span>
        )}
      </div>
      {statusControl("steam-status-" + game.app_id)}
      {detailOpen && (
        <ArchiveDialog title={title} close={closeDetail} cinematic>
          <SteamGameDetail game={game} title={title} details={details}>
            {statusControl("steam-detail-status-" + game.app_id)}
            <ReleaseWatch key={game.app_id} target={"steam/" + game.app_id} />
          </SteamGameDetail>
        </ArchiveDialog>
      )}
    </li>
  );
}
