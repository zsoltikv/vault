import {
  Clapperboard,
  Gamepad2,
  House,
  Search,
  Settings2,
  Tv,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArchiveSearch } from "../features/ArchiveSearch";
import { Detail } from "../features/Detail";
import { Gallery, type ArchiveDensity } from "../features/Gallery";
import { CoreHost, MemoryCore } from "../features/MemoryCore";
import { Origin } from "../features/Origin";
import { Overview } from "../features/Overview";
import { Settings } from "../features/Settings";
import { initialArchive, stressArchive } from "../features/archive";
import type { Group } from "../features/archive";
import { currentRoute } from "./navigation";
import type { Route } from "./navigation";
import "../styles/core.css";

const destinations = [
  ["overview", "Overview", House],
  ["movies", "Movies", Clapperboard],
  ["tv", "TV Shows", Tv],
  ["games", "Games", Gamepad2],
  ["settings", "Settings", Settings2],
] as const;

const titleGroups: Partial<Record<Route, Group>> = {
  movies: "Movies",
  tv: "TV Shows",
  games: "My Collection",
  steam: "Steam Collection",
  perfect: "Steam Collection",
};

type Overlay = { search?: { scope: Group | null }; detail?: string };

function locationOverlay(): Overlay {
  return history.state?.memoryCore ?? {};
}

function Workspace({
  signOut,
  paused,
  setPaused,
  contrast,
  setContrast,
}: {
  signOut: () => void;
  paused: boolean;
  setPaused: (paused: boolean) => void;
  contrast: boolean;
  setContrast: (contrast: boolean) => void;
}) {
  const stress = new URLSearchParams(location.search).get("stress") === "1";
  const [entries, setEntries] = useState(() =>
    stress ? [...initialArchive, ...stressArchive()] : initialArchive,
  );
  const [density, setDensity] = useState<ArchiveDensity>("gallery");
  const [route, setRoute] = useState(currentRoute);
  const [overlay, setOverlay] = useState(locationOverlay);
  const [syncCount, setSyncCount] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    main.current?.focus({ preventScroll: true });
  }, [route]);

  useEffect(() => {
    function onNavigate() {
      const next = currentRoute();
      setOverlay(locationOverlay());
      if (next === route) return;
      setRoute(next);
      window.scrollTo(0, 0);
    }
    function onShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!document.querySelector("dialog[open]")) openSearch();
      }
    }
    window.addEventListener("popstate", onNavigate);
    window.addEventListener("keydown", onShortcut);
    return () => {
      window.removeEventListener("popstate", onNavigate);
      window.removeEventListener("keydown", onShortcut);
    };
  }, [route]);

  function openSearch(scope: Group | null = null) {
    const next = { search: { scope } };
    history.pushState({ memoryCore: next }, "");
    setOverlay(next);
  }
  function openDetail(id: string) {
    const next = { ...locationOverlay(), detail: id };
    history.pushState({ memoryCore: next }, "");
    setOverlay(next);
  }
  function close() {
    history.back();
  }

  const group = titleGroups[route];
  const selected = entries.find((entry) => entry.id === overlay.detail);
  const navigationRoute =
    route === "steam" || route === "perfect" ? "games" : route;
  function remember(term: string) {
    const query = term.trim();
    if (!query) return;
    setRecent((items) =>
      [
        query,
        ...items.filter((item) => item.toLowerCase() !== query.toLowerCase()),
      ].slice(0, 4),
    );
  }

  const art = (
    <MemoryCore
      variant={navigationRoute}
      paused={paused}
      setPaused={setPaused}
      suspended={Boolean(overlay.search || overlay.detail)}
    />
  );

  return (
    <div className={`layout app-shell${contrast ? " brighter" : ""}`}>
      <header className="masthead">
        <a className="brand" href="#/overview" aria-label="VAULT overview">
          VAULT<span className="brand-sub">The Living Archive</span>
        </a>
        <nav className="main-nav" aria-label="Archive">
          {destinations.map(([path, label, Icon]) => (
            <a
              href={`#/${path}`}
              key={path}
              aria-current={path === navigationRoute ? "page" : undefined}
            >
              <Icon size={19} strokeWidth={1.6} />
              <span>{label}</span>
            </a>
          ))}
        </nav>
        <div className="header-tools">
          <span className="demo-label mono">Demo archive</span>
          <button
            className="icon-button"
            aria-label="Open search"
            onClick={() => openSearch()}
            aria-keyshortcuts="Control+k Meta+k"
          >
            <Search size={21} strokeWidth={1.6} />
          </button>
        </div>
      </header>
      <main className="main-content" ref={main} tabIndex={-1}>
        {route === "overview" && (
          <Overview
            entries={entries}
            open={openDetail}
            search={() => openSearch()}
            art={art}
          />
        )}
        {group && (
          <Gallery
            key={route}
            density={density}
            setDensity={setDensity}
            stress={stress}
            art={art}
            group={group}
            entries={entries}
            open={openDetail}
            search={() => openSearch(group)}
            perfectOnly={route === "perfect"}
            syncCount={syncCount}
            sync={() => setSyncCount((count) => count + 1)}
          />
        )}
        {route === "settings" && (
          <Settings
            art={art}
            entries={entries}
            paused={paused}
            setPaused={setPaused}
            contrast={contrast}
            setContrast={setContrast}
            signOut={signOut}
          />
        )}
      </main>
      <footer className="site-footer mono">
        <span>VAULT / The Memory Core</span>
        <span>Synthetic archive · Prototype only</span>
      </footer>
      {overlay.search && (
        <ArchiveSearch
          recent={recent}
          remember={remember}
          entries={entries}
          scope={overlay.search.scope}
          close={close}
          open={openDetail}
        />
      )}
      {selected && (
        <Detail
          key={selected.id}
          entry={selected}
          close={close}
          update={(updated) =>
            setEntries((current) =>
              current.map((entry) =>
                entry.id === updated.id ? updated : entry,
              ),
            )
          }
        />
      )}
    </div>
  );
}

function App() {
  const [entered, setEntered] = useState(false);
  const [paused, setPaused] = useState(false);
  const [contrast, setContrast] = useState(false);

  function enter() {
    history.replaceState(null, "", "#/overview");
    setEntered(true);
    window.scrollTo(0, 0);
  }
  function signOut() {
    history.replaceState(null, "", location.pathname + location.search);
    setEntered(false);
    window.scrollTo(0, 0);
  }

  return entered ? (
    <Workspace
      signOut={signOut}
      paused={paused}
      setPaused={setPaused}
      contrast={contrast}
      setContrast={setContrast}
    />
  ) : (
    <Origin
      enter={enter}
      art={
        <MemoryCore variant="origin" paused={paused} setPaused={setPaused} />
      }
    />
  );
}

createRoot(document.getElementById("root")!).render(
  <CoreHost>
    <App />
  </CoreHost>,
);
