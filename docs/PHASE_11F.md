# Phase 11F — Final polish and local acceptance

Branch `creative/frontend-overhaul`, starting at `0435058`. Review target: the real frontend with local synthetic fixtures. The approved `2b8b18e` prototype and `e627092` production baseline remain unchanged. No staging, commit, push, merge, or deployment.

## Renderer incident

The original Chromium test reproduced the reported failure locally: after the Settings slot advertised `still`, the count rose from 95 to 101. A freshly mounted surface inherited `data-renderer="still"` from React. The layout effect then attached the engine, prepared its 820 ms morph and waited for the first asynchronous intersection report without replacing that attribute. The test could observe this initial value before WebGL started the expected morph. The pointer event did not restart a settled renderer; the reported readiness was premature.

The slot now advertises `pending` at handoff and `morphing` only while Settings can animate. Settlement stops scheduling, cancels the scene transform, and displays the projected print as `still`. Intersections, visibility, resize, pointer activity, and context restoration cannot restart settled Settings; a subsequent animated route reuses the authenticated canvas/context. Reduced motion, pause, open dialogs and context loss expose the still; Settings can also settle directly if hidden or offscreen. Draw eligibility is checked again inside scheduled and resize work.

The focused Chromium test samples the state synchronously at observer registration and records the advertised state of each Settings draw. It retains the strict zero-extra-draw assertion after pointer input and adds a resize check, then verifies fresh draws on Back and the still on Forward. Existing route interruption, offscreen, hidden-document, dialog, reduced-motion and forced context restoration checks remain in place.

The [final one-worker Chromium run](../test-results/phase-11f-after/final-renderer.log) completed **10/10** repetitions in 2.0 minutes (exit 0). All ten runs asserted exactly zero additional draws after Settings settled. Each Overview sample submitted 35 draws in 1.75 seconds, with 10,260 points per draw and a 735 × 442 backing buffer.

## Visual review

- **Origin / Overview hero:** retained the independent desktop and phone compositions, linked metrics, search and Currently Watching rail. Below the rail, recents use portrait thumbnails rather than wide strips; the watchlist and manual game queues use separate responsive tracks with full-width headings and readable sparse states. Steam remains separate.
- **Movies, TV Shows and My Collection:** titles and art have separate tracks, stacked on phones. Filters, sort, Gallery/Compact and Find a title share a 44px toolbar baseline. Steam and Perfect Games retain their index, with the same control surface for search and selects.
- **Search and details:** checked saved movie, TV season, manual game, catalog and Steam achievement details. Catalog details omit a repeated title when the dialog already names the same item. Existing artwork roles, keyboard focus, scrolling, status actions and unavailable telemetry behavior remain.
- **Settings:** a native checkbox presents the prototype-style on/off switch. Account, Appearance, Backup & Restore, and provider credits have distinct groups. Restore preview visually groups confirmation and cancel; file validation, server revision, errors and export are unchanged.

Production and 11D.2 use the same seeded particle field, projection, WebGL point size, luminance, blending, print method and DPR caps (desktop 1.55; mobile 1.25). The collection hero's opacity and gradient mask softened the fold and its position allowed it to cross copy. Giving the Core an unmasked track restores definition on those routes; Settings keeps a quieter print. No density, shader, resolution-cap or frame-rate increase was needed.

| Renderer sample                       | Before                                   | After                                                  |
| ------------------------------------- | ---------------------------------------- | ------------------------------------------------------ |
| Chromium Overview, 1440 × 900, 1.75 s | 35 draws, 10,260 points/draw (local 11E) | 35 draws in each final focused run, 10,260 points/draw |
| WebKit Overview, 390 × 844, 1.75 s    | About 35 draws; 451 × 258 buffer (11E)   | 35–36 draws; 451 × 258 buffer                          |
| Settings after advertised settlement  | +6 draws in the reproduced failure       | 0 additional draws after input/resize                  |

These are browser draw submissions, not GPU timings, battery measurements or a physical-device comparison. The concurrent final Chromium regression run submitted 34 draws with the same point count; the focused one-worker measurements are reported in the table.

### Evidence

The [final captures](../test-results/phase-11f-after) are ignored local artifacts, outside deployable assets. Four capture tests passed and recreated 31 images per viewport, including the actual frontend and approved prototype references: [1440 × 900](../test-results/phase-11f-after/1440x900), [1920 × 1080](../test-results/phase-11f-after/1920x1080), [390 × 844](../test-results/phase-11f-after/390x844), [430 × 932](../test-results/phase-11f-after/430x932). Desktop Chromium and iPhone-sized WebKit previews were reviewed against their respective reference compositions. The live Overview, collection title/art separation, toolbar wrapping and Settings grouping were checked on both desktop and both phone sizes. See the [capture log](../test-results/phase-11f-after/visual-run.log).

