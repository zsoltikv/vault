# Progress

Phase 1 scope: project documentation, lockfile-based React/Vite tooling, responsive launch artwork and three static collection spaces. The Pages workflow verifies formatting, lint, strict compilation, unit tests, production build and desktop Chromium/iPhone WebKit smoke tests before deployment.

Foundation verification: clean npm ci on Node 22.23.1, zero npm audit findings, Prettier, ESLint, strict TypeScript, Vitest (1/1), production build and Playwright (2/2). Both the desktop Chromium and iPhone 13 WebKit profiles passed direct navigation, reload, overflow and browser-error checks. Fedora required temporary Ubuntu ICU 74 and libjpeg-turbo8 libraries for the Playwright WebKit binary; these are not application dependencies.

Phase 2: owner-only GitHub PKCE and Supabase persistence foundation, SQL migration, role/constraint integration tests, isolated browser auth fixtures and owner provisioning guide. The zero-config deployment remains disconnected. Steam requirements and staged telemetry migrations are documented; no integration or final dashboard was implemented. Hosted OAuth, hosted RLS and physical Safari restoration require the owner to provision and verify the external project.

Phase 2 local verification: Prettier, ESLint, strict TypeScript and both configured-fixture and disconnected production builds passed. Invalid key configuration was rejected. Four Vitest tests passed (one render test and three embedded PostgreSQL integration scenarios); eight browser tests passed across desktop Chromium and iPhone-profile WebKit. Provider traffic in authentication tests was intercepted; no personal records, accounts or credentials were used. Phase 1 history/tracked-path review found no credential signatures or tracked private directories, environment values, build or test output. CI uses updated checkout, Node setup, Pages artifact and deploy actions.

Phase 2 hosted acceptance update (owner report, not automated evidence): GitHub authentication, cloud persistence and restoration after clearing browser storage succeeded. Hosted unauthorized-access verification is still outstanding.

Phase 3 implements the cinematic dashboard, responsive navigation, real collection metrics/queues, searchable and sortable collection views, media detail and season progress, account settings and unavailable integration states. No external catalog or Steam integration. Browser tests use synthetic records and emulated devices; physical iPhone and hosted outsider tests remain separate. Next: film/TV catalog search and editing via the planned owner-protected TMDB adapter.

Phase 3 local verification: formatting, lint, strict compilation and production build passed. All four Vitest tests and fourteen Playwright tests passed. Desktop Chromium and iPhone-profile WebKit exercised owner access, navigation, filtering, empty states, season details and keyboard dialogs, including Escape with a populated search field. Tablet, landscape and narrow viewport overflow checks and reduced-motion checks passed. Desktop/mobile screenshots used synthetic records only.

Phase 4A: TMDB v3 movie/TV search, details, normalized season metadata, bounded caching, verified owner-only Edge access and atomic catalog persistence are implemented in source. Frontend services are not wired into the live UI. No external token, hosted migration or production function deployment was performed. Live provider and hosted authorization acceptance remain manual; follow [TMDB setup](TMDB_SETUP.md).

Phase 4A verification: 23 Vitest checks passed, including mocked Auth/TMDB HTTP and local PostgreSQL migration, RLS, duplicate, refresh and cascade checks. Prettier, ESLint, strict TypeScript, Deno entry-point checking and production build passed. Existing desktop/iPhone-profile Playwright coverage exercises the unchanged archive UI, not a live catalog.

Phase 4A hosted acceptance (owner report, not a local test or CI result): the owner configured TMDB and confirmed GitHub authentication, real movie search, real TV show search and season metadata retrieval. An anonymous Edge Function request returned HTTP 401. Hosted denial with an invalid token and denial for an authenticated non-owner remain unverified.

Phase 4C planning: the project design skill and [design system](DESIGN_SYSTEM.md) establish an experimental black-and-gold gallery direction. The [roadmap](ROADMAP.md) divides the overhaul into independently verifiable slices. No Phase 4B or 4C implementation is part of this milestone.

Phase 4B.1: connected the owner-authorized TMDB service to global search (All, Movies, TV Shows) and movie/TV detail views with season metadata, debounced queries, AbortController cancellation, pagination, archive duplicate detection, rate-limit/unavailable/missing-artwork states, and required TMDB attribution. Preserved local collection search including games; no collection mutations or Phase 4C visual overhaul were added.

Phase 4B.1 local verification: Prettier, ESLint, strict TypeScript, Vitest (28/28), production build, and Playwright desktop Chromium (8/8, including 390x844 mobile viewport checks and synthetic TMDB/Auth mocks) passed. Local Playwright WebKit (iPhone) could not launch on Fedora due to missing `libicudata.so.74`; full Ubuntu Chromium + iPhone WebKit verification runs in CI. Live hosted TMDB UI verification follows deployment.

Phase 4B.2: implemented movie collection management (add from TMDB search results and detail views with Watchlist/Watched statuses, status changes, and explicit-confirmation removal) using the existing typed services and `save_tmdb_details` RPC. Loaded `tmdb_metadata` and `external_identifiers` in `loadArchive` so saved movie cards display posters/metadata and duplicate detection relies strictly on media kind and canonical provider/external identifiers rather than title matching. No TV mutations, season editing, or Phase 4C changes were added.

Phase 4B.2 local verification: Prettier, ESLint, strict TypeScript, Vitest (30/30, including identical-title/different-TMDB-ID regression checks), production build, and Playwright desktop Chromium (10/10, including `390x844` mobile layout inspection and synthetic Supabase/TMDB mutation mocks) passed. Local Playwright WebKit (iPhone) remains blocked on Fedora by missing `libicudata.so.74`; CI verifies Ubuntu Chromium and iPhone WebKit. Live hosted movie mutations remain to be verified by the owner after deployment.

Phase 4B.3: implemented TV show collection management (add from search results and detail views with Watchlist, Watching, and Completed statuses, status changes, confirmed removal, metadata refresh preserving status/progress, and interactive season progress with Specials separated from regular numbered seasons). Preserved manually selected statuses without auto-completing from season progress, using canonical TMDB identifiers for duplicate prevention.

Phase 4B.3 local verification: Prettier, ESLint, strict TypeScript, Vitest (31/31, including `summarizeSeasonProgress` regular/specials separation), production build, and Playwright desktop Chromium (12/12, including `390x844` mobile layout inspection and synthetic TV/season-progress mocks) passed. Local Playwright WebKit (iPhone) remains blocked on Fedora by missing `libicudata.so.74`; CI verifies Ubuntu Chromium and iPhone WebKit. Live hosted TV/season-progress verification follows deployment.

Phase 4B.4: the dashboard now selects its cinematic backdrop from saved movie/TV metadata, preferring a currently watched show and otherwise the newest available saved backdrop; the original local panorama remains visible for empty collections, missing artwork and image-load failures. Recently Added, Currently Watching and the combined movie/TV Watchlist use saved posters and open their media detail views. Game queues and Steam availability remain intact, and dashboard rows/statistics derive from the refreshed owner archive after mutations. Posters remain lazy-loaded, the hero image is prioritized, and its entrance motion is disabled with reduced motion.

Phase 4B.4 local verification: Prettier, ESLint, strict TypeScript, Vitest (34/34), production build and desktop Chromium Playwright (15/15) passed. Synthetic fixtures cover backdrop selection, missing/empty artwork, poster rendering, navigation, no unnecessary catalog request and post-mutation dashboard synchronization. Desktop and 390×844 mobile screenshots were inspected; mobile overflow checks passed. The local iPhone-profile WebKit binary cannot start on Fedora because `libicudata.so.74` is unavailable; native Safari and physical iPhone behavior are not locally verified. No hosted Supabase configuration, migration, live provider request or deployment was changed/performed.

Phase 4B.5: reviewed the existing functional coverage across search, pagination, movie/TV details, collection mutations, canonical TMDB duplicate prevention, season progress, metadata refresh, dashboard synchronization/artwork, missing-artwork and API-error states, responsive/accessibility behavior, TMDB attribution, mocked authentication and local RLS. Added a browser regression proving an in-flight obsolete search is aborted and cannot replace newer results, plus an explicit assertion that a manually selected TV status survives metadata refresh. No application defect was confirmed; no production data, credentials, migrations or hosted configuration were changed.

