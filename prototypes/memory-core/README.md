# VAULT — The Memory Core

Phase 11D is a standalone design prototype, not an update to the VAULT application. It runs on in-memory fixtures; reload or sign out to reset collection changes. The 213 movies, 51 series and 88 Steam games are illustrative overview totals, not the size of the sample shelves. The Perfect Games shelf contains seven entries with complete achievement snapshots.

## Run locally

From the repository root with its locked dependencies installed (`npm ci` if needed):

```sh
npx --no-install vite build --config prototypes/memory-core/vite.config.ts &&
  npx --no-install vite preview --config prototypes/memory-core/vite.config.ts
```

Open <http://127.0.0.1:4174/> and select **Sign in with GitHub** for demo access. The config requires that loopback port and does not fall back to another one. It disables env-file loading, uses no production public directory and serves a separate build output in the ignored dependency cache. No credentials, persistent storage, Auth client, provider traffic, service worker, or real backup/import are used. Stop with Ctrl+C before running either Playwright suite on the same host, since both reserve port 4174.

## Interaction inventory

| View          | Interactions                                                                                                                                                                                                                                               |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The Origin    | Simulated entry, live Memory Core, pause; no collection information before entry.                                                                                                                                                                          |
| Overview      | Four linked totals, global search, active TV rail with saved season progress.                                                                                                                                                                              |
| Movies        | Poster shelf with text, status and sort controls; movie details, status edit and scoped catalog add.                                                                                                                                                       |
| TV Shows      | Landscape series shelf and details; separate status and season-by-season watched controls; scoped catalog add.                                                                                                                                             |
| Games         | Independent My Collection and Steam Collection, each with its own search/filter/status flow. Steam also has playtime, recent activity, locked/unlocked achievements, rarity, unknown data, a seven-title Perfect Games view and repeatable simulated sync. |
| Global search | Button or Ctrl/⌘+K; grouped synthetic titles; catalog candidates can be added from details. Escape/close and browser Back return to the previous state. No-results and empty states are distinct.                                                          |
| Settings      | Simulated account/sign-out, contrast and motion controls, a preview/cancel/download flow for synthetic JSON only.                                                                                                                                          |

## Art direction

| Input                     | Interpretation in VAULT                                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 01 · Accademia del Lusso  | Black negative space and narrow crimson accents isolate the object rather than tinting the whole interface.       |
| 02 · IZUM.STUDY           | Organic point surfaces become two pinched, twisting membranes; mobile gives the object its own vertical stage.    |
| 03 · Immersive Garden     | Monumental serif scale and asymmetric typography–object balance establish the gallery-like opening.               |
| 04 · Reminiscence         | Drifting grains, quiet breathing, and light falloff suggest fragments suspended in depth.                         |
| 05 · Point Cloud Portrait | Fine fibers and brighter seams build one recognizable silhouette from discrete points rather than solid surfaces. |
| 06 · LE:MMA               | A confident VAULT wordmark and restrained grotesk-style control typography contrast with the sculpture.           |
| 07 · Digital City         | Perspective and the overlap of near/far layers give the sculpture spatial depth without copying city geometry.    |

The supplied reference images are not bundled. The built-in image generator produced a concept board (black editorial archive, folded ivory/crimson point sculpture, paired desktop and mobile layouts) and a 4×3 sheet of original fictional cinema stills, cropped into the twelve local WebP plates. Local STIX Two Text regular/italic is distributed with its [SIL Open Font License](src/art/fonts/OFL.txt). The Core itself is original WebGL code: seeded particles, vertex deformation, pointer parallax and perspective, plus a canvas still from the same geometry. It limits density, resolution and frame rate on phones, and suspends motion offscreen, in hidden tabs and behind archive dialogs.

## Verification and owner review

```sh
npx --no-install tsc -p prototypes/memory-core/tsconfig.json
MEMORY_CORE_CAPTURE=1 npx --no-install playwright test -c prototypes/memory-core/playwright.config.ts
```

Screenshots are in the Git-ignored [capture directory](../../test-results/memory-core-screenshots), organized by Chromium 1440×900 / 1920×1080 and iPhone-profile WebKit 390×844 / 430×932. The visual pass compared typography, composition, copy hierarchy, artwork/framing, color/contrast and mobile navigation to the references and [supporting concept](../../test-results/memory-core-screenshots/concept-board.png). It tightened the desktop hero, strengthened the lit folds, bundled a consistent serif face, and kept the detail close control available while scrolling. The fresh concept is a visual aid, not an approved layout. Intentional deviations are season-only progress, separate Steam identities, a clear demo sign-in, and no concept-only episode rows, notes, or unrelated settings.

The captures are viewport screenshots. The iPhone tests run browser profiles, not physical devices: Safari keyboard/visual viewport behavior with the real iOS keyboard, motion smoothness, thermal/battery use, and visual acceptance still require the owner's device review. Provider attribution placement is illustrative. No live integrations, CI, or deployment were part of 11D. Owner approval is requested for the signature sculpture and its default motion, the desktop/mobile hierarchy, and the collection/detail treatments before any Phase 11E work.

