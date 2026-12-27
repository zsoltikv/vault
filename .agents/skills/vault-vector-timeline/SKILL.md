---
name: vault-vector-timeline
description: Use for VAULT CSS keyframes, SVG masks, stroke reveals, Web Animations or GSAP timeline implementation and interruption testing.
---

# Vector choreography

- Map the brief to named beats and one clock. Example for a one-off reveal: establish at 0%, sweep at 25%, settle at 80%, hold through 100%. Keep frequent controls immediate. Define the final readable state in base CSS; opt into movement only under no-preference.
- Prefer CSS keyframes for fixed sequences and Web Animations for seekable playback. Give each transform one owner; nest groups for independent translation and rotation. Set SVG transform-box and transform-origin explicitly; check the pivot in WebKit. Preserve the approved artwork under a separate mask, scope gradient and mask IDs per instance, and account for filter bounds.
- For strokes normalize pathLength to 1 and animate unitless dashoffset from 1 to 0 with dasharray 1. Do not use percentages (viewport-relative). For filled chrome use a moving masked gradient instead. Inspect paint cost; avoid full-screen animated blur.
- If GSAP is installed and justified, create a paused timeline in a component-scoped gsap.context, add labels and position tweens relative to them (e.g. sweep+=0.08 seconds). Play or reverse from current progress, never enqueue duplicate entrances. Revert the context on teardown; detach media listeners and cancel outstanding animations on preference change.
- Seek to beat boundaries after fonts and artwork resolve. Compare both viewport renders at matching progress; separately test rapid reversals, remount, background/resume and reduced motion. Report actual frame timing separately from stills.
