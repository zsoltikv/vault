import type { PointerEvent } from "react";

// Only the hovered control updates; no window listener or perpetual animation loop.
export function followPointer(event: PointerEvent<HTMLElement>) {
  if (
    event.pointerType !== "mouse" ||
    !matchMedia(
      "(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)",
    ).matches
  )
    return;
  const node = event.currentTarget;
  const box = node.getBoundingClientRect();
  const x = (event.clientX - box.left) / box.width - 0.5;
  const y = (event.clientY - box.top) / box.height - 0.5;
  node.style.transform = node.classList.contains("media-tile")
    ? `perspective(650px) rotateY(${x * 8}deg) rotateX(${-y * 8}deg)`
    : `translate(${x * 6}px,${y * 5}px)`;
}
export function resetPointer(event: PointerEvent<HTMLElement>) {
  event.currentTarget.style.removeProperty("transform");
}