Verification on `creative/memory-core` (`e627092`): formatting, lint, both strict TypeScript/build checks, and 125 Vitest tests passed. In a network-disabled Playwright container, the prototype passed 12 desktop and 10 iPhone-profile cases (two Chromium-only context-loss tests skipped on WebKit). The unchanged VAULT suite passed 40 desktop and 38 iPhone-profile cases (two pre-existing desktop-only skips). The prototype build emits non-blocking bundler notices for Lucide's module directives; the browser suites observed no console errors or unexpected network requests in the prototype.

Git scope: new files under this directory only — isolated entry/configs, feature and renderer source, styles, local art/fonts, verification and these notes. Browser captures, dependency cache and build outputs are ignored. No production files were changed, and nothing was staged or committed.

## Phase 11D.1 — Premium visual and interaction polish

The existing routes, archive fixtures and media stills are unchanged. Instead of adding a new hero layout, internal pages carry a quieter impression of the same sculpture behind their existing headings.

| Surface                                  | Sculpture character                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------ |
| Origin                                   | Taller folds, stronger highlights and the broadest breath.               |
| Overview                                 | The original silhouette with slower, shallower movement.                 |
| Movies                                   | Lower, elongated ribbons with longer synchronized waves.                 |
| TV Shows                                 | Three depth layers with staggered wave phases.                           |
| Games, including Steam and Perfect Games | Denser engraved grain, tighter turns and quicker, restrained movement.   |
| Settings                                 | Dimmed static impression; the renderer never starts WebGL on this route. |

A shared preset drives geometry, luminance, cadence and the matching still. No second renderer, animated overlays on cards, or additional assets or dependencies were added. The new card treatment uses a fine perimeter, short crimson status ticks and quiet optical drift. Search keeps its native dialog and introduces an optically separated backdrop, a focused crimson rule, three browse links and up to four recent queries kept in the current demo session only. Selecting a result or pressing Enter records the query; choosing a recent term restores it. Settings now uses a more legible section grid, native checkbox semantics with visible switches, and a distinct snapshot-export surface.

Visual review compared the previous pass in [11D baseline captures](../../test-results/memory-core-11d-baseline) to the [11D.1 captures](../../test-results/memory-core-screenshots). The red/black cut still draws on Accademia del Lusso; the variant geometry extends IZUM.STUDY's folded point language; the existing serif scale and negative space honor Immersive Garden. The dimmed search threshold borrows Reminiscence's atmosphere, the tighter Games grain takes cues from Point Cloud Portrait, the nav still carries LE:MMA's clean wordmark/utility contrast, and TV uses Digital City's layered separation without copying its geometry.

No change to the deployed app is authorized by this polish pass. Physical iPhone testing is still needed for real keyboard occlusion, Safari GPU behavior and battery use. Phase 11E has not started.

**11D.1 file inventory:** [composition and route focus](src/app/main.tsx), [Core component](src/features/MemoryCore.tsx), [renderer/presets](src/features/sculpture.ts), [collection headers and rows](src/features/Gallery.tsx), [media tiles](src/features/Media.tsx), [search dialog](src/features/ArchiveSearch.tsx), [Settings](src/features/Settings.tsx), [shared styles](src/styles/core.css), [browser verification](tests/archive.spec.ts), and this README.

**11D.1 verification:** prototype and repository strict TypeScript/build, ESLint, Prettier, and 125 Vitest tests passed. The network-disabled prototype Playwright run passed 26 tests across the same four viewports, with two intentional Chromium-only context-loss skips on WebKit. All four Settings tests passed again after the last mobile spacing/copy adjustment. The run covered keyboard focus through search and nested details, route focus on browse, keyboard toggles, reduced motion, fallback, context loss, zero unexpected requests or console errors, and no document overflow in the captured states. The 56 final screenshots were checked at their target sizes; this is not physical iPhone or full accessibility conformance testing.

## Phase 11D.2 — Signature Experience

The same archive, visual palette, typography, tagline and metrics remain in place. The signature form now reads as two folded membranes with a luminous spine. The samples are stratified along the sweep and concentrate at inner ridges. Surface-normal lighting, illuminated lips and close/far perspective make the center legible without adding bloom or scattering more points. Crimson and ivory follow the folds; a slow impulse travels along them independently of the eased local pointer displacement.

