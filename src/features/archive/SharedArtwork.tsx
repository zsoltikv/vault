import { useLayoutEffect } from "react";
import type { RefObject } from "react";

export type ArtworkOrigin = {
  url: string;
  rect: DOMRect;
  role: "poster" | "backdrop" | "preview";
};

export function captureArtwork(
  trigger: HTMLElement,
  role?: ArtworkOrigin["role"],
): ArtworkOrigin | null {
  const image = trigger.querySelector("img");
  if (!image?.complete || !image.naturalWidth || !image.currentSrc) return null;
  const rect = (image.parentElement ?? image).getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const declaredRole = image.dataset.artworkRole ?? trigger.dataset.artworkRole;
  return {
    url: image.currentSrc,
    rect,
    role:
      role ??
      (declaredRole === "poster" || declaredRole === "backdrop"
        ? declaredRole
        : "preview"),
  };
}

export function SharedArtwork({
  origin,
  targetRef,
  targetUrl,
}: {
  origin: ArtworkOrigin;
  targetRef?: RefObject<HTMLElement | null>;
  targetUrl?: string | null;
}) {
  useLayoutEffect(() => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const target = targetRef?.current;
    if (
      !target ||
      preference.matches ||
      target.closest('[data-collection-motion="paused"]') ||
      !Element.prototype.animate
    )
      return;
    let animation: Animation | undefined;
    const sameAsset = (url: string) =>
      url.replace(/\/t\/p\/(?:w\d+|original)\//, "/t/p/");
    const canFly =
      origin.role !== "preview" &&
      !!targetUrl &&
      sameAsset(origin.url) === sameAsset(targetUrl);
    const frame = requestAnimationFrame(() => {
      const to = target.getBoundingClientRect();
      if (!to.width || !to.height || preference.matches) return;
      if (!canFly) {
        animation = target.animate([{ opacity: 0.6 }, { opacity: 1 }], {
          duration: 180,
          easing: "ease-out",
        });
        return;
      }
      const flight = new Image();
      flight.src = origin.url;
      flight.className = "artwork-flight";
      Object.assign(flight.style, {
        left: `${to.left}px`,
        top: `${to.top}px`,
        width: `${to.width}px`,
        height: `${to.height}px`,
      });
      target.closest("dialog")?.append(flight);
      const scale = Math.min(
        origin.rect.width / to.width,
        origin.rect.height / to.height,
      );
      animation = flight.animate(
        [
          {
            transform: `translate(${origin.rect.left - to.left + (origin.rect.width - to.width * scale) / 2}px,${origin.rect.top - to.top + (origin.rect.height - to.height * scale) / 2}px) scale(${scale})`,
            opacity: 1,
          },
          { transform: "none", opacity: 0 },
        ],
        { duration: 280, easing: "cubic-bezier(.22,.75,.22,1)" },
      );
      void animation.finished.then(
        () => flight.remove(),
        () => flight.remove(),
      );
    });
    function cancel() {
      cancelAnimationFrame(frame);
      animation?.cancel();
    }
    const viewport = window.visualViewport;
    const { innerWidth, innerHeight } = window;
    const visibleWidth = viewport?.width;
    const visibleHeight = viewport?.height;
    function cancelOnResize() {
      // WebKit can deliver a queued resize after the layout already reflects
      // it. Keep the flight if its viewport geometry has not changed.
      if (
        window.innerWidth !== innerWidth ||
        window.innerHeight !== innerHeight ||
        viewport?.width !== visibleWidth ||
        viewport?.height !== visibleHeight
      ) {
        cancel();
      }
    }
    const dialog = target.closest(".search-scroll, dialog");
    dialog?.addEventListener("scroll", cancel, { passive: true });
    window.addEventListener("resize", cancelOnResize);
    preference.addEventListener("change", cancel);
    return () => {
      cancel();
      dialog?.removeEventListener("scroll", cancel);
      window.removeEventListener("resize", cancelOnResize);
      preference.removeEventListener("change", cancel);
    };
  }, [origin, targetRef, targetUrl]);

  if (targetRef) return null;
  return (
    <img
      className={`detail-opening-art ${origin.role === "poster" ? "poster" : "wide"}`}
      src={origin.url}
      alt=""
    />
  );
}
