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
import { useMemo } from "react";

type CoreState = {
  engine: Sculpture | null;
  paused: boolean;
  setPaused: (paused: boolean) => void;
};
const CoreContext = createContext<CoreState>({
  engine: null,
  paused: false,
  setPaused: () => undefined,
});

export function useCoreMotion() {
  return useContext(CoreContext);
}

export function CoreHost({ children }: { children: ReactNode }) {
  const [engine, setEngine] = useState<Sculpture | null>(null);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    let current: Sculpture | undefined;
    let cancelled = false;
    void import("./sculpture")
      .then(({ createSculpture }) => {
        if (cancelled) return;
        current = createSculpture();
        setEngine(current);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      current?.dispose();
    };
  }, []);
  const value = useMemo(
    () => ({ engine, paused, setPaused }),
    [engine, paused],
  );
  return <CoreContext.Provider value={value}>{children}</CoreContext.Provider>;
}

export function MemoryCore({ variant }: { variant: CoreVariant }) {
  const surface = useRef<HTMLDivElement>(null);
  const { engine, paused, setPaused } = useCoreMotion();
  const stopped = useRef(paused);
  const hasControls = variant === "origin" || variant === "overview";

  useLayoutEffect(() => {
    stopped.current = paused;
    engine?.setPaused(stopped.current);
  }, [engine, paused]);

  useLayoutEffect(() => {
    if (surface.current)
      return engine?.attach(surface.current, variant, stopped.current);
  }, [engine, variant]);

  return (
    <figure
      data-paused={paused || undefined}
      className="core"
      data-core-variant={variant}
      aria-hidden={!hasControls || undefined}
    >
      <div
        className="core-surface"
        ref={surface}
        data-renderer="pending"
        aria-hidden="true"
      />
      {hasControls && (
        <figcaption className="core-label">
          <span>
            <i /> The Memory Core
          </span>
          <button
            className="motion-button"
            type="button"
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
