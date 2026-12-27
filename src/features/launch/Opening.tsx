import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { OpeningLockup } from "./OpeningLockup";

const OpeningContext = createContext(false);
export const useOpening = () => useContext(OpeningContext);
const motionQuery = "(prefers-reduced-motion: reduce)";
const revealMs = 2500;
const dissolveMs = 640;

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
          <div className="opening-lockup">
            <div className="opening-light" aria-hidden="true" />
            <div className="opening-charge" aria-hidden="true" />
            <OpeningLockup />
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
