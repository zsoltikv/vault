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
