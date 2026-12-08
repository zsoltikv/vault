// Both depth treatments share the same visibility and modal boundary.
export function observeGatewayActivity(
  stage: HTMLElement,
  change: (active: boolean) => void,
) {
  let visible = false;
  let active: boolean | undefined;
  function sync() {
    const next =
      visible && !document.hidden && !document.querySelector("dialog[open]");
    if (active === next) return;
    active = next;
    change(next);
  }
  const viewport = new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting);
    sync();
  });
  const overlays = new MutationObserver(sync);
  viewport.observe(stage);
  overlays.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["open"],
  });
  document.addEventListener("visibilitychange", sync);
  sync();
  return () => {
    viewport.disconnect();
    overlays.disconnect();
    document.removeEventListener("visibilitychange", sync);
  };
}
