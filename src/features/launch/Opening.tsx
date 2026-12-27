import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { VaultMark } from "./VaultMark";

const OpeningContext = createContext(false);
export const useOpening = () => useContext(OpeningContext);
const motionQuery = "(prefers-reduced-motion: reduce)";
const revealMs = 1950;
const dissolveMs = 520;

function Lockup() {
  return (
    <svg aria-hidden="true" viewBox="0 0 280 184">
      <defs>
        <linearGradient id="opening-red" x2="0" y2="1">
          <stop stopColor="var(--signal)" />
          <stop offset=".6" stopColor="var(--crimson)" />
          <stop offset="1" stopColor="var(--color-crimson-deep)" />
        </linearGradient>
        <linearGradient id="opening-silver" x2=".05" y2="1">
          <stop stopColor="var(--ivory)" />
          <stop offset=".65" stopColor="var(--paper)" />
          <stop offset="1" stopColor="var(--silver)" />
        </linearGradient>
        <linearGradient id="opening-glint">
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".45" stopColor="white" stopOpacity=".14" />
          <stop offset=".55" stopColor="white" stopOpacity=".55" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <clipPath id="opening-logo">
          <VaultMark transform="translate(91 0) scale(7)" />
          <text x="20 80 140 200 260" y="180" textAnchor="middle">
            VAULT
          </text>
        </clipPath>
      </defs>
      <g clipPath="url(#opening-logo)">
        <rect width="280" height="96" fill="url(#opening-red)" />
        <rect y="96" width="280" height="88" fill="url(#opening-silver)" />
        <rect
          className="opening-glint"
          width="86"
          height="184"
          fill="url(#opening-glint)"
        />
      </g>
    </svg>
  );
}

// Keep the destination mounted and loading, but do not hand off focus or
// promote native dialogs to the top layer until the opening has left.
export function Opening({
  pending,
  failed,
  children,
}: {
  pending: boolean;
  failed: boolean;
  children: ReactNode;
}) {
  const [phase, setPhase] = useState<"playing" | "settled" | "done">(() =>
    typeof window !== "undefined" && window.matchMedia(motionQuery).matches
      ? "done"
      : "playing",
  );
  const playing = phase === "playing";
  const leaving = phase === "settled" && !pending;
  const visible = pending || (!failed && phase !== "done");

  useEffect(() => {
    if (phase === "done") return;
    if (failed) {
      setPhase("done");
      return;
    }
    const preference = window.matchMedia(motionQuery);
    const skip = () => setPhase("done");
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        skip();
      }
    }
    if (preference.matches) skip();
    preference.addEventListener("change", skip);
    window.addEventListener("keydown", onKey);
    const timer = playing
      ? window.setTimeout(() => setPhase("settled"), revealMs)
      : leaving
        ? window.setTimeout(skip, dissolveMs)
        : undefined;
    return () => {
      window.clearTimeout(timer);
      preference.removeEventListener("change", skip);
      window.removeEventListener("keydown", onKey);
    };
  }, [failed, leaving, phase, playing]);

  return (
    <OpeningContext.Provider value={visible}>
      <div inert={visible} aria-hidden={visible || undefined}>
        {children}
      </div>
      {visible && (
        <div
          className="opening"
          data-phase={leaving ? "leaving" : phase}
          style={{ animationDuration: `${dissolveMs}ms` }}
        >
          <div className="opening-light" aria-hidden="true" />
          <div className="opening-lockup">
            <Lockup />
            <span
              role="status"
              className={pending && !playing ? "opening-status" : "sr-only"}
            >
              Opening your archive…
            </span>
          </div>
          {playing && (
            <button
              type="button"
              className="opening-skip"
              aria-keyshortcuts="Escape"
              onClick={() => setPhase("done")}
            >
              <span>Skip intro</span>
            </button>
          )}
        </div>
      )}
    </OpeningContext.Provider>
  );
}
