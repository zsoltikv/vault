# Phase 11E — The Memory Core

Local implementation on `creative/frontend-overhaul`; pending owner review. The branch started clean at `2b8b18e`, one prototype-only commit above production baseline `e627092`. The [approved 11D.2 reference](../prototypes/memory-core/README.md#phase-11d2--signature-experience) is unchanged. No hosted acceptance is claimed.

## Implementation and changed-file inventory

| Area                            | Files and changes                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public Origin and authorization | [LaunchScreen](../src/features/launch/LaunchScreen.tsx), [OwnerAccess](../src/features/auth/OwnerAccess.tsx) and [App tests](../src/app/App.test.tsx). The owner gate and OAuth behavior are retained; the two art hosts are isolated across that gate.                                                                                                                                                                                                         |
| Overview, collection, search    | [Archive](../src/features/archive/Archive.tsx), [Dashboard](../src/features/archive/Dashboard.tsx), [CollectionShelf](../src/features/archive/CollectionShelf.tsx), [PosterFrame](../src/features/archive/PosterFrame.tsx) and [SearchModal](../src/features/archive/SearchModal.tsx). Keep the existing hash routes and panel history; add `#perfect`. Preserve the smaller production queues below the Overview rail.                                         |
| Steam                           | [SteamCollection](../src/features/steam/SteamCollection.tsx), [GameCollections](../src/features/steam/GameCollections.tsx) and [Steam service](../src/services/steam.ts). AppID, manual status, sync, cooldowns and telemetry remain independent. Overview reads a minimal AppID projection through the existing owner check; Perfect Games uses the existing RLS-protected summary.                                                                            |
| Renderer                        | [Host and slots](../src/features/memory-core/MemoryCore.tsx), [fold geometry](../src/features/memory-core/coreGeometry.ts), [renderer](../src/features/memory-core/sculpture.ts). These replace the old archive gateway implementation and art plates.                                                                                                                                                                                                          |
| Presentation and install        | [Entry styles](../src/main.tsx), [theme](../src/styles/theme.css), [Core composition](../src/styles/memory-core.css), [archive](../src/styles/archive.css), [Steam](../src/styles/steam.css), [local fonts](../src/styles/fonts), [font license](../public/STIX-OFL.txt), [shell](../index.html), [manifest](../public/manifest.webmanifest), and [approved mark](../public/mark.svg) plus its 180, 192, 512 and maskable PNGs. The old horizon art is retired. |
| Verification and docs           | [Playwright specs](../tests/e2e), [preview instructions](../README.md#safe-mocked-owner-preview), [architecture](ARCHITECTURE.md#phase-11e--production-frontend-composition), [design](DESIGN_SYSTEM.md#phase-11e--the-memory-core), [roadmap](ROADMAP.md#phase-11--creative-rebirth), [progress](PROGRESS.md#phase-11e--local-frontend-overhaul) and this report.                                                                                              |

- Test files: [game management](../tests/e2e/game-management.spec.ts), [Origin](../tests/e2e/launch.spec.ts), [movie management and Core rendering](../tests/e2e/movie-management.spec.ts), [owner gate and motion](../tests/e2e/owner-access.spec.ts), [Phase 11E scenarios and captures](../tests/e2e/phase-11e.spec.ts), [PWA](../tests/e2e/pwa.spec.ts), [search](../tests/e2e/tmdb-search.spec.ts), and [TV management](../tests/e2e/tv-management.spec.ts).
- Removed files: `src/features/archive/gateway/` (`ImageGateway.tsx`, `activity.ts`, `geometry.ts`, `renderer.ts`, `portrait-far.png`, `portrait-near.png`, `wide-far.png`, `wide-near.png`) and `src/styles/horizon.svg`.
- The [install icons](../public) are `icon-180.png`, `icon-192.png`, `icon-512.png` and `icon-maskable.png`. The two [font assets](../src/styles/fonts) are `STIXTwoText-Regular.otf` and `STIXTwoText-Italic.otf`.

## Reference comparison

Compare the two builds with the same synthetic transport fixture, and use the unchanged 11D.2 prototype for composition, typography and visual behavior. Its demo data and artwork are not production assets. The preview intercepts illustration requests with the original fictional artwork for QA only; production routes use their existing provider asset URLs.

Origin and Overview comparison boards (baseline / approved / implementation): [1440 × 900](../test-results/phase-11e/1440x900/comparison.jpg), [1920 × 1080](../test-results/phase-11e/1920x1080/comparison.jpg), [390 × 844](../test-results/phase-11e/390x844/comparison.jpg), [430 × 932](../test-results/phase-11e/430x932/comparison.jpg). [Full-size source captures and other screens](../test-results/phase-11e) are kept outside the deployable tree.

- **Origin and navigation:** same editorial wordmark and serif/italic hierarchy, independent phone stack and five safe-area tabs. Demo entry labels are replaced by actual account states and OAuth.
- **Overview:** same two-plane headline/Core arrangement, divided four-metric strip, and landscape watching rail; fixture values are actual counts, not copied from the prototype. Previous production queues remain reachable after the rail.
- **Collections:** same density and artwork roles, landscape on TV and portraits in Movies/My Collection. Real metadata, filter options, release behavior and selected statuses are kept. Gallery exposes incremental batches without truncating the data set.
- **Steam and Settings:** Steam is a separate list with the existing actionable per-row status. Operational readings and synchronization are in an expandable panel. Settings uses the quiet still and retains the complete backup controls and server restore contract.
- **Search and details:** dark museum-style dialog sheets, standing keyboard focus and canonical imagery. On mobile, search retains the production visual-viewport-sized scroll surface to keep the active input and dismissal accessible. The earlier product has no search history, and none was added.

## Local verification

| Check                                | Result                                                                                                                                                                                                           |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node 22.23.4, locked dependency tree | Prettier, ESLint, strict TypeScript and production build passed.                                                                                                                                                 |
| Vitest                               | 125 passed, including the existing isolated DB and provider-contract regressions.                                                                                                                                |
| Playwright Chromium                  | 41 passed in the full desktop suite.                                                                                                                                                                             |
| Playwright iPhone-profile WebKit     | 40 passed across split runs. The Chromium-only forced WebGL context-loss/restore injection was intentionally skipped. WebKit exercised the still fallback, live touch response, reduced motion and PWA behavior. |
| Visual/focused fixture run           | Both browser runs passed. The fixture blocks unexpected network requests and asserts no app console errors. 100 PNGs were captured at the four exact CSS viewport sizes.                                         |

Coverage includes mocked OAuth cancellation/owner denial/expiry and session isolation; history, focus and dialogs; TMDB and IGDB add and detail flows; movie status and TV season progress; independent manual and Steam status; Steam telemetry and synchronization; backup download, preview and restore; gallery stress, caching, updates and offline recovery. Earlier runs exposed selector and WebKit history-focus differences and hit local harness time limits; the relevant cases were rerun after corrections. The standalone PostgreSQL lock rehearsal, CI and live providers were not exercised in this frontend phase.

The 390 × 844 **prototype Origin** reference uses Chromium with the iPhone viewport because WebKit painted the unchanged prototype’s wordmark black at that size. The application’s iPhone captures and the other phone reference views use WebKit.

## Renderer observations

The browser tests measure submissions rather than GPU time. Using the bundled Playwright browsers with fixture transport:

| Sample                           | Steady-state observation                                                                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Chromium, 1440 × 900 Overview    | 33 draws in 1.75 s with three test workers (16 under the earlier run load); 10,260 points per draw. Settled Movies submitted 8,100 points.                                     |
| WebKit, 390 × 844 iPhone profile | 37 draws in 1.75 s with two test workers; 451 × 258 backing buffer for the Overview slot. The mobile point budget is 5,400 maximum, with 5,130 configured in settled Overview. |

Chromium verified one authenticated canvas/context through rapid route changes, no submissions while offscreen/hidden or after Settings settled, zero submissions while reduced motion was active, and still/live recovery through forced context loss. The pointer/touch and search suspension tests also ran in WebKit. Numbers reflect two different local workloads, not a browser or device performance comparison.

As in the approved prototype, the host chooses a point and DPR budget at mount (DPR caps: 1.55 desktop, 1.25 mobile). Resizing recomputes framing at that budget; it does not allocate another context or rebalance density mid-session.

## Limits

Local fixtures cover the frontend and test its existing service contracts; they are not a live check of those providers, GitHub OAuth, hosted Pages or Supabase. Physical iPhone Safari and the installed PWA still need keyboard/visual viewport, touch and safe-area ergonomics, installed icon and update verification, context behavior and GPU/thermal testing. Frame submissions are not a measurement of battery use. Phase 6.9 operational checks and Phase 12 security acceptance remain open. No Phase 11F or Phase 12 work was started.

See the [safe mocked startup instructions](../README.md#safe-mocked-owner-preview).