Phase 4B.5 verification: the focused desktop Chromium TMDB/TV E2E specs passed (4/4), using synthetic Supabase/TMDB fixtures. GitHub Actions run [47737667530](https://github.com/zsoltikv/vault/actions/runs/47737667530) passed on full rerun: format, lint, Vitest (34/34), strict typecheck/build and both-browser Playwright (32/32, desktop Chromium and iPhone-profile WebKit); the Pages deployment succeeded and the published shell returned HTTP 200. Its initial attempt had one 30-second iPhone-profile timeout clicking the movie dashboard card; the complete rerun passed, and no product defect was reproduced. [TMDB setup](TMDB_SETUP.md) continues to distinguish these mocks and local policy tests from hosted acceptance. Outstanding manual checks: hosted invalid/expired-token denial (401), authenticated non-owner denial (403, preferably in controlled staging), and full owner-only hosted acceptance of the deployed Phase 4B flows. The owner-reported Phase 4A provider search and anonymous 401 are not evidence for the unverified cases. Native Safari on a physical iPhone has not been tested; iPhone-profile CI is emulation, and local WebKit remains unavailable on this Fedora host because `libicudata.so.74` is missing.

Phase 4C.1 complete: the owner approved the Crimson / Platinum identity and Képkapu. Both original concept images are preserved in the [design system](DESIGN_SYSTEM.md). This is art-direction acceptance, not browser fidelity, live provider or physical Safari verification. The existing application is unchanged; 4C.2 has not started.

Phase 4C.2: migrated the active interface to Crimson / Platinum and replaced the sidebar with horizontal editorial navigation and safe-area mobile tabs. The dashboard uses real archive counts, saved artwork, a featured watching title and editorial queues. A static contour study reserves the Image Gateway boundary; the procedural sculpture and immersive transitions remain out of scope. The existing dialog search now explicitly focuses its input and restores focus on dismissal. No migrations, dependencies, provider behavior or hosted settings changed.

Visual review uses the approved desktop and iPhone references and Chromium screenshots at 1440×900, 1280×720, 390×844 and 375×667 with synthetic archive data and mock artwork. The navigation, wordmark, statistics, editorial hierarchy and single-column mobile reading order are in place; the simplified contours are not a reproduction of the sculpture. Existing empty messages, game backlog, status/year disambiguation and local artwork fallback remain functional deviations from the concept artwork. Local iPhone-profile WebKit is blocked by missing `libicudata.so.74`; physical Safari and live provider acceptance remain separate.

### Phase 4C.3 — Image Gateway

The dashboard now places the crimson HTML wordmark between two deterministic silver engravings: 92 perspective sections on desktop, 70 with a different camera and fracture density in portrait. Only the near edge is enhanced with WebGL; no runtime library, postprocessing or provider access is required. The compositing mask belongs to each plate, not their common parent, so strands can cross decorative letters without covering counts or controls. Seven Chromium screenshots of the fixture dashboard were inspected against the approved references at 1440×900, 1280×720, 390×844 and 375×667, including pointer, static and reduced-motion states. The fixture media are stand-ins, not live collection artwork.

Mobile and reduced motion use two PNG prints without a WebGL context. Offline regeneration reproduced all four SHA-256 hashes. Far/near transfer file sizes in bytes: desktop 343,530 / 160,498; portrait 201,234 / 179,831. The live foreground uses one static vertex buffer and three draws (veil, threads, grains). At full density the generated buffer is 633,776 bytes: 3,696 triangles, 5,119 line segments and 18,285 points. At lower density it is 467,760 bytes: 3,696 triangles, 5,145 segments and 7,857 points. DPR is capped at 1.5, drawing buffer at 1600×650; measured at 1280×720: 1252×384.

Local headless Chromium used ANGLE/SwiftShader (software). In a single-worker 1440×900 reveal measurement, 24 frame submissions had median / p95 intervals of 16.7 / 24.3 ms; these are draw-submission intervals, not GPU timings. No new point draws occurred in the idle, offscreen and simulated document-hidden observation windows (240 ms each). Real context loss exposed the print; restoration resumed rendering. Live reduced-motion switching, navigation cleanup, search and touch-layout access passed. Local formatting, lint, Vitest (34/34), strict typecheck/build and Chromium Playwright (19/19) passed. Local iPhone WebKit still cannot launch without libicudata.so.74. Physical Safari performance, hosted outsider/security checks and owner-only live acceptance are not established by these tests. No Phase 4C.4 work is included.

### Phase 4C.4 — Cinematic gallery and shared artwork

Movies and TV Shows use open poster shelves with square-edged crops, editorial captions and accessible focus. Selecting a loaded poster or dashboard still carries that same artwork into the detail dialog using a short Web Animations transform and dissolve. The document-wide View Transition API was not used: a single decorative layer keeps the real dialog and its controls live. Missing artwork, reduced motion and unavailable animation use immediate presentation. Same-route browser history closes the detail without resetting filters or sorting; returning restores the originating control and page scroll. Artwork animation is canceled on dismissal, resize, dialog scroll or a motion preference change. Dashboard, collection and search retain their existing content and actions.

Confirmed and corrected the Currently watching mismatch: with no watching entry, the neutral panorama remains but unrelated saved backdrops are no longer shown. The Image Gateway implementation and assets are unchanged. Keep deeper dashboard black, refined high-contrast VAULT type, stronger sculptural perspective, more organic particle dispersion, softer left-edge clipping and more considered empty states for Phase 4C.6.

Verification uses synthetic archive and artwork fixtures, not production collection data. Hosted invalid or expired token denial, authenticated outsider denial, live owner acceptance and physical iPhone Safari remain separate. Phase 4C.3 was pushed at c0e8e04; remote CI and Pages were not verified before this phase (run 47900993428 had a startup failure and was queued for retry during the reported incident).

Local verification: formatting, lint, Vitest (34/34), strict typecheck/production build and Chromium (20/20) passed. Local WebKit launch remains blocked by libicudata.so.74. The gallery and dialog were captured at 1440×900, 1280×720, 390×844 and 375×667, plus a paused intermediate artwork frame. Review checked the unchanged navigation and copy, platinum editorial typography, open poster spacing, artwork continuity and a scrollable mobile composition. The reference images are dashboard concepts, not gallery or detail mockups; real detail metadata and action labels are intentional additions to those concepts.

### Phase 4C.5 — Fullscreen archive search

Search now uses an obsidian native fullscreen dialog: a platinum editorial input, a narrow saved-title index beside the desktop catalog and stacked results with a two-column poster shelf on phones. A fixed exit row sits above the independently scrollable results. The actual visual viewport controls the scene height and offset at normal zoom, with dynamic viewport units and safe-area insets as CSS fallbacks. Reduced motion skips the short entrance, exit and artwork movement.

Same-route browser history closes search or takes the owner from a detail back to the same query, filter, catalog page and scroll position without a new search request. Focus returns to the selected result or the visible search trigger (including a responsive breakpoint change). The 4C.4 shared artwork motion applies to loaded catalog posters; missing art opens directly. The search dialog suspends the obscured Image Gateway via its canvas intersection observer; geometry and shaders are unchanged. Existing TMDB transport, cancellation, local game matching, quick add, statuses, attribution and access controls remain in place.

Visual review uses the dashboard art direction and synthetic Playwright renders, not a new search concept or live collection data. The review covers the obsidian palette, editorial input type, hairline separators, unframed posters, compact mobile stacking and stable close control. At short heights a shallower poster crop keeps captions above the fold longer. The redundant search eyebrow was removed; working search labels, filters and attribution were retained.

Hosted invalid/expired-token denial, authenticated outsider denial, live owner acceptance and physical iPhone Safari (including its physical keyboard/viewport interaction) remain unverified. Local Chromium exercises a simulated keyboard-height change; local WebKit cannot start without libicudata.so.74. The pending Phase 4C.3 and 4C.4 CI/Pages verification and the Phase 4C.6 visual refinements listed above remain separate.

Final local verification: Prettier, ESLint, Vitest (34/34), strict typecheck/production build and Chromium (21/21) passed. Eight screenshots cover empty and populated search at 1440×900, 1280×720, 390×844 and 375×667. The fullscreen regression test covers browser Back, result identity, preserved page/filter/query and scroll, no search refetch after returning from details, focus restoration across a breakpoint, Escape, reduced motion and a simulated 350 px visual viewport.

4C.5 CI follow-up: GitHub Actions run [47907035683](https://github.com/zsoltikv/vault/actions/runs/47907035683) reached Playwright (40 passed, one intentional skip). Its only failure reproduced the 4C.4 iPhone-profile gallery failure: WebKit rejected an early image decode while the lazy poster source was being selected. The gallery test now scrolls the image into view and waits for the expected source to be loaded successfully before opening it. Artwork identity, transition, browser history and focus assertions remain in place. No production behavior changed.

### Phase 4C.6 — Visual refinement and performance pass

Refined the shared palette and installed-font-first editorial typography without remote font requests. Strengthened the Image Gateway's asymmetric contour depth and dispersed grains while preserving its independent portrait print; replaced the mountain artwork fallback with monochrome aperture contours. Dashboard counts now use correct singular/plural labels. Gallery controls, mobile search/navigation, empty states and Settings received responsive hierarchy refinements; search and archive actions remain semantic HTML outside the renderer.

Verification used the approved desktop and iPhone concepts and synthetic Chromium fixtures at desktop, tablet and narrow-phone sizes. Empty/populated dashboards, galleries, Games, Settings, search, missing-artwork and gateway states were visually inspected. Long titles and television filters have narrow-phone overflow/alignment assertions. The gallery browser regression helper scrolls its stable card before checking lazy artwork, avoiding a detached-image race.

Gateway budgets remain below the previous measurements. Desktop live geometry changed from 3,696 triangles / 5,119 segments / 18,285 grains in a 633,776-byte buffer to 3,696 / 4,795 / 17,689 in 613,872 bytes. Lower density changed from 3,696 / 5,145 / 7,857 in 467,760 bytes to 3,696 / 4,828 / 7,650 in 454,304 bytes. The renderer retains three draw calls per frame and zero idle draws. A local isolated SwiftShader reveal recorded 24 frames with 16.7 ms median and 23 ms p95 intervals; concurrent runs varied, so these submission timings are not evidence of physical GPU performance or a stable p95 improvement. The final drawing buffer measured 1,239×346. Regenerating the four prints reproduced identical SHA-256 hashes; their combined size fell from 885,093 to 794,427 bytes (10.2%).

Local verification: `npm run format:check`, `npm run lint`, `npm run test` (34/34), `npm run build` (strict typecheck included) and the complete desktop Chromium suite (22/22) passed. Local iPhone-profile WebKit remains unavailable on this Fedora host because `libicudata.so.74` is missing. GitHub Actions run [47926861581](https://github.com/zsoltikv/vault/actions/runs/47926861581) passed formatting, lint, Vitest (34/34), build and both browser profiles (43 passed, one intentional skip); the Pages deployment succeeded and the published shell returned HTTP 200. CI WebKit is emulation, not physical Safari; physical iPhone Safari and hosted owner/outsider acceptance remain unverified. The fixtures use synthetic data; no credentials, migrations, production records or provider behavior changed.

### Phase 4C.7 — Canonical artwork and living Image Gateway

Preserved the interrupted implementation's artwork-role groundwork, desktop pointer/depth shader, mobile layered transforms and focused regressions. The defect was in the old scene composition: a dashboard row stretched a cropped portrait preview into a persistent landscape header, and the trigger's inferred shape suppressed canonical artwork in the detail. Gallery, dashboard and search now share a canonical poster/backdrop layout. Matching assets can fly between like roles without distortion; dashboard previews fade the canonical destination instead. Missing and failed backdrops leave a poster-led layout. Focus, history and search restoration remain intact.

The desktop sculpture adds depth-dependent parallax and localized silver response while preserving deterministic assets and the static far field. A short reveal leads into recurring 3.2 s breaths (18 submissions/s target when settled) separated by ten seconds without draws. This trades the old indefinite zero-draw idle for bounded recurring activity, without an idle animation-frame loop. Mobile uses scroll and passive touch offsets on the two portrait prints, settles on release/cancel, and has no recurring ambient loop or WebGL. Both modes suspend behind dialogs, offscreen and in hidden documents; reduced motion uses static prints. Context restoration and draw-buffer caps stay in place.

Gallery shelves retain stable, capped poster columns and grouped status/sort controls. The compact mobile detail keeps close reachable during scrolling, gives long overviews the full reading width, and separates status from refresh and confirmed removal without changing seasons or collection semantics. Settings retain the approved editorial layout and provider attribution.

An isolated headless Chromium run measured 25 reveal submissions (16.7 ms median, 16.8 ms p95), followed by 49 sampled ambient submissions averaging 55.65 ms apart. The final concurrent suite measured 25 reveal submissions (16.6 ms median, 17.9 ms p95), then 49 ambient submissions averaging 56.13 ms apart. The 1280×720 drawing buffer was 1239×346, with three draw calls per submission and no new draws during observed 240 ms idle, offscreen and simulated hidden windows. The modal regression also checks no draws in a 250 ms search-overlay window. These are software-rendered submission measurements, not GPU timing or physical iPhone performance.

Visual comparison with the approved references and Phase 4C.6 baseline: preserved the red serif wordmark, silver aperture and independent portrait crop; kept the desktop white counts separate from the sculpture and the mobile counts/search in their original reading order; retained desktop horizontal and safe-area mobile navigation; kept the editorial feature/index hierarchy and unchanged above-the-fold copy. Chromium captures cover 1440×900, 1280×720, 390×844, 375×667, the native 1672×941 desktop reference and the portrait reference's 426×923 CSS equivalent. Artwork and counts in the reviewed captures are synthetic fixture content. Gallery and detail views extend the design system rather than reproducing the dashboard concepts.

The review preserves the already shipped, softer and more horizontal desktop contour and the darker portrait crop rather than redrawing the approved studies. In the 1440×900 browser recording and matching stills, the illuminated lip and silver threads visibly shift during pointer movement and return close to their resting composition. Full-frame normalized image RMSE relative to the resting screenshot was 8.23% under pointer input, 6.62% during the ambient breath and 0.32% after settling. The mobile-sized Chromium recording shows the portrait plates changing position with scroll and settling after touch cancellation, with search still reachable. This browser inspection uses intercepted synthetic provider responses, not signed-in access to the production archive.

Local verification: format, lint, strict typecheck/build, Vitest (34/34) and full desktop Chromium Playwright (25/25) passed. Local WebKit remains unavailable on this Fedora host; iPhone-profile WebKit is run in GitHub Actions.

Delivery: implementation commit `82d3dcf` was pushed to `main`. GitHub Actions run [47956119298](https://github.com/zsoltikv/vault/actions/runs/47956119298) passed the desktop Chromium and iPhone-profile WebKit suites (48 passed, two intentional desktop-WebGL-only skips on iPhone) and deployed to GitHub Pages. The public shell returned HTTP 200 and served the new stylesheet; this check did not sign in or touch collection records.

Outstanding manual acceptance is unchanged: authorized owner flows against hosted services, invalid/expired bearer denial (401), authenticated outsider denial (403), and behavioral/performance acceptance in native Safari on a physical iPhone. No migration, hosted setting, provider credential or production record was changed.

### Phase 5A — Independent game collection identities

Added a context-scoped identity migration and database type changes. Existing movie/TV writes retain their namespace; game records can reference the same IGDB ID without sharing status or ownership. The migration preserves legacy single-platform records and rejects ambiguous mixed-platform entries before any data is changed. Local embedded PostgreSQL regressions cover upgrade, TMDB refresh and duplicate prevention, platform isolation and owner access. No provider integration, UI changes or production migration. Future work: IGDB catalog/manual Games flows, independent Steam integration and Xbox feasibility.

### Phase 5A — IGDB backend

Implemented the owner-authorized IGDB Edge Function, Twitch server-side token lifecycle, bounded catalog search, canonical details and a typed client service. Explicit refresh writes only the shared IGDB catalog using the function's service role; direct client writes are denied, failed refreshes do not touch stored metadata, and stale observations cannot replace newer ones. Store identifiers are catalog hints, never collection aliases or ownership. No UI, Steam or Xbox work was started.

The context foundation at `0e34828` passed [GitHub Actions](https://github.com/zsoltikv/vault/actions/runs/47960359000), including the browser workflow and Pages deployment. The IGDB backend's synthetic tests cover bearer/owner checks, validation, token acquisition and expiry, rate limits, normalization and metadata-only writes with executable PostgreSQL policies. The [deployment guide](IGDB_SETUP.md) records the outstanding owner-approved production migrations, secrets, Edge deployment and live verification. Commit delivery and CI do not apply the Supabase migrations.

Local verification: formatting, lint, 50 Vitest tests (including embedded PostgreSQL), strict frontend typecheck/build, Deno Edge entry typecheck, and 25 desktop Chromium Playwright tests passed. iPhone-profile WebKit is checked in GitHub Actions because the local Fedora host lacks the matching WebKit ICU library. These checks use synthetic data, not live Twitch/IGDB or hosted Supabase.

### Phase 5A — Hosted acceptance (owner report)

Both migrations were applied to production and the IGDB Edge Function is active. The owner verified Twitch authentication, authenticated game search/details, metadata refresh/persistence/retrieval, and HTTP 401 for anonymous and invalid-token requests. Production counts were unchanged: 265 collection entries, 265 external identifiers, 77 season progress records, 265 TMDB metadata records and 98 TMDB season records. The IGDB catalog contains one verified Portal record (ID 71). The owner also confirmed backup restoration, foreign-key integrity, local owner access, local non-owner rejection, registration protection and local migration rehearsal. Hosted expired-token (401) and valid authenticated non-owner (403) tests were **not** performed and remain Phase 10 security acceptance checks.

### Phase 5B.1 — Read-only IGDB search

Fullscreen search adds Games and includes an independent IGDB catalog in All. It uses the authenticated IGDB service with the existing debounce interval, aborts stale requests, and uses the provider's page and continuation flag. Exact-title matches move to the front of the current returned page with stable provider order inside each group; no global relevance claim or cross-page reorder is made. Cards reuse the existing poster layout, with year/artwork fallbacks and no collection actions. Game details, collection mutations, dashboard integration and Steam/Xbox integration are not part of this phase. No production data, migrations, secrets or Edge deployment were changed.

Local verification used synthetic fixtures only: Prettier, ESLint, strict typecheck/production build, Vitest (51/51), and desktop Chromium Playwright (27/27) passed. The Games search layout was visually inspected at 1280 × 720 and 390 × 844 in Chromium. The focused iPhone WebKit run could not launch locally because `libicudata.so.74` is missing; no iPhone WebKit, physical Safari, or hosted UI result is claimed for this commit.

Hosted follow-up: commit `3550717` passed GitHub Actions workflow #26, including deployment. The owner confirmed hosted game search on desktop and a physical iPhone.

### Phase 5B.2 — Read-only IGDB game details

IGDB search results open authenticated canonical details in the existing fullscreen dialog: cover, background, release date, genres, platforms and overview when available. External IDs remain in the normalized response. Back restores the query, category, results page, scroll and originating focus; obsolete detail reads are canceled. No collection writes, metadata refresh or persistence, migration, Edge Function change, or Steam/Xbox integration.

Local verification: format, lint, strict typecheck, Vitest (51/51), production build and desktop Chromium Playwright (29/29) passed. Two new fixture tests cover canonical detail identity, missing and failed artwork, late responses, errors, history/focus and absence of writes. Existing movie and TV regression scenarios passed. Vite emitted a non-fatal main-chunk size warning (500 kB threshold).

Inspected the Chromium fixture renders at 1440 × 900 and 390 × 844 plus the missing-data fallback. The fullscreen view retains the Obsidian/Crimson/Platinum palette, serif title, visible focus, separate landscape and portrait artwork and full-width mobile overview. Removed the redundant title from the body when the catalog title matches. The approved Gateway references describe the dashboard, not a separate detail concept. Local WebKit remains unavailable because `libicudata.so.74` is missing and was not rerun.

The [roadmap](ROADMAP.md) records the owner's functionality-first decision and the deferred Phase 11 visual overhaul. The owner confirmed hosted desktop detail navigation at `8645ba7` and reported an undesirable crop for Clair Obscur: Expedition 33; this is deferred to Phase 11. Physical iPhone Safari and GitHub CI results for this slice are not recorded here. Hosted expired-token (401) and valid authenticated non-owner (403) checks remain Phase 10 items.

### Phase 5B.3 — My Collection and game statuses

The owner can add a game from IGDB details with an explicitly chosen Wishlist, Backlog, Playing or Completed status; switch freely between those values; and confirm or cancel removal. Games → My Collection shows saved poster tiles and statuses. Saved details use persisted normalized metadata independently of live IGDB, with a readable fallback when artwork or metadata is unavailable. Successful mutations reload Supabase data without reloading the page; failed reloads can be retried without repeating the confirmed write.

No schema, RPC, RLS or Edge Function changes. The existing IGDB refresh persists missing shared metadata before the atomic collection/identifier RPC uses its `manual` default. Reads and status/removal queries are scoped to `manual`. The PGlite suite executed deployed SQL with synthetic Auth roles and records, checking owner/non-owner and anonymous behavior, all statuses, duplicate rejection and context isolation. It submitted two competing add calls through a single embedded database (transactions serialized there); separate hosted connections were not exercised. Removing the manual copy left both platform copies, their statuses and identifiers, and the shared IGDB metadata intact. No production data was used or changed.

Local verification: Prettier, ESLint, strict TypeScript, Vitest (52/52) and production build passed. The build with synthetic Supabase configuration retained the existing non-fatal Vite chunk-size warning. Desktop Chromium Playwright passed 31/31 using intercepted synthetic Auth/provider/database responses, including reload and fresh sign-in restoration, pending and duplicate submissions, canceled removal, failed writes/readback, and movie/TV regressions. Browser fixtures do not verify hosted persistence or RLS.

Inspected the Games gallery and saved details in Chromium at 1440 × 900 and 390 × 844 alongside the approved Gateway references. The dashboard references do not specify a Games scene; the new surfaces retain the desktop navigation and iPhone tabs, serif title hierarchy, Crimson/Platinum contrast, separate artwork roles and existing poster shelves. The status controls sit beside the desktop cover rather than below it and wrap on iPhone-sized viewports. No artwork crop changes or local WebKit run.

Phase 5B.3 acceptance: the owner confirmed hosted add, status changes, removal, duplicate prevention, persistence after reload and fresh authentication, physical iPhone operation, and existing movie/TV functionality. GitHub Actions [48091109481](https://github.com/zsoltikv/vault/actions/runs/48091109481) passed verification (including desktop Chromium and iPhone-profile WebKit) and Pages deployment for `65af4e4`. Hosted expired-token (401) and valid authenticated non-owner (403) checks remain open for Phase 10.

### Phase 5B.4 — Game collection integration

The dashboard counts only manual games and shows all four status totals, manual additions in Recently Added, and Playing, Wishlist and Backlog queues. My Collection reuses the archive controls for status filters and Recent, Title and Release date sorting. Both routes use persisted IGDB metadata and existing saved details, keyboard/history return and mutation refresh. Steam and Xbox rows cannot enter these views, even with an identical IGDB ID. No backend changes or new provider requests. The provisional design and deferred Phase 11 overhaul (including the reported artwork crop) are unchanged.

Local verification passed: format check, ESLint, strict TypeScript, Vitest (53/53), production build and desktop Chromium Playwright (32/32), including movie/TV regressions. The fixture-configured production build retained the existing non-fatal Vite chunk-size warning. All verification used a checkout-local snapshot without production environment files, with synthetic fixtures for authenticated flows.

Compared the 1440 × 900 and 390 × 844 Chromium renders with the approved Gateway references: unchanged navigation and search copy, crimson wordmark and silver aperture, dark palette and serif hierarchy, and existing desktop editorial index/mobile reading order. The requested game content changes the queue copy and counts, not the Gateway. On mobile, the game sort control now sits below the filters so Completed remains readable. Keyboard opening, history/focus return and post-mutation refresh passed. No local WebKit run.

Phase 5B.4 acceptance: the owner confirmed all 12 hosted manual acceptance checks, including desktop and physical iPhone use. GitHub Actions [48096358747](https://github.com/zsoltikv/vault/actions/runs/48096358747) passed verification (desktop Chromium and iPhone-profile WebKit) and Pages deployment for `9410541`. The hosted owner report, CI browser results, and local mobile-sized Chromium checks are separate evidence.

### Phase 5B.5 — IGDB functional verification and closure

Reviewed the IGDB handler, catalog and details, manual collection operations, and dashboard against the product contract. Existing tests cover owner-gated search, stable per-page exact-title ranking, pagination and canceled stale requests, canonical details and fallbacks, explicit initial status and all transitions, duplicate and removal confirmation, failed writes/readback, reload and fresh-auth persistence, dashboard counts and queues, filters, keyboard focus and history, responsive behavior, and movie/TV regressions. Added one browser regression for the My Collection sort control: Recent, Title, Release date, missing date last, and return to Recent using only persisted metadata. No product defect was confirmed; no product or backend code changed.

The browser fixtures exclude Steam/Xbox entries with identical IGDB IDs from manual views. Embedded PostgreSQL tests confirm context-scoped uniqueness, RLS and registration protection, and that manual updates/deletion preserve platform entries, identifiers and shared IGDB metadata. This is local evidence, not hosted authorization acceptance.

Local verification passed on synthetic fixtures: format check, ESLint, strict TypeScript, Vitest (53/53, including embedded PostgreSQL), the production build with fixture configuration, and desktop Chromium Playwright (33/33, including mobile-sized Chromium checks). No local WebKit run, new CI result, or deployment for 5B.5. Hosted and physical-iPhone functional acceptance was reported by the owner for the deployed 5B.4 baseline.

Phase 5B implementation is complete and ready for the separately authorized Phase 6. Hosted expired-token HTTP 401 and valid authenticated non-owner HTTP 403 acceptance remain open in Phase 10; do not open production registration. The Clair Obscur: Expedition 33 crop and full design overhaul remain deferred to Phase 11. The non-fatal Vite chunk-size warning remains a Phase 10/12 optimization item.

### Phase 6.1 — Steam API research

Verified research baseline: all 88 library entries exposed total playtime, Windows/Linux/macOS/Deck playtime and a last-played field. Recent activity was zero and two-week playtime fields were absent; absent fields are not stored as zero. Three sampled games returned achievement definitions, personal progress, unlock timestamps and global rarity. Personal game statistics availability varied by game. IGDB's Steam source ID was verified as `1`; exact AppID matching found 80 unique matches, 8 missing and 0 ambiguous. No personal statistic values, provider payloads or credentials are recorded here.

### Phase 6.2 — Steam database architecture

Added isolated Steam profile, AppID library, achievement definitions and progress, optional numeric stats, and checkpointed sync-run storage. The library stores nullable provider observations and an independent user status, with optional canonical IGDB metadata. Existing archive and registration protections are unchanged. No production access or migration, provider calls, frontend changes, or Phase 6.3 work.

Local verification on synthetic fixtures: format check, ESLint, strict TypeScript/build, and Vitest (57/57, including 11 isolated PostgreSQL tests) passed. The database checks cover upgrade preservation, registration, RLS/grants, AppID and mapping constraints, collection isolation, unknown versus zero, and transactional rollback of an invalid sync batch. The pre-existing Vite chunk-size warning remains deferred. No hosted or CI verification was performed.

Playwright passed in desktop Chromium (33/33) and iPhone-profile WebKit (31 passed, 2 desktop-only skips). WebKit ran in an isolated Playwright container because the host lacked compatible libraries. This was emulation, not physical iPhone acceptance.

### Phase 6.3 — Secure Steam backend

Added the owner-only Steam Edge Function and reusable bounded client for profile, library, recent activity, achievement progress, schema, global rarity and game statistics. The configured Steam account cannot be overridden; authorization gates every cache hit and provider request. Normalized output preserves unknown versus zero, and failures expose neither upstream details nor secrets. No migration, persistence, IGDB mapping, frontend changes or sync orchestration.

Local format, lint, strict TypeScript/build and Vitest passed (66/66, including nine Steam tests using only synthetic Supabase and Steam responses). Playwright passed in a network-disabled container: desktop Chromium 33/33; iPhone-profile WebKit 31 passed, two desktop-only skips. No physical iPhone, hosted, CI or live Steam verification; the function was not deployed.

### Phase 6.4 — Steam library synchronization and IGDB mapping

Added an owner-gated manual sync operation and one additive migration for AppID-specific Steam icons and a server-only transactional import RPC. Each request imports up to ten entries. Database leases fence competing requests and stale cursors; only accepted batches advance the checkpoint. Missing/ambiguous mappings do not prevent membership import. Matching uses the verified Steam source and exact AppIDs, shares canonical IGDB metadata without merging Steam rows, and preserves owner statuses and last-known observations. No automatic removal, scheduling, frontend or telemetry synchronization.

Targeted synthetic Edge and embedded PostgreSQL tests passed (28/28), including RPC grants, atomic rollback, lease/cursor rejection, retry, repeated imports, provider errors, and isolation. Full Vitest passed (70/70), along with formatting, lint, strict TypeScript/build and a separate TypeScript check of the Steam Edge entry point using a Deno API declaration. Network-disabled Playwright passed: desktop Chromium 33/33; iPhone-profile WebKit 31 passed, two desktop-only skips. No physical iPhone, hosted, CI or live provider verification; no migration or function was deployed.

### Phase 6.5 — Steam playtime and activity

The existing owner-gated sync now persists per-platform and aggregate Steam minutes and last-played timestamps atomically with each accepted library checkpoint. The final batch replaces the owner-readable recent-activity snapshot only when Steam explicitly confirms a complete list, including an empty one. Missing observations preserve known values, and stale or invalid final batches roll back. Existing statuses and other collection contexts are unchanged.

Synthetic Steam/Edge and embedded PostgreSQL verification passed (15 targeted tests; 72/72 in the full Vitest suite). Format, lint, strict TypeScript/build and the separate Steam Edge entry-point TypeScript check passed. Network-disabled Playwright passed: desktop Chromium 33/33; iPhone-profile WebKit 31 passed with two desktop-only skips. No physical iPhone, hosted, CI or live-provider verification; no migration or function was deployed.

### Phase 6.6A — Steam achievement synchronization

Added a separate owner-authorized achievement sweep for saved Steam AppIDs. One additive migration reuses definition and progress storage, adds the hidden flag and per-AppID availability, and commits accepted observations with the checkpoint. Partial or unavailable data neither overwrites known values nor implies locked progress. The summary requires an exact complete personal snapshot for nonempty completion and Perfect Game calculations. Owner statuses and other collection contexts are unchanged. No production access, deployment, live-provider checks, frontend, personal game statistics, or scheduling.

Local synthetic coverage exercises complete, partial, unsupported, unknown, failed and confirmed-empty results; exact identifiers and AppID isolation; unavailable unlock times and rarity; Perfect Game eligibility; authorization; and rate-limit resume, lease fencing and transaction rollback.

Verification passed: 19 targeted tests and 76 full Vitest tests, formatting, ESLint, strict TypeScript/build, and the separate Steam Edge entry-point TypeScript check. Network-disabled Playwright passed in the local container: desktop Chromium 33/33; iPhone-profile WebKit 31 passed with two desktop-only skips. The host WebKit attempt could not launch due to missing libraries. No physical iPhone, CI, hosted or live-provider verification; the existing Vite chunk-size warning remains.

### Phase 6.6B — Personal Steam game statistics

Added an owner-gated sweep with an independent checkpoint. Exact AppID and statistic identifiers match definitions to numeric observations, including precise decimals and zero. Partial responses only update explicit matched values; missing and failed responses preserve previous observations. No frontend, scheduling, production access, or deployment.

Verification passed: formatting, ESLint, strict TypeScript, production build, and all 77 Vitest tests. Isolated network-disabled Playwright: desktop Chromium 33/33; iPhone-profile WebKit 31 passed with two desktop-only skips.

The Steam Edge entry-point TypeScript check passed using local declarations. Exact decimal parsing was verified in Supabase Edge Runtime v1.77.8. The implementation patch was manually reviewed.

Phase 6.6B local implementation is complete. Final verification was completed manually after the Codex quota was exhausted. CI, hosted deployment, full Edge Runtime integration, live Steam verification and physical iPhone acceptance remain outstanding. The existing Vite chunk-size warning remains deferred.

### Phase 6.7A–B — Steam frontend data and collection

Added owner-authorized persisted Steam reads and a separate Steam Collection under Games. AppID identity, unmapped games, independent statuses (including Unassigned), nullable telemetry and exact decimal statistics are preserved. The current library sync creates a profile row but never persists the display name or avatar; the UI falls back to a generic profile label. No backend, provider or production changes.

Local verification: 24 targeted synthetic and embedded PostgreSQL tests passed, including authorization, exact decimals, isolation and AppID/status behavior. Formatting, lint and strict typecheck passed. The local browser fixture server could not bind under the sandbox; desktop/iPhone visual and full milestone verification remain for 6.7F. No CI or live checks.

### Phase 6.7C–D — Steam game details and telemetry

Added AppID-specific Steam dialogs with saved IGDB metadata, artwork fallbacks, independent status and separate playtime metrics. Achievements and personal statistics show source availability and retained observations, use verified snapshots for Perfect Game, and preserve exact decimal text. The profile name/avatar limitation is unchanged. No synchronization UI or backend work.

Local verification: 28 targeted synthetic and embedded PostgreSQL tests, formatting, ESLint and strict typecheck passed. Focused Playwright navigation/status isolation passed on desktop Chromium and iPhone-sized Chromium; both fixture renders were inspected. Host iPhone-profile WebKit could not launch (missing libicu74 and libjpeg-turbo8). Full desktop Chromium, iPhone WebKit and milestone verification remain mandatory for 6.7F.

### Phase 6.7E–F — Steam synchronization and shelf controls

Added manual library/activity, achievement and statistics synchronization with serialized batches, Retry-After, stop/resume and refresh from saved data. Added Steam-only search, status filtering and title/playtime/last-played/achievement sorting. No backend, deployment or 6.8 work. The profile name/avatar limitation is unchanged; the backend also does not retain a last-successful-sweep timestamp for achievements or statistics, so the UI reports progress and source availability instead.

Final local 6.7 verification passed: formatting, ESLint, strict typecheck, production build and 91/91 Vitest tests. Full Playwright in the lockfile-matched, network-disabled v1.65.2 Docker image: desktop Chromium 35/35; iPhone-profile WebKit 33 passed, two existing desktop-only skips. Inspected both Steam fixture renders and reviewed the full diff for scope, credentials, personal data and regressions. No physical iPhone, CI or live-provider verification; no commit, push or deployment.

### Phase 6.7 follow-up — Steam profile and sweep history

Implemented local follow-up: the final leased library batch saves optional normalized profile metadata without replacing omitted fields or blocking the import on non-rate-limit profile failures. Achievement and statistics sweeps retain their last completed traversal timestamp separately; source availability still describes data completeness. No production access or deployment. Local verification passed: formatting, ESLint, strict TypeScript and Steam Edge typechecks, 94/94 Vitest tests and production build. An intermittent desktop navigation test was corrected by waiting for the Games view and asserting exactly one matching game. Three consecutive targeted runs passed. Final network-disabled Docker Playwright verification: 35/35 desktop Chromium and 33 iPhone-profile WebKit tests passed, with two existing desktop-only skips. No hosted or physical iPhone acceptance yet. Phase 6.8 remains pending.

### Phase 6.8 — Steam POST body compatibility

- The first hosted library synchronization returned HTTP 405.
- Accept empty request streams while rejecting nonempty synchronization bodies. Existing authentication and owner authorization remain unchanged.
- Added six regression tests covering all three synchronization operations.
- Local verification passed: formatting, lint, strict TypeScript, Steam Edge typecheck, 100/100 Vitest tests and production build.
- Hosted verification remains pending.

### Phase 6.8 — Hosted Steam synchronization and readability fix

- Production migrations 003–008 applied successfully after backup and isolated restore verification.
- Restore verification passed: 39 table counts, 40 foreign keys, owner authorization and registration protection.
- Steam Edge v2 resolved the hosted HTTP 405 synchronization failure. Unauthenticated requests return HTTP 401.
- Hosted library import completed with 88 games, profile name, avatar and activity data.
- Achievement sweep processed all 88 games: 75 complete or confirmed empty observations.
- Statistics sweep processed all 88 games: 4 complete or confirmed empty observations.
- Horizon Zero Dawn verified at 79/79 achievements; 7 verified Perfect Games recorded overall.
- CS2 reference counts match: 286 statistic definitions and 178 personal values.
- Existing collection entry count remains 264.
- Corrected achievement card text wrapping using Steam-scoped layout rules without redesigning shared detail views.
- Final local verification passed: formatting, lint, strict TypeScript, production build, 100/100 Vitest tests and 68 Playwright tests, with two existing desktop-only skips.
- Hosted layout acceptance, repeat synchronization, remaining security checks and physical iPhone acceptance are pending.

### Phase 6.8J — Steam integration closure

- Phase 6 implementation and hosted functional acceptance complete.
- Production migrations 003–008 applied; all 10 migration versions match.
- Production backup and isolated restore verified: 39 table counts and 40 foreign keys with no violations.
- Steam Edge v2 active; all three unauthenticated synchronization requests return HTTP 401.
- Synchronization RPCs are restricted to service_role.
- Hosted library: 88 games, with 88 achievement and 88 statistics observations.
- Achievement coverage: 75 complete or confirmed empty observations.
- Statistics coverage: 4 complete or confirmed empty observations.
- Seven verified Perfect Games; Horizon Zero Dawn verified at 79/79 achievements.
- CS2 reference counts match: 286 definitions and 178 personal values.
- Repeat library synchronization preserves independently assigned Steam statuses.
- Existing collection entry count verified at 264 after initial import.
- Final local verification: 100 Vitest tests and 68 Playwright tests passed, with two existing desktop-only skips.
- GitHub verification and Pages deployment passed for 9ca73ed, workflow run 48213394505.
- Desktop acceptance passed. Owner reported physical iPhone functionality acceptable, with aesthetic concerns only.
- Visual refinement remains deferred to Phase 11.
- Hosted expired JWT and authenticated non-owner checks remain deferred to Phase 10. Registration protection must remain enabled.
- Manual resume after rate limiting is functional; improved synchronization convenience may be considered later.
- Existing Vite chunk-size warning remains deferred to Phase 10/12.
- Next milestone: Phase 7 — Xbox integration feasibility.

### Phase 6.9.1 — Steam Personal Statistics retirement

Removed the dedicated UI, reads, Edge operations and upstream player-statistics requests. Added a forward-only migration to remove the statistics tables, RPC and profile checkpoint and history. Library and achievement synchronization continue to use their existing checkpoints and leases. Historical migrations and acceptance records are preserved. Hosted rollout is outside this phase.

Local verification passed on synthetic fixtures: strict TypeScript, ESLint, formatting, production build, 97 Vitest tests and 68 Playwright tests (35 desktop Chromium and 33 iPhone-profile WebKit, with two existing desktop-only skips). The PGlite suite applied the removal to a populated pre-removal schema and ran the surviving synchronization tests after migration.

### Phase 6.9.2 — Automatic Steam synchronization

Implemented the disabled-by-default Cron path, signed Edge entry point, shared database fence and persistent retry state. Both synchronization paths use the existing checkpoint RPCs. Empty authoritative library and zero-item achievement traversals are recorded without forcing the next tick to restart. Hosted setup, recovery and rollback are documented separately. No production or live provider access.

Local verification passed with 107 Vitest tests and 68 Playwright tests (35 desktop Chromium and 33 iPhone-profile WebKit, plus two existing skips). Typecheck, lint, formatting, build and diff checks passed. PGlite verified the migration, checkpoints, expiry, retry eligibility, authorization and install/disable SQL with extension test doubles and real PostgreSQL HMAC signing. Hosted extension behavior, Edge deployment and live provider usage remain pending.

**6.9.2 hardening.** Provider cooldowns are recorded during the batch, and expired outer leases add a five-minute recovery delay without shortening a saved deadline. Daily scheduling uses traversal starts. Batch replies and accepted finalizations can be retried under their existing fences, and zero-item achievement completion is persisted with the claim. Local verification passed with 111 Vitest tests, including the new recovery, timing and finalization cases.

### Phase 6.9.3 — Production rollout and initial hosted acceptance

Production rollout performed on 2026-12-09.

**Backup and database verification**

- Verified the original backup and restored it in an isolated, network-disabled Supabase PostgreSQL environment.
- Restored 48 compatible data tables; five incompatible empty managed-schema COPY blocks were excluded from the restore input.
- Verified 50 foreign-key constraints, owner authorization and registration protection.
- Applied migrations 009 and 010 in isolation and verified 17 retained table fingerprints.
- Corrected restore-specific RPC privileges and aligned scheduler ownership with the hosted postgres role.
- Verified shared lease protection, stale lease rejection, persistent cooldown and idempotent finalization in isolation.
- Created a fresh pre-migration backup and verified all five file checksums. The fresh backup was not independently restore-tested.

**Personal Statistics retirement**

- Published commit 63b51c9. GitHub verification and Pages deployment passed in workflow 48345175083.
- Deployed Steam Edge v3 before removing the retired database objects.
- Owner confirmed hosted collection, details and manual synchronization functionality. The achievement traversal was intentionally left unfinished.
- Authenticated legacy statistics GET and POST operations returned HTTP 400 and 405 respectively.
- Applied production migrations 202612090009 and 202612090010. All 12 migration versions match.
- Verified removal of all three statistics tables, both retired profile columns and the statistics RPC.
- Post-migration counts matched the immediate pre-migration baseline: 264 collection entries, 88 active Steam games, 80 IGDB mappings, 4148 achievement definitions, 4032 achievement progress rows, 88 achievement observations and one recent-activity row.
- Preserved one Completed and 87 Unassigned Steam statuses, the achievement checkpoint and completed-sweep history.

**Automatic Steam synchronization**

- Deployed Steam Edge v4 and Steam Scheduler Edge v1 from babd68e. IGDB v4 and TMDB v6 remained unchanged.
- Both manual synchronization operations and the scheduler rejected unauthenticated requests with HTTP 401.
- Verified all six synchronization RPCs are restricted to service_role among API roles, with scheduler RLS and registration protection enabled.
- Hosted owner manual batches succeeded while automatic scheduling was disabled.
- Manual library progress reached 10/88; achievement progress advanced from 16 to 17.
- Verified pg_cron, pg_net, pgcrypto and Supabase Vault availability.
- Configured independent HMAC signing credentials without committing secret values.
- Hosted signing checks passed: valid signature returned HTTP 200 disabled; tampered and missing signatures returned HTTP 401.
- Confirmed private scheduler and secret storage are not exposed through the Data API.
- Activated the vault-steam-scheduler Cron job under postgres with a five-minute cadence.
- Both automatic refresh intervals are configured for 24 hours.

**Observed automatic execution**

- First automatic batch completed at approximately 17:00 UTC, advancing library progress from 10/88 to 20/88 without an open application.
- Full library traversal completed at 17:35 UTC with 88/88 games processed.
- The scheduler automatically transitioned to the saved achievement checkpoint.
- Hosted HTTP history demonstrated recovery after an earlier connection error.
- Three consecutive transient failures later produced persistent exponential backoff and HTTP 429 cooldown responses.
- By 20:21 UTC, automatic achievement progress had advanced from 29 to 31, HTTP 200 was restored and the failure counter returned to zero.
- Automatic continuation is verified. The exact upstream cause of the repeated failures and whether the bounded fallback was used remain unconfirmed.
- Implementation commit babd68e was published to main. GitHub verification and Pages deployment passed in workflow 48397109068.

**Remaining hosted acceptance**

- [ ] Complete the full automatic achievement traversal.
- [ ] Verify a subsequent idle tick when neither traversal is due.
- [ ] Verify final retained collection data, independent statuses, achievement availability and verified Perfect Games.
- [ ] Verify manual synchronization remains functional after automatic processing and cooldown recovery.
- [ ] Confirm hosted daily start-to-start scheduling and review actual provider and Supabase usage.
- [x] Record the final CI and Pages deployment result for babd68e.
- [ ] Record final hosted acceptance before closing Phase 6.9.

Hosted expired-token and authenticated non-owner verification remains deferred to Phase 10. Registration protection must remain enabled.

Phase 6.9 implementation is complete and deployed. Initial automatic operation and recovery are verified; final hosted acceptance remains pending. No Xbox implementation has started.

### Phase 8A — PWA and iPhone integration

Added install metadata and icons for the provisional identity, a versioned public JavaScript/CSS-only shell cache, network-first document navigation with a connection notice, and safe-area/dynamic viewport adjustments. Tapping inside detail-dialog padding no longer dismisses it. The Supabase SDK session, owner checks, RLS and provider flows are unchanged; private content is not available offline.

Phase 7 is cancelled; PlayStation is excluded. Deferred Xbox cleanup: the historic collection-context migration and its platform constraints, the frontend database context union, context-isolation fixtures, and the historical roadmap/architecture references. The obsolete Settings message was removed; no stored data or schema was changed.

Hosted and physical-iPhone acceptance remain pending. WebKit mocks Auth transport with workers blocked because its intercepted cross-origin fetches from controlled documents bypass the fixture; the dedicated WebKit PWA tests enable real workers. Hosted Safari and the installed app must verify that OAuth returns to the same storage context that started PKCE; the worker does not transfer a verifier or session between contexts. Separate approval is required for 8B. Phase 6.9 still awaits recurring daily scheduling and post-automation manual synchronization verification.

Final local verification at the `84f19ee` baseline plus the uncommitted 8A diff: Prettier, ESLint, strict TypeScript, production build and diff checks passed; Vitest 114/114. In lockfile-matched Playwright v1.65.2 Docker with networking disabled: desktop Chromium 39/39; iPhone-profile WebKit 37 passed, two existing desktop-only Gateway/WebGL skips. Reviewed dashboard, search and detail screenshots; verified worker scope, offline recovery and update activation in both engines, along with synthetic Auth recovery (with the worker active in Chromium). The configured fixture build retains the existing Vite chunk-size warning. No commit, push, CI run, deployment or production access.

### Phase 8B — Hosted acceptance and closure

Completed on 2026-12-10.

**Deployment and verification**

- Published Phase 8A implementation commit 50f7f9c.
- GitHub verification and Pages deployment passed in workflow 48592016068.
- Local implementation verification: 114 Vitest tests passed; 76 Playwright tests passed with two existing desktop-only WebGL skips.
- Verified hosted service worker activation, client control and correct /vault/ scope.
- Inspected the hosted shell cache: three public JavaScript/CSS assets, no private API responses.

**Desktop and physical iPhone acceptance**

- Installed and launched VAULT in standalone mode on Fedora using Brave.
- Resolved the Brave Flatpak desktop shortcut permission issue locally without application code changes.
- Verified physical iPhone Home Screen installation, standalone operation, GitHub OAuth return and session persistence.
- Initial GitHub HTTP 500 errors also affected direct GitHub login over Wi-Fi. Login succeeded over mobile data and the installed application subsequently worked over Wi-Fi. The exact network-related cause was not established.
- The owner reported PASS for all ten final functional acceptance checks: desktop and iPhone offline recovery, safe areas and orientation, keyboard and search, detail interactions, Movies and TV, My Collection and IGDB, Steam and Perfect Games, sign-out and fresh login, and archive restoration after local website-data deletion.

**Hosted application update**

- Published compatibility and release-versioning fix e709959.
- Added mobile-web-app-capable metadata while preserving Apple installation metadata.
- Included HTML and manifest source in the service worker release hash.
- Formatting, lint, typecheck, three focused worker tests and production build passed.
- GitHub verification and Pages deployment passed in workflow 48605834516.
- Verified the new hosted worker installed and waited while the old client remained open.
- Verified natural activation after desktop VAULT windows were closed.
- Verified automatic removal of the previous shell cache without manual cache clearing or forced activation.
- Previous shell version: 747d2e2a03953c16e654.
- New shell version: a3533bf14d07d80e63ea.
- Verified the new metadata and retained authenticated archive access after reopening.
- The hosted release-to-release transition was verified on desktop Brave; local worker update tests also passed in Chromium and WebKit.

**Scope and remaining considerations**

- No production database, provider credentials, authorization policies or Steam scheduler changes.
- Xbox and PlayStation integrations remain excluded.
- Deferred Xbox schema and fixture cleanup remains assigned to Phase 10.
- The existing Vite chunk-size warning remains non-blocking.
- The provisional visual identity remains until Phase 11.
- Comprehensive hosted security acceptance remains assigned to Phase 10.
- Phase 6.9 recurring scheduling and post-automation manual synchronization acceptance remain separately pending.

Phase 8 is complete. Phase 9 — Backup and Restore is the next implementation phase.

### Phase 9A — Backup and restore

Implemented [version 1 archive backup and restore](BACKUP_RESTORE.md) from the `4fbdf2a` baseline. The forward-only migration adds owner-only snapshot, preview and atomic restore RPCs; Settings prepares a private JSON download and requires explicit confirmation after validation and preview. Restore preserves existing conflicting values, remaps matching entry IDs, and requires active library rows for referenced Steam AppIDs without restoring Steam telemetry or operational state.

No production database access, migration application, deployment, commit or push. Hosted and physical iPhone file acceptance are pending 9B authorization. Phase 6.9 recurring scheduling and post-automation manual synchronization acceptance remain open.

Final local verification: Prettier, ESLint, strict TypeScript, production build and diff checks passed; Vitest 119/119. Lockfile-matched, network-disabled Playwright v1.65.2: desktop Chromium 40/40; iPhone-profile WebKit 38 passed with two existing desktop-only Gateway/WebGL skips. Both profiles exercised the Settings download and restore using synthetic transport fixtures; Cache Storage was checked with the worker active in Chromium. Reviewed the desktop and iPhone-profile Settings renders. A separate disposable, network-disabled PostgreSQL 17 run passed the two-connection Steam writer contention test. The configured browser fixture retains the existing Vite chunk-size warning.

### Phase 9B — Hosted acceptance and closure

Completed on 2026-12-10.

**Implementation and local verification**

- Implementation commit: ff75f40.
- Reviewed the complete Phase 9A diff.
- Prettier, ESLint, strict TypeScript, production build and diff checks passed.
- Vitest: 119/119 passed.
- Playwright: 40 desktop Chromium and 38 iPhone-profile WebKit tests passed, with two existing desktop-only WebGL skips.
- Disposable PostgreSQL 17 concurrency verification passed.

**Isolated database acceptance**

- Applied migration 202612100011 in the existing network-isolated Supabase PostgreSQL 17.11 database.
- Verified three owner-checked RPCs and seven private helpers with restricted execution privileges.
- Exported a valid version 1 JSON archive containing 967 records and assigned statuses, totaling 298445 bytes in PostgreSQL JSON representation.
- Verified all 264 collection entries were included.
- Deleted the isolated archive entries and reset the assigned Steam status inside a rollback-only transaction.
- Restored 264 collection entries, 264 identifiers, 264 TMDB metadata rows, 97 TMDB season rows, 77 season progress rows and one Steam status.
- Verified exact export-restore-export equality excluding the export timestamp.
- Verified preservation of Steam telemetry, IGDB cache and scheduler operational state using fingerprints.
- Verified repeated restore idempotence.
- All three RPCs denied the simulated authenticated non-owner.
- Rolled back the test and verified retained counts and Steam fingerprints.
- Manual IGDB and legacy ownership round trips were covered by synthetic tests; the restored production copy contained no eligible records in those buckets.

**Production rollout**

- Created a fresh private pre-migration infrastructure backup.
- Verified all five SQL dump file checksums.
- The fresh dump was not independently restore-tested and separate dumps do not guarantee a shared snapshot.
- The existing circular collection-entry and identifier foreign-key warning remains documented.
- Applied migration 202612100011_archive_backup.sql.
- All 13 local and remote migration versions matched; no pending migrations remained.
- Verified production RPC grants and private helper restrictions.
- Production counts remained at 264 collection entries, 88 active Steam games, one assigned Steam status, 77 season progress rows and 4032 achievement progress rows.
- Published ff75f40; verification and Pages deployment passed in workflow 48616457146.

**Hosted functional and security acceptance**

- Owner reported PASS for all 12 hosted functional acceptance checks.
- Verified desktop JSON export, download, file opening, restore preview, cancellation and malformed JSON rejection.
- Verified physical iPhone Safari and installed Home Screen export, download, preview and cancellation.
- Existing Movies, TV Shows, My Collection and Steam Collection remained functional.
- All three anonymous hosted RPC POST requests returned HTTP 401.
- Owner confirmed successful export and preview HTTP responses and expected no-store headers.
- No production restore was executed; mutation acceptance was performed in isolation.
- Hosted authenticated non-owner HTTP acceptance remains assigned to Phase 10.

**Scope and limitations**

- Format 1 is an unencrypted, unsigned application-level JSON backup, not a Supabase disaster-recovery backup.
- Restore preserves existing conflicting values and adds missing records; it does not delete records or replace the entire database.
- Steam provider telemetry and operational synchronization state are excluded.
- Referenced Steam AppIDs require active destination library rows.
- The existing Vite chunk-size warning remains non-blocking.
- No Xbox or PlayStation integration, provider configuration or Steam scheduler changes.
- Phase 6.9 daily library recurrence and the next achievement traversal start have been observed. Remaining recovery, manual synchronization and usage acceptance are tracked separately.

Phase 9 is complete. Phase 10 — Security Audit and Cleanup is the next implementation phase.

### Phase 10A — Security audit and cleanup

- Audited the browser, Auth, PostgREST, schema/ACLs, Edge providers, Steam Scheduler, backup, PWA and build/supply-chain boundaries. Added a private scheduler replay fence, bounded TMDB responses and parallelism, catalog backoff handling, and precise backup client validation. See [findings and evidence](SECURITY_AUDIT.md).
- Hardened browser HTTP caching, referrers, base URI/plugin policy and CI checkout credentials without changing UI, deployment, account provisioning or provider scope. Removed unused frontend legacy declarations and reused provider helpers.
- Measured the configured largest chunk at 321.29 kB, down from 540.35 kB; combined entry bytes are essentially unchanged. No chunk-size threshold or dependency changes.
- Local verification passed: Prettier, ESLint, strict TypeScript, build, 124/124 Vitest, 40 desktop Chromium and 38 iPhone-profile WebKit tests (two pre-existing desktop-only WebGL skips in the iPhone profile), isolated PostgreSQL 17.11 concurrency, and diff review.
- Production remains at the owner-recorded 13 migrations; migration `202612100012` is local only. No production query, provider request, deployment, commit or push. Phase 10B, Phase 6.9 remaining acceptance and physical iPhone regression remain separately open.

### Phase 10A.1 — Repository cleanup and review follow-up

- Reviewed 155 files and removed one unreachable pointer-motion prototype; narrowed unused exports and corrected active deployment documentation. No dependencies, active assets, stored data, historical migrations or design references removed.
- TMDB reports the effective shared cooldown. The pending scheduler migration now checks freshness after taking its lock; isolated PostgreSQL verifies true same-tick contention, lock-wait expiry, rollback and compatible manual sync.
- Final local checks passed: Prettier, ESLint, strict TypeScript, production build, 125/125 Vitest, 40 desktop Chromium and 38 iPhone-profile WebKit tests with two existing WebGL skips on iPhone, isolated PostgreSQL 17.11, and diff review.
- See the [cleanup inventory and verification](SECURITY_AUDIT.md#phase-10a1--repository-cleanup-and-review-follow-up). No production access, deployment, commit or push; Phase 10B and Phase 6.9 hosted acceptance remain open. No Creative Rebirth work started.

### Phase 10B — Production rollout and acceptance

Completed on 2026-12-10 with owner-approved deferred verification.

- Implementation commit: `b57bca6` (`feat(security): harden VAULT and clean up repository`).
- Final local verification: Prettier, ESLint, strict TypeScript, build, 125/125 Vitest, 40 Chromium and 38 iPhone-profile WebKit passes, two existing desktop-only WebGL skips, and isolated PostgreSQL 17.11 concurrency tests.
- A fresh private infrastructure backup passed all five SHA256 checks. Its compatible data blocks and 13 migration-history entries were restored into a separate network-isolated database. Five empty incompatible managed-schema COPY blocks were excluded. Foreign-key and owner identity checks passed. This was a data restore on an initialized schema, not a complete infrastructure rebuild.
- Migration `202612100012` passed rehearsals on both isolated database copies with retained application fingerprints unchanged. Production migration completed with 14/14 matching versions and a clean post-migration dry run.
- Production counts remained 264 collection entries, 264 identifiers, 77 season progress records, 88 active Steam games, 4148 achievement definitions and 4032 achievement progress rows. Steam statuses remained one Completed and 87 Unassigned.
- Edge deployments completed: TMDB v9, IGDB v7, Steam v7 and Steam Scheduler v4. Existing Cron configuration was preserved.
- At 21:00 Europe/Budapest, the natural scheduler tick initialized the new replay marker during cooldown. At 21:10 it advanced the achievement checkpoint from six to seven, returned HTTP 200 and reset consecutive failures to zero.
- Hosted HTTP checks passed 19/19: anonymous and malformed bearer denial, unsigned scheduler denial, valid owner Edge reads, backup export and preview with no-store, and safe invalid-apply rejection. No successful production restore was executed.
- Production checks confirmed 10 RPC privilege configurations, RLS on all 16 application/private tables, owner-based policies, status-only Steam column UPDATE, private schema restrictions, enabled deferred registration protection and the security-invoker achievement view.
- Controlled non-owner SQL checks passed 19/19 on the isolated restored database: owner predicate denial, zero visible rows across 14 tables and one view, and denial of all three backup RPCs. This is not a real non-owner JWT HTTP test.
- GitHub Actions run `48635793758` passed both verify and deploy jobs. Desktop release `2622c051ab3c9e6a4aff` activated with four matching precached assets, one current cache and the new partial CSP meta policy. The previous cache was removed without manual deletion.
- Earlier desktop and physical iPhone functional checks passed, but the desktop was still using an older release. After the release update and reopening, the owner reported 24/24 final functional checks passed across desktop, physical iPhone Safari and installed iPhone PWA. The exact iPhone release hash was not independently inspected.

The owner approved closing Phase 10 with documented verification limits. Phase 11 Creative Rebirth is the next development phase.

Actual expired-token HTTP tests and valid non-owner HTTP tests remain unverified and are carried forward to Phase 12. Do not weaken production registration or forge production tokens. Other outstanding acceptance-plan details remain subject to final verification.

Phase 6.9 remains independently open for usage review, remaining automatic traversal observation and post-automation manual synchronization acceptance. These do not block Phase 11.

### Phase 11E — Local frontend overhaul

The owner-approved 11D.2 identity is integrated into the application on `creative/frontend-overhaul`, above the unchanged `e627092` production baseline and the prototype-only `2b8b18e` commit. The [local implementation report](PHASE_11E.md) records the affected areas, visual comparison, renderer observations and verification.

Local verification: formatting, lint, strict TypeScript and production build passed; 125 Vitest tests passed. Playwright passed 41 Chromium and 40 iPhone-profile WebKit cases, with one intentional Chromium-only context-loss injection skip on WebKit. Baseline, prototype and application renders were captured at 1440 × 900, 1920 × 1080, 390 × 844 and 430 × 932. This is not physical-device acceptance.

At the 11E checkpoint, owner review, physical iPhone and hosted acceptance remained pending. The prototype, database migrations, Edge Functions, authorization and deployment configuration were not changed. No live provider access, staging, commit, push, merge or deployment. This did not close the Phase 6.9 operational checklist or the deferred Phase 12 security acceptance.

### Phase 11F — Local final polish

The [local acceptance record](PHASE_11F.md) documents the Settings renderer handoff, collection layout and toolbar polish, Overview queues, Settings and backup presentation, and mocked visual checks at four viewports. The two-worker browser suite passed 83 tests, with one intentional Chromium-only context-loss skip on WebKit. The focused renderer case passed 10/10, with zero extra Settings draws after settlement.

Owner review, physical iPhone Safari, installed PWA and hosted production acceptance remain pending. Phase 6.9 operational checks and Phase 12 security acceptance remain open; Phase 12 has not started.

### Phase 12A — Final audit and targeted corrections

See the [audit and verification record](PHASE_12A.md). No P0/P1 findings. Phase 12A.1 corrects retained Steam achievement labels and TV gallery artwork fallback only. Local readiness is conditional; all outstanding operational, production, physical-device and JWT acceptance checks remain open.

### Memory Core — Game Details and Perfect Games polish

The [game presentation refinement](DESIGN_SYSTEM.md#phase-11e--the-memory-core) applies to IGDB search, My Collection and Steam details, and gives Perfect Games a distinct portrait index. Steam synchronization remains available beneath the Perfect Games index. Existing providers, data, manual statuses, verification rules and detail navigation are unchanged.

Local formatting, lint, strict typecheck, production build and 125 Vitest cases passed. The full browser run passed 85 cases (one intentional WebKit skip); two iPhone navigation cases failed during that run and passed in the final 12-case focused rerun on desktop Chromium and iPhone-profile WebKit. Visual review uses synthetic fixtures and does not constitute CI, physical-device, hosted or live-provider acceptance.

### Phase 12H — Final owner acceptance

The owner approved the final design, functionality, iPhone Safari, installed PWA and Signature README.

Automatic Steam synchronization was verified. Manual Steam synchronization and real expired/non-owner JWT HTTP checks were explicitly deferred by the owner and are not release blockers. They are not recorded as passed.

Feature development is complete. Final delivery remains subject to successful CI and deployment.

Everything leaves a trace.

## Post-release maintenance — Console Archive Refinement

Xbox / PlayStation replaces My Collection. One manual title keeps its IGDB identity and optional, independently editable Xbox and PlayStation statuses. Existing platformless titles stay unassigned with their saved status intact. Backlog is retained for compatibility but removed from active workflows. Steam and Perfect Games remain independent; console completion is not Steam verification.

Overview retains Currently Watching, the media watchlist, and console queues and summaries without Recently Added. Detail controls group personal choices and separate refresh from removal. Game artwork plates are larger; playtime and movie runtime use hours and minutes, completion percentages are whole numbers, and Last Played uses Budapest time. Steam AppIDs are internal. No renderer, provider, scheduler, authentication or service worker changes.

The [backup and rollout guide](BACKUP_RESTORE.md#console-archive-rollout) describes the additive migration and conditional version 2 export. Production, hosted providers and physical iPhone were not accessed for this iteration.

Local verification: strict TypeScript and the disconnected production build, ESLint, Prettier, 140 Vitest tests, and `git diff --check` passed. The targeted Playwright follow-up reported 30 passing cases across Chromium and iPhone-profile WebKit; the final console persistence and visual rerun passed 4/4. The PostgreSQL 16 rehearsal initialized all migrations from scratch and passed the two-connection backup/Steam lock test. The embedded PostgreSQL tests covered a populated upgrade, v1/v2 restore, owner/anonymous/non-owner boundaries and merge idempotence. Synthetic renders were reviewed at 1440 × 900, 390 × 844 and 430 × 932. Full GitHub CI and physical-device acceptance remain release steps.

### Platform identity and collection entrances

Personal console memberships use local ivory [Xbox](https://github.com/simple-icons/simple-icons/blob/11.0.0/icons/xbox.svg) and [PlayStation](https://github.com/simple-icons/simple-icons/blob/11.0.0/icons/playstation.svg) symbols from Simple Icons 11.0.0. The collection is released under [CC0 1.0](https://github.com/simple-icons/simple-icons/blob/11.0.0/LICENSE.md); neither entry lists a separate icon license, and the [upstream disclaimer](https://github.com/simple-icons/simple-icons/blob/11.0.0/DISCLAIMER.md) distinguishes the project license from individual brand rights. The marks identify their respective platforms and do not imply endorsement. No catalog metadata or saved memberships changed.

Movies, TV Shows, Xbox / PlayStation, Steam Collection and Perfect Games default to natural Title (A–Z). Shelf results enter over 280ms with a 7px rise; existing cards do not replay when revealing the next batch. The system reduced-motion setting and the existing in-workspace motion preference disable the entrance.

Local verification used synthetic fixtures and a build with empty production Supabase settings. Prettier, ESLint, all 141 Vitest tests, strict TypeScript/Vite build and `git diff --check` passed. The targeted Playwright suites passed 24 cases in Chromium and 23 in iPhone-profile WebKit, with the desktop-only renderer test intentionally skipped on WebKit. Gallery and Compact captures were visually checked in both profiles. No physical iPhone, hosted provider or GitHub CI verification was performed.

### Steam Ignored status

The Steam Collection supports the manual Ignored status, an opt-in hide control and an independent visible result count. Explicit Ignored filtering overrides the hide setting. Library totals, verified Perfect Games and provider synchronization remain independent. The additive migration preserves existing statuses and accepts Ignored in both backup formats without changing restore conflict rules. See the [migration-first rollout](BACKUP_RESTORE.md#steam-ignored-rollout). No production access, migration or deployment was performed.

Movie and TV details keep the archive status in its own row above the status controls. Only catalog result cards overlay the badge on artwork.

## High-resolution game artwork

Implemented shared frame- and DPR-based IGDB Fit tiers for game posters and
detail backgrounds. Covers preserve their framing and intrinsic size limit.
Lists load lazily; details prioritize visible artwork; decoded images stay
visible during a resolution upgrade, and a failed upgrade keeps the last
good image. Existing landscape, Steam icon and placeholder fallbacks remain.
The client uses stable CDN URLs and native HTTP caching. No changes to
persisted IGDB identifiers, Backup v3, Steam synchronization or Web Push.

Local verification: strict typecheck/build, ESLint, all changed-file format
checks and 174 non-database Vitest tests passed. Repository-wide Prettier
reported one pre-existing issue in the staging project script, left untouched.
Of 46 targeted Playwright cases, 41 passed in the first run; the five
30-second timeouts passed on a lower-concurrency rerun that also repeated
the artwork checks (14/14). Reviewed captured Chromium and iPhone-profile
WebKit renders and loaded URLs on all seven surfaces. The controlled resize
case issued one request per attempted tier, retained the decoded poster
after a failed upgrade, and recovered on an ID change. Browser checks used
synthetic fixtures; no database migration, hosted verification or deployment.

## Astral terminal — isolated review, not released

Local UI work based on cad5aac. Added the licensed VT323 face, a shared
terminal presentation for Origin and the archive, and a compact Steam record
with a cover-led identity, personal status, activity summary, platform times,
segmented achievement progress, source availability and the unlock register.
The shared detail dialog explicitly focuses Close on open. The Steam layout
checks cover 320, 390, 768 and 1440 CSS pixels; unit coverage includes partial
and absent progress. Review uses the existing local intercepted provider
fixtures and artwork. No new dependencies, backend changes or hosted release.

Local review: inspected Chromium and iPhone-profile WebKit screenshots at
1440 × 900, 768 × 1024, 390 × 844 and 320 × 568. Corrected the phone identity
grid, missing-time wrapping, and 701 px toolbar height. Vitest passed 184
checks. Across Playwright batches and targeted reruns, 109 cases passed;
the Chromium context-loss case is intentionally skipped on WebKit. The
gallery transition test now lets fonts and the emulated resize settle before
opening the dialog; its existing assertions passed three times per profile.
CI, physical-device and live provider checks were not run.

## ORACLE Phase 2 — V2 catalog date reader (local, 2026-12-23)

Ported the accepted M1 release type and display helpers into V2. The search
results, overview, shelf, release sorting and shared manual/Steam details read
the optional structured value. An IGDB catalog date is not a Steam store
launch date. Existing records show at most the legacy year. The current
backend does not populate the new field; no provider, persistence, backup,
worker, subscription or scheduling behavior changed.

Local verification: 81 focused and 193 full Vitest cases passed, as did
strict typecheck, lint, production build and diff checks. Full Playwright:
111 passed, one intentional desktop-only WebKit skip. The strengthened
mixed-precision sorting and decoded-artwork check then passed on both
desktop Chromium and iPhone-profile WebKit. Inspected both detail renders.
Steam and Web Push regressions used fixtures, not live providers or devices.
The full format check already flagged the untracked Phase 1 audit before
implementation; it was left unchanged. No CI, hosted changes or release.

## ORACLE Phase 3 — M1 backend and Backup v3 (local, 2026-12-23)

Reused the reviewed M1 IGDB release reader, normalizer and v3 contract.
GET detail fallback is read-only. Explicit refresh fails closed on incomplete
evidence. The new forward migration 0018 passed in-memory PostgreSQL checks
from a clean chain, a seeded pre-v3 schema and the historical staging 0015
schema. A deliberately modified definition was rejected and rolled back.

Local results: 147 focused and 259 full Vitest cases passed. Strict typecheck,
lint and production build passed. Full Playwright: 111 passed, one intentional
WebKit skip. Provider calls were simulated. No live service change, release
monitor, scheduled task or push delivery. See the [Phase 3 report](oracle/PHASE_3_BACKEND_BACKUP_V3.md)
for compatibility, test boundaries and remaining rollout risks.

## ORACLE Phase 4 — local monitoring foundation (2026-12-23)

Added a pure full-set IGDB transition with a silent baseline, contextual
calendar changes and replay-safe history. This implements the documented
monitoring goal, not a port of an existing M2 event schema. Only synthetic
tests call it. No durable writer, migration, scheduler, delivery, Steam
change or deployment. Native multi-connection PostgreSQL remains unverified.

Local verification: 185 focused and 297 full Vitest cases passed. Strict
typecheck, ESLint, production build and scoped formatting passed. Chromium:
56 passed. iPhone-profile WebKit: 55 passed, one intentional Chromium-only
skip. The unchanged Phase 1 audit remains the only repository formatting
exception. See the [Phase 4 report](oracle/PHASE_4_RELEASE_MONITORING.md).

## ORACLE Phase 5 — durable monitoring state (local, 2026-12-23)

Migration 0019 adds a private baseline and ordered change log. The pinned
transaction adapter serializes each game, invokes the unchanged Phase 4
transition and commits both writes together. No runtime grants, provider
requests, scheduling, delivery or hosted changes. Archive v1–v3 remains
independent. See the [Phase 5 report](oracle/PHASE_5_DURABLE_MONITORING.md)
for recovery, concurrency evidence and the remaining integration boundaries.

Local results: 209 focused and 314 full Vitest cases passed. All 11 native
PostgreSQL 17.12 checks passed, plus the two-connection Backup/Steam
isolation check. Chromium 56 passed; iPhone-profile WebKit 55 passed,
one intentional Chromium-only skip. Strict TypeScript, lint, production
build, scoped formatting and diff checks passed. The pre-existing Phase 1
audit remains the sole repository formatting exception.

## ORACLE Phase 6 — secure local execution (2026-12-23)

Migration 0020 adds a restricted NOLOGIN writer with no members. Synthetic
observations use the existing normalizer, comparator and transactional
store. An uncertain commit triggers a serialized state check, never a blind
write. No public endpoint, runtime identity grant, live provider, schedule,
delivery or hosted change. [Phase 6 report](oracle/PHASE_6_SECURE_EXECUTION.md)
separates local measurements, capacity scenarios and retention proposals.

Local verification: 43 new, 252 focused and 357 full Vitest cases passed.
Native PostgreSQL 17.12: 17 passed plus the separate Backup/Steam isolation
check. Chromium 56 passed; iPhone-profile WebKit 55 passed and one intentional
skip. Strict typecheck, lint, build and scoped formatting passed. The original
Phase 1 audit remains the only repository formatting exception.

## ORACLE Phase 7 — connection lifecycle and recovery (local, 2026-12-23)

An intermediate silent revision was indistinguishable from a different one
using only the latest head and events. Migration 0021 adds transactionally
scoped evidence without changing earlier migrations or archive formats.
The local TCP lab tested disconnects, timeouts, restart, commit ambiguity,
concurrency and a separate-cluster restore of 50,000 synthetic games.
No external pooler, live provider, delivery, scheduler or hosted operation.
See the [Phase 7 report](oracle/PHASE_7_CONNECTION_RECOVERY.md).

## ORACLE Phase 8 — runtime and operations (local, 2026-12-23)

Validated a private Node 22 / native libpq path with verified TLS, limited
login, bounded leases, transaction faults, rotation and a simulated switch
to an older restored primary. The external transaction pooler and actual
server placement remain unverified. No new migration, activation, scheduler,
provider call or deployment. [Measurements and runbook](oracle/PHASE_8_RUNTIME_OPERATIONAL_READINESS.md).

## ORACLE Phase 9 — pool and deployment validation (local, 2026-12-23)

Verified queue overflow, FIFO handoff, shutdown and cold replay against
direct PostgreSQL. Rebuilt the native worker independently on the same host
and separated table and index costs for the 50,000-game retention model.
No pooler installation, deployment, scheduler, retention change or migration.
See the [Phase 9 decision record](oracle/PHASE_9_POOLER_DEPLOYMENT_ARCHITECTURE.md).

## ORACLE Phase 10 — resilient processing and recovery (local, 2026-12-23)

Migration 0022 adds a private batch ledger. Actual child-process termination
after 1 and 50 commits preserved the prefix of 100 observations; termination
inside an uncommitted item required review. Verified bounded retries, lease
fencing, replay and restore isolation. Vitest 391 passed, native runtime
22 passed, Playwright 111 passed with one intentional skip. No activation,
external provider, scheduler or deployment. [Phase 10 report](oracle/PHASE_10_RESILIENT_PROCESSING_RECOVERY.md).

## ORACLE Phase 11 — multi-batch orchestration (local, 2026-12-24)

Migration 0023 adds durable plans, run counters and a transition log.
Seven real process-death scenarios passed. The final isolated synthetic
measurement completed 50,000 observations across 500 batches in 1074.64 s,
with 50,000 receipts, 25,000 events and no retries or reviews. Vitest 404,
native runtime 31, store 17, recovery 10, receipt capacity 1 and Playwright
111 passed with one intentional desktop-only skip on WebKit. No live
activation. [Phase 11 evidence and limitations](oracle/PHASE_11_MULTI_BATCH_ORCHESTRATION.md).

## ORACLE Phase 12 — operational safety and lifecycle (local, 2026-12-24)

Migration 0024 adds copy-only retention, verified quarantine restore,
persisted capacity controls and an audited operator gate. Local lifecycle
tests passed 19/19 including eight real SIGKILL cases. A 50,000-observation
Phase 11 database was upgraded and a 2,004-part package verified in an
empty target. No automatic cleanup or live activation.
[Measurements](oracle/PHASE_12_OPERATIONAL_SAFETY_DATA_LIFECYCLE.md) ·
[Operator runbook](oracle/ORACLE_OPERATIONS_RUNBOOK.md).

[ORACLE Phase 13](oracle/PHASE_13_DEPLOYMENT_ENVIRONMENT_VALIDATION.md):
partial acceptance. Direct local PostgreSQL passed the 50,000-item run.
Real transaction pooling remains unverified and blocked. Phase 14 requires
separate approval.

[ORACLE Phase 14](oracle/PHASE_14_CONTROLLED_PROVIDER_PILOT.md):
live IGDB pilot passed for three games in disposable local PostgreSQL.
Six observations, replay and readback verified; zero events. Partial
acceptance: a positive change event was demonstrated offline only.

[ORACLE final acceptance](oracle/ORACLE_FINAL_ACCEPTANCE.md): partially ready.
An isolated PostgreSQL test verified one exact date delay and safe replay.
Steam edition/date attribution and end-to-end release Push remain unverified;
automatic release notifications are not enabled.

[ORACLE delivery integration](oracle/ORACLE_FINAL_ACCEPTANCE.md): local opt-in,
verified day changes, transactional device fan-out, signed bounded sweeps and
PWA deep links tested offline. No live dispatch or scheduling enabled.

## Cinematic game profiles

The shared IGDB and Steam profile now places the title, uncropped cover
and catalog facts over the artwork fade. The cover can also supply the
background when no landscape loads. Personal status, Release Watch and
the overview form one reading sequence on phones. Steam playtime and
achievement verification still use the existing independent telemetry.

Playwright exercises the existing release_setting RPC with synthetic responses.
Profile checks cover touch and keyboard use, watch enable/disable, a failed
change with retained verification details, reduced motion and narrow layouts.
This is a presentation change only; it does not activate monitoring, send
notifications or change provider contracts.

## Cinematic opening

The document opens on the archive's stepped mark while owner access and
the requested route initialize. The reveal plays once; navigation, dialogs,
retries and refreshes do not restart it. Playwright covers normal and
cancelled motion, delayed reads, skip, timeout recovery and focus on a
cold game link with synthetic data. This changes neither the provider
contracts nor the Pages base path or worker cache policy.

### Opening 2.0 — premium brand reveal

Replaced the flat reveal with a crimson pulse, silver shaft, inset chrome
reflections, drifting dust and a separate wordmark cue. The normal sequence
takes 3.14 seconds. The existing access boundary, skip, reduced motion,
recovery, routing and focus handoff remain in place. Playwright also checks
touch and keyboard activation while a real archive read is held by the
test transport. The light plate is local and non-blocking.

### Crimson CRT opening

Replaced the silver lockup and light plate with a silent two-scene SVG
signal and bounded canvas interference. See the [source frame breakdown](DESIGN_SYSTEM.md#crimson-crt-opening)
and [foreground and reload rules](ARCHITECTURE.md#implemented-foundation).
The full and return cuts run for 4.5 and 2 seconds before any extension
for a pending read. Neither Escape, tapping nor reduced motion skips them.
Retries keep the existing access boundary and do not replay the sequence.

Compared desktop and iPhone-profile previews to the supplied video,
including the one-frame loss of logo, incomplete strokes and closing tear.
Replaced costly SVG drop shadows after WebKit missed short cues; the edge
now uses a second vector pass over a local phosphor halo. Unrecorded local
handoff measurements (full / reload) were 4504 / 2003 ms in desktop Chromium,
4510 / 2016 ms in iPhone-profile WebKit and 4503 / 2004 ms in Pixel-profile
Chromium. These are sample DOM timings, not guaranteed display frame rates
or physical-device measurements. No live provider or production changes.

A headed Chromium tab switch produced native hidden → visible events and
the short emblem → wordmark → interactive destination handoff, both during
and after a full opening. WebKit tablet captures covered portrait and
landscape. A real iOS process termination cannot be verified by this probe.

### Crimson CRT archive — isolated feature preview

Based on the Pages revision `0266ff3`. Replaced the pixel masthead with a
static rail mark and added a calibrated Memory Core stage, layered control
surfaces, a responsive statistics strip, distinct search and detail treatments
and numbered settings panels. Adjusted seeded illumination, not renderer
budgets. Dropped the unused VT323 preload. No changes to the opening timeline,
game profile implementation, service worker, authentication or data paths.

Compared production opening frames with local desktop, tablet and phone
screens using the existing synthetic archive. Bounded the decorative layer
after a width probe exposed horizontal overflow and removed the redundant
keyboard hint on narrow tablets. The feature branch is for review only;
no live owner/provider operation, merge or deployment.

On touch screens use a tiled scan pattern, short light falloff, unfiltered
search and film/TV backdrops and flat missing-cover plates in the Steam
index. Preserve the dedicated game dialog. Six long iPhone-profile WebKit
flows exceeded the original limits before tuning, passed against the original
build, then passed after tuning with unchanged timeouts. Exercised 520
synthetic Steam rows at 320px and desktop width, including opening the
last record, history and focus return, filtering and hiding ignored rows.
Device profiles do not establish physical Safari or Home Screen performance.
