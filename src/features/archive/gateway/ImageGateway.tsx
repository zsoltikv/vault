import { useEffect, useRef } from "react";
import wideFar from "./wide-far.png";
import wideNear from "./wide-near.png";
import portraitFar from "./portrait-far.png";
import portraitNear from "./portrait-near.png";
import { observeGatewayActivity } from "./activity";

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
  useEffect(() => {
    const host = root.current!;
    const stage = host.parentElement!;
    const eligible = matchMedia(
      "(max-width: 850px) and (prefers-reduced-motion: no-preference)",
    );
    if (!window.IntersectionObserver) return;
    let active = false;
    let frame = 0;
    let x = 0;
    let y = 0;
    let touchY = 0;

    function paint() {
      frame = 0;
      if (!active || !eligible.matches) return;
      host.style.setProperty("--gateway-far-x", `${-x * 5}px`);
      host.style.setProperty("--gateway-far-y", `${-y * 7 - touchY * 3}px`);
      host.style.setProperty("--gateway-near-x", `${x * 8}px`);
      host.style.setProperty("--gateway-near-y", `${y * 15 + touchY * 6}px`);
    }

    function schedule() {
      if (!frame && active && eligible.matches)
        frame = requestAnimationFrame(paint);
    }

    function fromScroll() {
      if (!active) return;
      const bounds = stage.getBoundingClientRect();
      y = Math.max(
        -1,
        Math.min(
          1,
          (window.innerHeight / 2 - (bounds.top + bounds.height / 2)) /
            (window.innerHeight / 2),
        ),
      );
      schedule();
    }

    function touch(event: PointerEvent) {
      if (!active || event.pointerType !== "touch") return;
      const bounds = stage.getBoundingClientRect();
      x = Math.max(
        -1,
        Math.min(1, ((event.clientX - bounds.left) / bounds.width - 0.5) * 2),
      );
      touchY = Math.max(
        -1,
        Math.min(1, ((event.clientY - bounds.top) / bounds.height - 0.5) * 2),
      );
      schedule();
    }

    function settle() {
      x = touchY = 0;
      schedule();
    }

    let unobserve: (() => void) | undefined;
    function reset() {
      active = false;
      cancelAnimationFrame(frame);
      frame = 0;
      x = y = touchY = 0;
      host.setAttribute("data-motion-suspended", "");
      for (const layer of ["far", "near"])
        for (const axis of ["x", "y"])
          host.style.removeProperty(`--gateway-${layer}-${axis}`);
    }
    function sync() {
      unobserve?.();
      reset();
      unobserve = eligible.matches
        ? observeGatewayActivity(stage, (next) => {
            if (!next) return reset();
            active = true;
            host.removeAttribute("data-motion-suspended");
            fromScroll();
          })
        : undefined;
    }

    window.addEventListener("scroll", fromScroll, { passive: true });
    window.addEventListener("resize", fromScroll);
    stage.addEventListener("pointerdown", touch, { passive: true });
    stage.addEventListener("pointermove", touch, { passive: true });
    stage.addEventListener("pointerup", settle, { passive: true });
    stage.addEventListener("pointercancel", settle, { passive: true });
    stage.addEventListener("pointerleave", settle);
    eligible.addEventListener("change", sync);
    sync();
    return () => {
      unobserve?.();
      window.removeEventListener("scroll", fromScroll);
      window.removeEventListener("resize", fromScroll);
      stage.removeEventListener("pointerdown", touch);
      stage.removeEventListener("pointermove", touch);
      stage.removeEventListener("pointerup", settle);
      stage.removeEventListener("pointercancel", settle);
      stage.removeEventListener("pointerleave", settle);
      eligible.removeEventListener("change", sync);
      if (frame) cancelAnimationFrame(frame);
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
