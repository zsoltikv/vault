<div align="center">
  <picture>
    <source media="(max-width: 600px)" srcset="docs/readme/entrance-mobile.webp">
    <img src="docs/readme/entrance-desktop.webp" width="1040" alt="VAULT — The Living Archive. Everything leaves a trace. A folded sculpture of crimson and silver grains on black.">
  </picture>
</div>

# VAULT — The Living Archive

VAULT is a private, single-owner archive for films, television seasons and video games. Keep what you want to watch or play alongside what you already have, record your progress by hand, and let Steam bring in its own record of playtime and achievements.

The archive is living because its records change as you return to them. The Memory Core gives that idea a visible form: the same field of grains folds differently from room to room, without drawing on any private data.

**[Enter VAULT →](https://zsoltikv.github.io/vault/)** · The entrance is public. The hosted archive is restricted to its provisioned owner; there is no public registration.

[Watch the Origin motion study](docs/readme/entrance-motion.webp?raw=true) · Five seconds, plays once. The README itself stays still.

## The Memory Core

![Four Memory Core forms in a two-by-two study: the broad Origin fold, a softened Overview, layered Television ribbons and a more tightly twisted Games form](docs/readme/form-study.webp)

_One seeded field, four forms. Rendered with the application’s particle geometry and WebGL shaders; no archive data enters the sculpture._

The Core is a generative sculpture made of folded ribbons of crimson and silver grains. A deterministic seed gives each particle a stable place in the field. Behind the owner gate, one shared WebGL canvas moves between sections and morphs the field into each room’s form. The public Origin has a separate, disposable renderer.

Motion is optional. Reduced-motion preferences, a manual pause, or unavailable or lost WebGL give way to a composed still. The lazy-loaded renderer pauses offscreen, in hidden tabs and behind native dialogs. Particle counts, frame cadence and pixel ratio are bounded; Settings settles into a still and stops drawing.

## Inside the archive

![Desktop Overview framed as an exhibition plate: the Memory Core sits beside archive counts and the Currently Watching rail](docs/readme/plate-overview.webp)

_Overview · [Open the original capture](docs/readme/overview.webp). All interface plates and captures use local synthetic fixtures, not production data._

<details>
<summary>Origin · The public entrance</summary>

![Signed-out desktop Origin with the VAULT wordmark, particle sculpture and owner sign-in](docs/readme/origin.webp)

_Origin frames the owner sign-in without revealing any archive records._

</details>

### The shelves

![Desktop Movies gallery framed as an exhibition plate with four portrait covers beneath the Memory Core](docs/readme/plate-gallery.webp)

_Movies · Gallery puts the artwork first. [Open the original capture](docs/readme/movies-gallery.webp)._

- **Movies & TV Shows.** Discover titles and retrieve artwork and metadata through TMDB. Keep a watchlist, record watched films and track television by season. Use **Gallery** for an artwork-led view or **Compact** to see more at once.
- **Xbox / PlayStation.** Discover games through IGDB and manually choose Xbox, PlayStation or both. Each platform has its own Wishlist, Playing or Completed status. No console account or library import is connected.
- **Steam Collection.** A separate Steam library holds imported games, playtime, recent activity and achievement progress where available. Mark unwanted entries **Ignored** and optionally hide them from the Steam shelf without changing library membership, synchronization or Perfect Games. Server-side synchronization works in bounded, resumable batches even when the browser is closed. A title can appear in the console and Steam collections without sharing its status.
- **Perfect Games.** A verified Perfect Game has all achievements unlocked against a complete, nonempty Steam achievement list. The archive distinguishes current observations from retained verified values: when a refresh cannot verify a source, the last verified record can remain visible and marked as retained. Missing data is not zero, and a Perfect Game does not set the manual status to Completed.

<details>
<summary>TV Shows · Compact view</summary>

![TV Shows in Compact view with small landscape tiles and season progress](docs/readme/tv-compact.webp)

</details>

<details>
<summary>Steam Collection · Library and Game Details</summary>

![Steam Collection index showing fictional library entries and their separate statuses](docs/readme/steam-library.webp)

_Library activity and achievements remain separate from the owner’s status._

![Steam game detail sheet with cover art, metadata and platform playtime](docs/readme/steam-detail.webp)

_Game Details brings artwork, catalog metadata, manual controls and provider observations into one reading surface._

</details>

### On iPhone

![Three framed iPhone-profile screens: a manual console shelf, a verified Perfect Game, and Settings with appearance and backup controls](docs/readme/plate-iphone.webp)

_Synthetic browser captures, not physical-device or installed-mode screenshots. View the full-size [Xbox / PlayStation](docs/readme/iphone-collection.webp), [Perfect Games](docs/readme/iphone-perfect.webp) and [Settings](docs/readme/iphone-settings.webp) captures._

The phone layout has its own composition, with single-column reading and bottom navigation. VAULT can be added to the iPhone Home Screen and opened as an installed PWA. Installation caches public shell assets, not the archive; authentication and private data still need a connection.

## Behind the archive

- **Interface:** React, TypeScript, Vite, Tailwind CSS and WebGL
- **Private data:** Supabase Auth and Edge Functions, PostgreSQL and row-level security
- **Verification and delivery:** Vitest and Playwright in GitHub Actions; a validated main-branch build is eligible for GitHub Pages deployment

<p align="center">
  <img src="docs/readme/architecture.svg" width="700" alt="VAULT trust boundaries: public GitHub Pages serves the browser; Supabase Auth handles GitHub sign-in; owner requests reach PostgreSQL and Edge Functions; signed Cron ticks drive Steam synchronization independently.">
</p>

GitHub Pages delivers the public shell. The browser signs in through Supabase Auth with GitHub OAuth and PKCE. The owner session is checked by the database or by Edge Functions, depending on the operation. Those functions broker provider requests to TMDB, IGDB and Steam. Separately, Supabase Cron sends a signed tick to the scheduled Steam function, which pulls a bounded batch, can use IGDB for catalog matching, and persists checkpoints and verified records in PostgreSQL.

[Architecture and trust boundaries](docs/ARCHITECTURE.md) · [Steam scheduler](docs/STEAM_SCHEDULER_ROLLOUT.md) · [Pages workflow](.github/workflows/pages.yml)

### Private by design

The public site serves code and artwork, not collection records. GitHub sign-in establishes a session; access also requires the server-side owner check. PostgreSQL row-level security and protected operations enforce that boundary independently of the interface. Privileged provider credentials stay in Supabase server secrets, never in the browser build.

In **Settings → Backup & Restore**, the owner can download a versioned JSON snapshot and preview a restore before confirming. The database revalidates the restore and preserves existing conflicting values. The download is private and unencrypted; it does not include credentials or Steam telemetry and is not an infrastructure backup. See the [backup and restore contract](docs/BACKUP_RESTORE.md) and [security record](docs/SECURITY_AUDIT.md).

## Run locally

Use Node **22.23.1** ([.nvmrc](.nvmrc)) and npm. No credentials or environment file are needed to open the disconnected public shell.

```sh
npm ci
npm run dev
```

Open the printed local URL under `/vault/`. To connect a real, explicitly provisioned owner environment, follow [Supabase setup](docs/SUPABASE_SETUP.md). Copy [.env.example](.env.example) to `.env.local` and set both `VITE_SUPABASE_URL` (the HTTPS project URL) and `VITE_SUPABASE_PUBLISHABLE_KEY` (the publishable key only). Leave both empty for the disconnected shell. Catalog providers have separate [TMDB](docs/TMDB_SETUP.md) and [IGDB](docs/IGDB_SETUP.md) setup.

<details>
<summary>Safe mocked owner preview</summary>

From a fresh checkout, select the Node version above and run `npm ci`. If this checkout has the Phase 11E browser cache, first run `export PLAYWRIGHT_BROWSERS_PATH="$PWD/node_modules/.cache/vault-browsers"`. Otherwise, install Chromium with `npx --no-install playwright install chromium` if it is missing.

Build the disconnected shell first: Playwright serves that build in addition to starting its isolated fixture server. Then start the Inspector from the repository root:

```sh
VITE_SUPABASE_URL= VITE_SUPABASE_PUBLISHABLE_KEY= npm run build &&
  VITE_SUPABASE_URL= VITE_SUPABASE_PUBLISHABLE_KEY= VAULT_MOCK_PREVIEW=1 PWDEBUG=1 \
    npm run test:e2e -- --project desktop --workers 1 \
    --output=test-results/e2e --grep "safe mocked preview"
```

In the Inspector, select **Resume** to reach the authenticated Overview and its scripted pause. Explore only in that controlled window: the fixture intercepts Auth, archive, catalog, telemetry and artwork requests, and blocks unexpected external requests. The preview is read-only except for simulated sign-in and sign-out. Do not copy the fixture URL to a separate browser; it lacks the interceptors. Close the Inspector and stop the command with Ctrl+C when finished. No environment file or real account is needed.

</details>

### Verify and build

```sh
npm run format:check
npm run lint
npm test
npm run build
npx playwright install --with-deps chromium webkit
npm run test:e2e
```

The build includes strict typechecking. Use `npm run preview` to inspect `dist` locally. On Linux, Playwright system dependencies may require administrator access or a supported Ubuntu environment. For Pages setup, select **GitHub Actions** as the publishing source; the static app uses hash navigation under `/vault/`.

Local synthetic tests do not establish hosted authorization, live provider behavior or physical iPhone and installed PWA acceptance. See the [Phase 12A record](docs/PHASE_12A.md) for what was verified and what remains open.

[Product contract](docs/PROJECT_SPEC.md) · [Design system](docs/DESIGN_SYSTEM.md) · [Roadmap](docs/ROADMAP.md) · [Progress](docs/PROGRESS.md) · [Contributor guide](AGENTS.md)

![VAULT — The Living Archive, beneath the quiet Settings form of the Memory Core](docs/readme/closing.webp)

**Everything leaves a trace.**
