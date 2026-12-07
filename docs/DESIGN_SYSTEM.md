# VAULT — Image Gateway

The owner approved Képkapu (Image Gateway) in Phase 4C.1. The [desktop](references/gateway-desktop.png) and [iPhone](references/gateway-iphone.png) concepts are the authoritative visual references, not screenshots of the shipped application. Their counts, titles and images illustrate layout; use real saved collection data and artwork in the product.

## Materials and hierarchy

Use Obsidian Black (#080809) for negative space and Carbon Black (#121214) for reading surfaces. Deep Crimson (#8B0000) belongs to oversized editorial serif branding; Signature Crimson (#D90429) marks selected navigation with an underline. Use Crimson Light (#FF334F) or Platinum White (#F5F5F5) for readable labels. Silver is a material formed by monochromatic point density and grazing light, not another brand accent. No neon glow, gaming chrome or conventional SaaS card grids.

Desktop: horizontal navigation and search above a diagonal, hollow frame. Oversized VAULT lettering passes behind the near edge and in front of the far edge. Leave black space around the collection counts. Give Currently watching one wide still; Recently added, Watchlist and Currently playing form a smaller editorial index. Selecting a title opens details, not playback.

iPhone: look into the aperture rather than scaling the desktop composition. Place counts in the quiet left field, search between sculpture and artwork, and titles in a single reading column above safe-area bottom navigation. Keep actual media colors; if artwork is missing retain the readable title and existing fallback. Keep empty, loading and unavailable states distinct. Steam telemetry and manual status remain separate; unknown never means zero.

## Rendering and interaction

For the future procedural sculpture, sample a rectangular perimeter and repeat it in depth with a small rotation and offset at each section. Draw contours and a deterministic subset of silver points from the same geometry; let one edge dissolve. Sandwich only decorative wordmark fragments between depth layers. Never put navigation, statistics or media titles into the canvas.

Start with separate composed stills for desktop and iPhone. Use the still for reduced motion, unavailable WebGL or context loss. Search, navigation and details must work immediately by keyboard and touch, with visible focus, comfortable targets and readable contrast. Optional fine-pointer grazing light must not move hit targets. Optional transitions may carry the selected artwork into details or expand search; on dismissal restore focus to the invoking control.

Lazy-load the renderer, cap pixel ratio and point count, draw on demand and suspend offscreen or in hidden tabs. Prefer the still on iPhone until physical Safari profiling supports enhancement. No continuous simulation or postprocessing is necessary. For each authorized implementation slice compare both browser compositions against the originals; emulation is not physical-device acceptance.
