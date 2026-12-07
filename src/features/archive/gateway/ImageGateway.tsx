import { useEffect, useRef } from "react";
import wideFar from "./wide-far.png";
import wideNear from "./wide-near.png";
import portraitFar from "./portrait-far.png";
import portraitNear from "./portrait-near.png";

export function ImageGateway() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = root.current!;
    const stage = host.parentElement!;
    const eligible = matchMedia(
      "(min-width: 851px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
    );
    let generation = 0,
      cleanup: (() => void) | undefined;
    function sync() {
      const version = ++generation;
      cleanup?.();
      cleanup = undefined;
      if (
        !eligible.matches ||
        navigator.hardwareConcurrency < 2 ||
        !window.ResizeObserver ||
        !window.IntersectionObserver
      )
        return;
      void import("./renderer")
        .then(({ mountGateway }) => {
          if (version !== generation) return;
          const canvas = document.createElement("canvas");
          host.append(canvas);
          try {
            const dispose = mountGateway(canvas, stage);
            cleanup = () => {
              dispose();
              canvas.remove();
            };
          } catch {
            canvas.remove();
          }
        })
        .catch(() => {
          /* The engraved plates remain visible. */
        });
    }
    eligible.addEventListener("change", sync);
    sync();
    return () => {
      ++generation;
      eligible.removeEventListener("change", sync);
      cleanup?.();
    };
  }, []);
  return (
    <div ref={root} aria-hidden="true" className="image-gateway">
      <picture className="gateway-far">
        <source media="(max-width:850px)" srcSet={portraitFar} />
        <img alt="" src={wideFar} />
      </picture>
      <picture className="gateway-near">
        <source media="(max-width:850px)" srcSet={portraitNear} />
        <img alt="" src={wideNear} />
      </picture>
    </div>
  );
}
