import { useLayoutEffect, useRef } from "react";

export type ArtworkOrigin = {
  url: string;
  rect: DOMRect;
  shape: "poster" | "wide";
};

export function captureArtwork(
  trigger: HTMLElement,
  shape?: ArtworkOrigin["shape"],
): ArtworkOrigin | null {
  const image = trigger.querySelector("img");
  if (!image?.complete || !image.naturalWidth || !image.currentSrc) return null;
  const rect = (image.parentElement ?? image).getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  return {
    url: image.currentSrc,
    rect,
    shape:
      shape ?? (trigger.classList.contains("media-tile") ? "poster" : "wide"),
  };
}

export function SharedArtwork({ origin }: { origin: ArtworkOrigin }) {
  const destination = useRef<HTMLImageElement>(null);

  useLayoutEffect(() => {
    const image = destination.current!;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    if (preference.matches || !image.animate) return;
    let animation: Animation | undefined;
    let reveal: Animation | undefined;
    let frame = requestAnimationFrame(() => {
      frame = 0;
      const to = image.getBoundingClientRect();
      if (!to.width || !to.height || preference.matches) return;
      const from = origin.rect;
      // Animate just a non-interactive image in the dialog's top layer. The
      // native View Transition API would snapshot the entire viewport.
      const flight = image.cloneNode() as HTMLImageElement;
      flight.removeAttribute("class");
      flight.className = "artwork-flight";
      Object.assign(flight.style, {
        left: `${to.left}px`,
        top: `${to.top}px`,
        width: `${to.width}px`,
        height: `${to.height}px`,
      });
      image.closest("dialog")?.append(flight);
      animation = flight.animate(
        [
          {
            transform: `translate(${from.left - to.left}px,${from.top - to.top}px) scale(${from.width / to.width},${from.height / to.height})`,
            opacity: 1,
          },
          { transform: "none", opacity: 0 },
        ],
        { duration: 280, easing: "cubic-bezier(.22,.75,.22,1)" },
      );
      reveal = image.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 280,
        easing: "ease-in",
      });
      void animation.finished.then(
        () => flight.remove(),
        () => flight.remove(),
      );
    });
    function cancel() {
      cancelAnimationFrame(frame);
      animation?.cancel();
      reveal?.cancel();
    }
    const dialog = image.closest(".search-scroll, dialog");
    dialog?.addEventListener("scroll", cancel, { passive: true });
    window.addEventListener("resize", cancel);
    preference.addEventListener("change", cancel);
    return () => {
      cancel();
      dialog?.removeEventListener("scroll", cancel);
      window.removeEventListener("resize", cancel);
      preference.removeEventListener("change", cancel);
    };
  }, [origin]);

  return (
    <img
      ref={destination}
      className={`detail-opening-art ${origin.shape}`}
      src={origin.url}
      alt=""
    />
  );
}