- **Visual references:** precise surface sampling comes from IZUM.STUDY; the crimson silhouette and negative space from Accademia del Lusso; restrained internal light from Reminiscence; and the visible ridges joining a coherent object from Point Cloud Portrait. Immersive Garden informs the title-to-sculpture scale, LE:MMA the utility navigation around expressive type, and Digital City the depth separation of the layered TV form.
- **Renderer:** one app-level canvas and WebGL context move between the existing layout slots. Each fixed grain ID has two attribute snapshots; the shader mixes shape, luminance, pigment and occupancy. On interruption the current interpolation becomes the next starting point, not a queued transition. A matching 820 ms layout-space move aligns the previous plate to the new slot without delaying routing or moving controls. A smaller section submits fewer points once its blend settles. Settings settles into a projected canvas print from the same geometry and stops WebGL draws. Pause, reduced motion and context loss switch to that preset's print; background/offscreen states cancel the draw loop. Listeners, observers, GPU buffers, shaders and scheduled work are released on teardown. The Origin/Overview breathing time survives navigation.
- **Archive density:** Gallery remains the default. Movies, TV Shows and My Collection share one session-only density preference; Steam and Perfect Games retain their index. Compact uses seven or eight poster columns at the tested desktop widths and three on phones; TV uses wider landscape cards (two across in Compact on iPhone). Tab and keyboard focus remain usable. Movies show a synthetic stress archive of 264 titles at <http://127.0.0.1:4174/?stress=1>; normal preview is unchanged. The grid releases 48 titles at a time, focuses the first newly shown card, and searches/sorts the entire collection regardless of how many cards are mounted. Artwork loads lazily beyond the first visible cards. Missing plates and long titles are intentionally included in the stress data.
- **Details:** preserved dialog and save behavior with clearer imagery, metadata, season rows, status controls and a separate Steam telemetry plate. Discard resets only unsaved changes and returns focus to the status field. Unavailable data still reads as unavailable, never as zero.

**Visual evidence:** [11D.2 captures](../../test-results/memory-core-11d2-screenshots), [desktop before/after — 11D, 11D.1, 11D.2](../../test-results/memory-core-11d2-screenshots/comparison/overview-11d-11d1-11d2.jpg), [iPhone before/after](../../test-results/memory-core-11d2-screenshots/comparison/iphone-11d-11d1-11d2.jpg), [morph sequence](../../test-results/memory-core-11d2-screenshots/morph). [11D](../../test-results/memory-core-11d-baseline) and [11D.1](../../test-results/memory-core-11d1-baseline) captures remain unmodified. For captures set `MEMORY_CORE_CAPTURE=1` when running the prototype Playwright command above.

**Files touched:** [application composition](src/app/main.tsx), [Core host and slot](src/features/MemoryCore.tsx), [geometry](src/features/coreGeometry.ts), [renderer](src/features/sculpture.ts), [archive fixtures](src/features/archive.ts), [gallery](src/features/Gallery.tsx), [media](src/features/Media.tsx), [details](src/features/Detail.tsx), [styles](src/styles/core.css), [browser verification](tests/archive.spec.ts) and this README.

**Limits and owner review:** iPhone emulation is not a physical Safari GPU, battery or keyboard-occlusion check. The stage takes its density/DPR budget at startup; resize redraws using that budget. The transition evidence is a series of captured frames rather than a calibrated animation timing recording. Approve the signature silhouette and motion, the Compact density with Gallery as default, and the refreshed museum-style details before authorizing 11E.

**Measured renderer sample (11D.1 → 11D.2).** Same network-disabled Chromium/SwiftShader build environment, 1.75 s steady-state samples, identical viewport and DPR per paired run. Counts are submitted points per draw, not opaque pixels or GPU time.

| Measurement                                                                          |          1440 × 900 | 390 × 844 Chromium profile |
| ------------------------------------------------------------------------------------ | ------------------: | -------------------------: |
| Overview submitted points                                                            |     12,400 → 10,260 |              6,200 → 5,130 |
| Movies submitted points                                                              |       8,100 → 8,100 |              4,050 → 4,050 |
| Observed Overview / Movies draws per second                                          | about 20 → about 20 |        about 20 → about 20 |
| Distinct drawing WebGL contexts (Origin → Overview → Movies → TV → Games → Settings) |               5 → 1 |                      5 → 1 |
| Settings steady-state draws per second                                               |               0 → 0 |                      0 → 0 |

The morph budget caps at 10,800 grains desktop and 5,400 on the mobile profile, then submits only the active part of the destination field. DPR caps are 1.55 and 1.25. Active scheduling targets 22–30 draws/s on desktop and at most 24 on mobile. These observations measure scheduling and submission, not energy consumption or actual device frame rate.

**11D.2 verification:** formatting, ESLint, prototype strict TypeScript and build, the unchanged repository build, and all 125 Vitest tests passed. The network-disabled prototype Playwright run passed 34 cases across 1440 × 900, 1920 × 1080, 390 × 844 and 430 × 932. Two existing Chromium-only WebGL injection cases were skipped on WebKit. New coverage checks canvas reuse, interrupted route changes, Back/Forward, reduced-motion navigation, session density, overflow in the captured states, 264-title batching and keyboard focus, missing art, and unsaved-status discard. There were no unexpected external requests or browser console errors. The 72 viewport renders and a three-frame morph sequence were captured outside the deployable tree, and the principal views were compared with both prior phases and all seven references. The `creative/memory-core` branch remains at `e627092` with no changes to tracked production files or the index. Nothing was staged, committed, pushed, merged or deployed.