Playwright's default output cleanup removed the original before/after capture directories and initial suite log. The [before captures](../test-results/phase-11f-before) were also regenerated from an isolated snapshot of `0435058` with the same synthetic harness: 21 application images per viewport and [four passing capture tests](../test-results/phase-11f-after/before-capture.log). The `after-*` filenames in that directory are harness labels, not Phase 11F renders. To preserve both capture directories, use a dedicated `--output` subdirectory for subsequent runs. The before renderer measurements in the table are historical samples, not new measurements.

## Local regression

The earlier complete browser run reported 71 passed, 12 failed, and one skipped. The failures were paired across Chromium and WebKit: poster-role locators did not match the rendered thumbnails; archive-access assertions matched multiple title elements; and two Settings checks expected copy absent at that checkpoint. The final tests assert the expected loaded poster by filename and scope archive restoration and recovery to the Recently added queue, retaining the global no-title assertions when access is denied. Settings retains the provider link and credits.

The long same-title movie CRUD case uses reduced motion to isolate data and navigation from the cost of animating the scene in the WebKit runner. Its add/edit/remove and artwork assertions are unchanged in intent; separate tests still exercise the live Core and route transitions.

The [final two-worker Playwright suite](../test-results/phase-11f-after/final-full-suite.log) completed in 4.8 minutes with **83 passed, one skipped, zero failures** (exit 0). The skip is the intentional WebKit exclusion for the Chromium-specific forced context-loss case; WebKit still covers touch, reduced motion and unavailable WebGL. The final WebKit same-title CRUD case completed in 15.9 seconds. The production-shaped preview used empty Supabase variables; authenticated browser flows ran against the separate synthetic fixture build.

Local checks also passed: `npm run format:check`, `npm run lint`, `npm test` (125 tests in 14 files), `npm run build` (including strict TypeScript), and `git diff --check`. The unchanged 1,101-row backup database test exceeded its five-second limit on one attempt; the [complete follow-up run](../test-results/phase-11f-after/final-unit-build.log) passed with no test or timeout changes. No CI or hosted run was started.

Relative to `0435058`, the approved prototype, backend and migrations, provider contracts, authentication security, service worker, dependency manifests, and deployment workflow are unchanged. The earlier 11E changes relative to `e627092` are outside this phase.

## Changed files

- Frontend: [Archive.tsx](../src/features/archive/Archive.tsx), [CollectionShelf.tsx](../src/features/archive/CollectionShelf.tsx), [Dashboard.tsx](../src/features/archive/Dashboard.tsx), [TmdbDetailView.tsx](../src/features/archive/TmdbDetailView.tsx), [BackupSettings.tsx](../src/features/backup/BackupSettings.tsx), [MemoryCore.tsx](../src/features/memory-core/MemoryCore.tsx), [sculpture.ts](../src/features/memory-core/sculpture.ts).
- Styles: [archive.css](../src/styles/archive.css), [memory-core.css](../src/styles/memory-core.css), [steam.css](../src/styles/steam.css).
- Checks: [movie-management.spec.ts](../tests/e2e/movie-management.spec.ts), [owner-access.spec.ts](../tests/e2e/owner-access.spec.ts), [phase-11e.spec.ts](../tests/e2e/phase-11e.spec.ts).
- Project records: [architecture](ARCHITECTURE.md), [design system](DESIGN_SYSTEM.md), [roadmap](ROADMAP.md), [progress](PROGRESS.md), and this report.

## Safe local mocked preview (Linux Mint)

From the clone, using NVM and the standard Playwright browser cache:

```bash
cd "$HOME/Projects/vault" &&
  source "$HOME/.nvm/nvm.sh" &&
  nvm use &&
  VITE_SUPABASE_URL= VITE_SUPABASE_PUBLISHABLE_KEY= npm run build &&
  VITE_SUPABASE_URL= VITE_SUPABASE_PUBLISHABLE_KEY= VAULT_MOCK_PREVIEW=1 PWDEBUG=1 \
    npm run test:e2e -- --project desktop --workers 1 \
      --output=test-results/e2e --grep "safe mocked preview"
```

In Playwright Inspector, select **Resume** to reach the authenticated Overview and scripted pause. Explore only in the controlled window; the test intercepts the synthetic Auth, archive, artwork and provider traffic. A standalone visit to the fixture URL does not have those interceptors. Close the Inspector and stop the process when finished.

## Outstanding owner checks

Hosted Pages/Supabase/OAuth and live providers were not exercised. Physical iPhone Safari keyboard/visual viewport, actual GPU/context behavior, safe-area ergonomics, installed PWA updates and energy use are separate owner checks. Local browser and mocked-provider evidence does not close the Phase 6.9 operational checks or the deferred Phase 12 actual expired-token rejection and valid non-owner HTTP denial. Phase 12 has not started.
