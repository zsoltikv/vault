# VAULT — The Living Archive

## Crimson CRT archive — feature preview

The opening cuts to a working instrument, not another intro. The Origin and
masthead use a fixed SVG print of the completed VAULT rails. Keep the stepped
emblem at the public entrance. Set navigation, index numbers and short labels
in tracked system monospace; use system sans for control text, numbers and
headings, local STIX italic for the final phrase of a scene title and STIX
regular for editorial titles. Never rasterize text or tint cover art.

- [Materials](../src/styles/theme.css) are scoped to the destination.
  Reserve the opening beam (#ff3447) for large emphasis and narrow lines.
  Use the lighter phosphor for instruments, pale key light for keyboard
  focus, etched rules for grouping and brighter edges for controls. Recess
  fields and raise action keys. Keep state text, checks and icons alongside
  color; gallery ordinals refer to the current filtered order, not identity.
- [Scope](../src/styles/scope.css): center the seeded Core over the engraved
  dial. A single tiled grain texture and fine raster belong to the heading
  field, not a viewport overlay. Keep the axis outside the control layer.
  The reticle locks once in 420 ms after handoff or a route change; the
  small registration error affects the beam only. No recurring flicker.
- [Shell](../src/styles/terminal.css): horizontal masthead, four readouts
  and a lead still on wide screens. On phones the scope sits below the
  headline, above search, a 2×2 index and five safe-area destinations.
  Keep the scrollable watching rail. On short screens contract the scope
  rather than shrinking targets. On coarse pointers keep the dial and
  horizontal axis, but omit the dot mask and blur behind non-game sheets.
- [Instruments](../src/styles/instruments.css): distinguish browsing,
  catalog search, film and season sheets, Steam telemetry and numbered
  settings sections. Use 165 ms activation and finite loading passes.
  System reduced motion and manual pause leave a composed still; the
  opening is independent. The [game sheet](../src/styles/game-profile.css)
  retains its own typography, artwork, glass controls and transitions.

### Crimson CRT opening

The [startup reference](https://videopress.com/v/UXkCe7Hg) was decoded from
the supplied MP4, 266 frames at 30 fps (8.867 s of video). The table uses
zero-based source frames. Only timing and visual observations inform the
implementation; no source media, captured cursor, logos or audio ship.

| Source frames | Full / return start (ms) | Picture                                                                                                                                              |
| ------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0–59          | 0 / 0                    | Near-black leader, then isolated signal specks.                                                                                                      |
| 60–68         | 200 / 130                | Creative Assembly: two discrete left-hand contours, not a moving stamp.                                                                              |
| 69–84         | 500 / 248                | Solid center energizes. Right contours at 72 and 76; top and bottom raster bands at 83–84.                                                           |
| 85–136        | 1033 / 505               | Center holds slightly above mid-screen; sparse dropouts and a lower-edge disturbance.                                                                |
| 137–141       | 1567 / 715               | Picture jumps up. Frame 139 has a bright horizontal bar but no logo. The first SEGA strokes register high at 140, not after an invented black pause. |
| 142–167       | 1733 / 820               | Separated strokes settle into place, grow in small increments and stall behind horizontal noise.                                                     |
| 168–189       | 2370 / 1090              | Corners turn rapidly, then the incomplete shapes hold from 173.                                                                                      |
| 190–212       | 2810 / 1285              | Parallel rails wrap and meet in their fixed letter positions.                                                                                        |
| 213–259       | 3577 / 1630              | Complete wordmark, faint voltage variation and isolated sync marks. Extend here only for pending access.                                             |
| 260–265       | 4360 / 1880              | Horizontal split, loss of synchronization, black; handoff at 4500 / 2000 ms.                                                                         |

Reuse the masthead's stepped V and detached center pin at five registrations.
The flanking impressions are hairline contours; only the center fills.
VAULT is five original SVG glyphs, not type: paired rails, angled V/A,
rounded U and L returns and split T stem. Each rail grows in both directions
from a different point. No moving camera, chrome, particles, music or skip.
Both cuts retain movement even with reduced motion; this exception is local
to the opening. Use restrained crimson peaks instead of the source's white
flashes. The fixed-resolution interference raster is expendable; the vectors
remain sharp without canvas and the slow-read hold uses only CSS opacity.

### Cinematic game profiles

The shared console and Steam sheet sets the STIX title directly over the
artwork fade. Use the existing cover as a soft background only when the
landscape is absent or fails. Keep the foreground cover sharp and uncropped;
frame the image, not its letterbox. On phones, give catalog facts the whole
width below the title and cover. Leave the close control reachable on scroll.

Group personal controls and the ORACLE Release Watch disclosure on dark
glass, side by side on wide screens and in reading order on phones. Show
the current watch state in text even when collapsed. Unsaved search results
keep their add controls without a watch. Keep the overview in a readable
column, and Steam telemetry independent of manual status. Fine-pointer
scroll depth and scene transitions respect both motion preferences.

## Earlier Astral — frontend review

The visual reference remains the [11D.2 Memory Core](../prototypes/memory-core/README.md#phase-11d2--signature-experience), not the historical Gateway. Keep its rendering, controls and stills independent of the interface. Use the existing STIX faces: roman for titles, italic for the final phrase of a section heading. A short crimson rule introduces collection and media labels. Reserve bright crimson for emphasis, active navigation, focus and progress; ivory fills identify the primary action or selected status. Use silver for secondary information and graphite for separators.

- **Entrance.** Keep the horizontal masthead and iPhone safe-area tabs. Frame the Core beside the statement on desktop, between statement and search on phones. Four linked totals remain in reading order. Currently Watching uses one wide still, a pair, or a lead with two companions on wide screens; on phones it is a touch-scrollable strip. Season lines use only the existing tracked-season fraction, never an estimate.
- **Shelves.** Film posters, landscape TV stills and uncropped console covers share a caption baseline and a denser Compact option. Status text stays below the artwork. Steam keeps its separate index, editable statuses, sync disclosure and independent filters. The Perfect Games plate distinguishes verified and previously verified progress. Never render an achievement bar without the known counts and positive total used by the text.
- **Details.** Keep the close button and title reachable in a scrolling sheet. A portrait may rise into the fade of its canonical backdrop. On phones the poster and inscription share a row, with the synopsis and actions below. The archive label flows above status choices, never over artwork or facts. Keep refresh and removal apart, with the existing explicit confirmation. Search retains its own scrollport and viewport sizing; Settings uses numbered sections.
- **Motion.** Brief scene fades and artwork transitions accompany the existing 280 ms collection entrance. Neither filtering nor opening a dialog waits for motion. Both system reduced motion and the workspace pause suppress transitions and artwork flights.

For local review use the [safe mocked owner preview](../README.md#run-locally) with empty production configuration. The review does not change data, provider behavior, installation or deployment.

## Phase 11E — The Memory Core

The approved [11D.2 Signature Experience](../prototypes/memory-core/README.md#phase-11d2--signature-experience) is the authoritative reference. The earlier Image Gateway guidance below is historical. Keep the approved palette: Absolute Black `#050505`, Obsidian `#101012`, Crimson `#D21335`, Ivory `#F0EDE7`, Silver `#A0A0A5` and Graphite `#28282C`. Use locally bundled STIX Two Text regular and italic ([SIL Open Font License](../public/STIX-OFL.txt)) with system sans-serif for controls and monospace for archival labels. The install mark comes from the approved prototype.

The Origin contains no archive data. Overview leads with “Everything leaves a trace.”, the folded Core, linked collection totals and real Currently Watching artwork. Desktop places the artwork beside the editorial headline; on iPhone it sits between the headline and search, above a two-by-two metrics index and safe-area tab bar. Supporting existing archive queues remain below. Movies and Xbox / PlayStation use portrait shelves; TV favors provider backdrops in landscape frames while keeping canonical poster/backdrop roles in details. Compact increases shelf density without changing filters, sorting or Steam. Steam retains a separate index and has an expandable synchronization panel so the index can be reached without scrolling past operational telemetry.

The approved particle geometry provides origin, overview, movie, TV, games and quiet settings forms. Settings ends in a projected still. Pausing motion, system reduced motion or a WebGL failure also exposes the paint from the same deterministic geometry. Dialogs suspend the stage; artwork is not a dependency of any action or route. Gallery/Compact and the motion preference are in memory, scoped to the current workspace.

Phase 11F keeps the Overview and Origin hero compositions. Collection and Settings headings use dedicated copy and artwork tracks, stacked on phones; the artwork stays within its own track during transitions. Collection controls share a 44px baseline with a visible focus ring and wrap without compressing target sizes. The media watchlist and manual console queues remain separate. The Settings motion preference uses a native checkbox styled as a switch, and restore review sits in a separate panel without altering confirmation.

Game details carry the Memory Core typography into a feature sheet: a title with negative space, a framed portrait cover against the fading canonical backdrop, and quiet release, genre and platform facts. On phones the cover shares a row with the title above a single reading column. Steam playtime spans the sheet; achievement progress has its own inscription, with unlock state and rarity kept readable in the achievement register. Perfect Games uses portrait artwork and an ivory serif verification label with a restrained crimson medal. Current and previously verified completions remain distinct, and the editable manual status is separate from the achievement record.

Console and Steam shelves give artwork a larger plate without stretching landscape fallbacks. On iPhone the title and telemetry get their own reading area, with Steam status below rather than beside the title. Detail actions use a 44px baseline: membership and selected statuses first, metadata refresh second, and destructive removal in a separate row with explicit confirmation. Ivory Xbox and PlayStation marks identify personal memberships alongside readable status text; native controls retain text labels and provider catalog platforms remain metadata. Overview omits Recently Added and Backlog without changing the Memory Core.

Collection results enter together over 280ms with a 7px rise and ease-out. Controls remain still, and revealing another batch animates only the new items. Disable this entrance both for system reduced motion and when the workspace motion preference is paused.

## Historical visual system — Image Gateway

The owner approved Képkapu (Image Gateway) in Phase 4C.1. The [desktop](references/gateway-desktop.png) and [iPhone](references/gateway-iphone.png) concepts are the authoritative visual references, not screenshots of the shipped application. Their counts, titles and images illustrate layout; use real saved collection data and artwork in the product.

This design system guides functional development until the separate [Phase 11 overhaul](ROADMAP.md). IGDB details extend the existing cinematic detail layout with canonical cover and background artwork, genre and platform labels, and the same status/confirmation controls used elsewhere in the archive. The Games gallery reuses archive poster tiles. Missing or failed backgrounds leave the cover-led layout; failed covers retain the existing artwork fallback. The owner-reported crop for Clair Obscur: Expedition 33 is deferred to Phase 11; this phase does not change artwork selection or framing.

## Materials and hierarchy

Use Obsidian Black (#080809) for negative space and Carbon Black (#121214) for reading surfaces. Deep Crimson (#8B0000) belongs to oversized editorial serif branding; Signature Crimson (#D90429) marks selected navigation with an underline. Use Crimson Light (#FF334F) or Platinum White (#F5F5F5) for readable labels. Silver is a material formed by monochromatic point density and grazing light, not another brand accent. No neon glow, gaming chrome or conventional SaaS card grids.

Desktop: horizontal navigation and search above a diagonal, hollow frame. Oversized VAULT lettering passes behind the near edge and in front of the far edge. Leave black space around the collection counts. Give Currently watching one wide still; Recently added, Watchlist and Currently playing form a smaller editorial index. Selecting a title opens details, not playback.

iPhone: look into the aperture rather than scaling the desktop composition. Place counts in the quiet left field, search between sculpture and artwork, and titles in a single reading column above safe-area bottom navigation. Keep actual media colors; if artwork is missing retain the readable title and existing fallback. Keep empty, loading and unavailable states distinct. Steam telemetry and manual status remain separate; unknown never means zero.

## Rendering and interaction

For the future procedural sculpture, sample a rectangular perimeter and repeat it in depth with a small rotation and offset at each section. Draw contours and a deterministic subset of silver points from the same geometry; let one edge dissolve. Sandwich only decorative wordmark fragments between depth layers. Never put navigation, statistics or media titles into the canvas.

Start with separate composed stills for desktop and iPhone. Use the still for reduced motion, unavailable WebGL or context loss. Search, navigation and details must work immediately by keyboard and touch, with visible focus, comfortable targets and readable contrast. Optional fine-pointer grazing light must not move hit targets. Optional transitions may carry the selected artwork into details or expand search; on dismissal restore focus to the invoking control.

Lazy-load the renderer, cap pixel ratio and point count, draw on demand and suspend offscreen or in hidden tabs. Prefer the still on iPhone until physical Safari profiling supports enhancement. No continuous simulation or postprocessing is necessary. For each authorized implementation slice compare both browser compositions against the originals; emulation is not physical-device acceptance.

## Phase 4C.6 finish

The workspace uses the official Obsidian, Carbon, Deep Crimson, Signature Crimson and Platinum roles. Display typography prefers installed editorial serif faces (including Didot/Bodoni on supported systems) and falls back locally; it makes no external font request. Functional controls use a separate system sans-serif stack.

The Image Gateway geometry remains deterministic and dependency-free. Its desktop contours have a softer left edge, stronger asymmetric perspective and dispersed silver grains; the portrait composition remains an independent static print. Regenerated prints stay within the established grain and vertex-buffer budgets. The neutral missing-artwork treatment uses monochrome aperture contours rather than a landscape. Keep the approved reference images unchanged.

Collection controls remain unboxed editorial tabs, with a horizontally scrollable status row and adjacent sort control on narrow screens. The five labeled mobile destinations stay fixed above the safe area, while main content reserves space beneath them. Search and detail controls remain semantic HTML outside the decorative renderer.

## Phase 4C.7 motion and artwork

The desktop print and live foreground respond in opposite directions, with depth-dependent movement across the veil, threads and grains. Grazing silver light follows the pointer without moving controls. A 420 ms reveal leads into a short breath; later breaths last 3.2 s, target at most 18 submissions per second while settled, and leave ten seconds with no scheduled drawing between bursts. Pointer response uses display-synchronized rendering only until the sculpture settles. Keep the existing buffer, point and DPR caps.

The portrait Gateway moves its two independent engraved plates in opposite directions with scroll and briefly offsets them under touch. It settles on touch release or cancellation without capturing gestures, using WebGL or running a continuous mobile animation. Both enhancements suspend when hidden, offscreen or behind a dialog. Reduced motion uses the unshifted prints; WebGL failure or context loss exposes the desktop print.

An entry point never sets the settled media detail artwork. Use the canonical portrait poster and, when available, a separate landscape backdrop with its original colors. A missing or failed backdrop leaves the portrait-led detail. Move only matching assets between like roles; fade the canonical destination instead of enlarging a cropped dashboard thumbnail. Keep media status separate from refresh/removal, and keep the close control available without overlaying season actions.

## Phase 8A installation

The Home Screen and installed browser app use the provisional VAULT mark with Obsidian chrome. The launch shell, archive and archive dialogs account for safe-area insets; fullscreen search continues to track the visible viewport when the keyboard opens. Test physical Safari and Home Screen behavior separately from the browser profiles. This is not the Phase 11 identity.

### Game artwork plates

Keep the existing frames, typography and interactions. Center game covers
with proportional scale-down: show the whole cover without stretching,
cropping, or forcing a small source to fill the plate. Keep landscape and
icon fallbacks centered and visually distinct from cover art. Decorative
detail backgrounds retain their separate cover crop and fade. Game covers
do not enlarge on hover or focus; surrounding affordances remain intact.
Game detail transitions fade to the canonical artwork rather than magnifying
the launching card's thumbnail. These rules do not change movie or TV art.
