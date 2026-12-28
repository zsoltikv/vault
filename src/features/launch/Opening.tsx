import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { OpeningLockup } from "./OpeningLockup";
import {
  endFrame,
  exposure,
  wordmarkProgress,
  type Cut,
} from "./openingTimeline";

const OpeningContext = createContext(false);
export const useOpening = () => useContext(OpeningContext);

function initialCut(): Cut {
  const navigation =
    typeof window !== "undefined" &&
    (performance.getEntriesByType("navigation")[0] as
      PerformanceNavigationTiming | undefined);
  return navigation &&
    (navigation.type === "reload" || navigation.type === "back_forward")
    ? "short"
    : "full";
}

function Signal({
  cut,
  pending,
  finish,
}: {
  cut: Cut;
  pending: boolean;
  finish: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [frame, setFrame] = useState(0);
  const [progress, setProgress] = useState(0);
  const [settled, setSettled] = useState(false);
  const leaving = settled && !pending;

  useLayoutEffect(() => {
    const screen = dialog.current!;
    screen.showModal();
    return () => screen.close();
  }, []);

  useLayoutEffect(() => {
    if (settled && !leaving) {
      setFrame(endFrame);
      return;
    }
    const start = performance.now();
    let timer: number;
    let animation: number;
    function tick() {
      const elapsed = performance.now() - start;
      const cue = exposure(elapsed, cut, leaving);
      const draw = leaving ? 1 : wordmarkProgress(elapsed, cut);
      setProgress(draw);
      if (cue.next === null) {
        if (leaving) finish();
        else setSettled(true);
        return;
      }
      setFrame(cue.frame);
      if (draw > 0 && draw < 1) animation = window.requestAnimationFrame(tick);
      else timer = window.setTimeout(tick, Math.ceil(cue.next));
    }
    tick();
    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(animation);
    };
  }, [cut, settled, leaving, finish]);

  return (
    <dialog
      ref={dialog}
      className="opening"
      aria-label="VAULT"
      onCancel={(event) => event.preventDefault()}
      data-cut={cut}
      data-frame={frame}
      data-phase={leaving ? "leaving" : settled ? "settled" : "playing"}
    >
      <OpeningLockup frame={frame} progress={progress} />
      <span role="status" className="sr-only">
        Opening your archive…
      </span>
    </dialog>
  );
}

// Keep the destination mounted during playback. Visibility is a return
// signal, not proof that the OS killed (or kept) a particular process.
export function Opening({
  pending,
  children,
}: {
  pending: boolean;
  children: ReactNode;
}) {
  const [cut, setCut] = useState<Cut | null>(initialCut);
  const [hidden, setHidden] = useState(
    () => typeof document !== "undefined" && document.hidden,
  );
  useLayoutEffect(() => {
    let background = document.hidden;
    let presented = !background;
    function hide() {
      background = true;
      setHidden(true);
    }
    function show() {
      if (!background || document.hidden) return;
      background = false;
      if (presented) setCut("short");
      presented = true;
      setHidden(false);
    }
    function visibility() {
      if (document.hidden) hide();
      else show();
    }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
    };
  }, []);
  const finish = useCallback(() => setCut(null), []);
  const visible = cut !== null || pending || hidden;
  return (
    <OpeningContext.Provider value={visible}>
      <div inert={visible} aria-hidden={visible || undefined}>
        {children}
      </div>
      {!hidden &&
        (cut ? (
          <Signal cut={cut} pending={pending} finish={finish} />
        ) : (
          pending && (
            <div
              className="opening"
              role="status"
              aria-label="Opening your archive…"
            >
              <OpeningLockup frame={endFrame} />
            </div>
          )
        ))}
    </OpeningContext.Provider>
  );
}
