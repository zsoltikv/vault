import { Pause, Play } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import type { CoreVariant, Sculpture } from "./sculpture";

const CoreContext = createContext<Sculpture | null>(null);

export function CoreHost({ children }: { children: ReactNode }) {
  const [engine, setEngine] = useState<Sculpture | null>(null);
  useEffect(() => {
    let current: Sculpture | undefined;
    let cancelled = false;
    void import("./sculpture").then(({ createSculpture }) => {
      if (cancelled) return;
      current = createSculpture();
      setEngine(current);
    });
    return () => {
      cancelled = true;
      current?.dispose();
    };
  }, []);
  return <CoreContext.Provider value={engine}>{children}</CoreContext.Provider>;
}

export function MemoryCore({
  paused,
  setPaused,
  suspended = false,
  variant,
}: {
  variant: CoreVariant;
  paused: boolean;
  setPaused: (paused: boolean) => void;
  suspended?: boolean;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const engine = useContext(CoreContext);
  const stopped = useRef(paused || suspended);
  const hasControls = variant === "origin" || variant === "overview";

  useLayoutEffect(() => {
    stopped.current = paused || suspended;
    engine?.setPaused(stopped.current);
  }, [engine, paused, suspended]);

  useLayoutEffect(() => {
    if (surface.current)
      return engine?.attach(surface.current, variant, stopped.current);
  }, [engine, variant]);

  return (
    <figure
      className="core"
      data-core-variant={variant}
      aria-hidden={!hasControls || undefined}
    >
      <div
        className="core-surface"
        ref={surface}
        data-renderer="still"
        aria-hidden="true"
      />
      {hasControls && (
        <figcaption className="core-label">
          <span>
            <i /> The Memory Core
          </span>
          <button
            className="motion-button"
            aria-label={paused ? "Play sculpture" : "Pause sculpture"}
            onClick={() => setPaused(!paused)}
          >
            {paused ? <Play size={14} /> : <Pause size={14} />}
          </button>
        </figcaption>
      )}
    </figure>
  );
}
