<div align="center">
  <picture>
    <source media="(max-width: 600px)" srcset="docs/readme/entrance-mobile.webp">
    <img src="docs/readme/entrance-desktop.webp" width="1040" alt="VAULT — The Living Archive. Everything leaves a trace. A folded sculpture of crimson and silver grains on black.">
  </picture>

<br><br>

  <h1>VAULT</h1>
  <h3>The Living Archive</h3>
  <p><em>Everything leaves a trace.</em></p>

  <p>
    <a href="https://github.com/zsoltikv/vault/actions/workflows/pages.yml"><img alt="Pages workflow" src="https://github.com/zsoltikv/vault/actions/workflows/pages.yml/badge.svg"></a>
    <img alt="Node 22.23.1" src="https://img.shields.io/badge/node-22.23.1-0b0b0d?style=flat-square&labelColor=0b0b0d&color=c8102e&logo=nodedotjs&logoColor=c9ccd1">
    <img alt="Access: single owner" src="https://img.shields.io/badge/access-single%20owner-0b0b0d?style=flat-square&labelColor=0b0b0d&color=c9ccd1">
    <img alt="Installable PWA" src="https://img.shields.io/badge/PWA-installable-0b0b0d?style=flat-square&labelColor=0b0b0d&color=c9ccd1">
  </p>

  <p>
    <a href="https://zsoltikv.github.io/vault/"><b>Enter VAULT →</b></a>
    &nbsp;·&nbsp;
    <a href="docs/readme/entrance-motion.webp?raw=true">Origin motion study</a>
    &nbsp;·&nbsp;
    <a href="docs/ARCHITECTURE.md">Architecture</a>
    &nbsp;·&nbsp;
    <a href="#run-locally">Run locally</a>
  </p>

<sub>The entrance is public. The hosted archive is restricted to its provisioned owner; there is no public registration.<br>The motion study is five seconds and plays once. The README itself stays still.</sub>
</div>

<br>

VAULT is a private, single-owner archive for films, television seasons and video games. Keep what you want to watch or play alongside what you already have, record your progress by hand, and let Steam bring in its own record of playtime and achievements.

The archive is **living** because its records change as you return to them. The [Memory Core](#the-memory-core) gives that idea a visible form: the same field of grains folds differently from room to room, without drawing on any private data.

<p align="center">
  <a href="#the-memory-core">The Memory Core</a> &nbsp;◆&nbsp;
  <a href="#inside-the-archive">Inside the archive</a> &nbsp;◆&nbsp;
  <a href="#behind-the-archive">Behind the archive</a> &nbsp;◆&nbsp;
  <a href="#private-by-design">Private by design</a> &nbsp;◆&nbsp;
  <a href="#run-locally">Run locally</a>
</p>

---

## At a glance

| Shelf                  | What it holds                                                                                                          |
| :--------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| **Movies & TV Shows**  | A watchlist, watched films and season-by-season television, with artwork and metadata from TMDB                        |
| **Xbox / PlayStation** | Games discovered through IGDB, with platforms you choose by hand and a status for each: Wishlist, Playing or Completed |
| **Steam Collection**   | An imported library with playtime, recent activity and achievement progress, synchronized server-side                  |
| **Perfect Games**      | Verified 100% achievement records, retained and marked when a refresh cannot verify them                               |
| **Memory Core**        | A generative sculpture of crimson and silver grains that folds differently in every room                               |
| **Backup & Restore**   | A versioned JSON snapshot with a restore preview, revalidated by the database                                          |

---

## The Memory Core

<p align="center">
  <img src="docs/readme/form-study.webp" alt="Four Memory Core forms in a two-by-two study: the broad Origin fold, a softened Overview, layered Television ribbons and a more tightly twisted Games form">
  <br>
  <sub><em>One seeded field, four forms. Rendered with the application’s particle geometry and WebGL shaders; no archive data enters the sculpture.</em></sub>
</p>

The Core is a generative sculpture made of folded ribbons of crimson and silver grains. A deterministic seed gives each particle a stable place in the field. Behind the owner gate, one shared WebGL canvas moves between sections and morphs the field into each room’s form. The public Origin has a separate, disposable renderer.

**Motion is optional, and always bounded.**

- Reduced-motion preferences, a manual pause, or unavailable or lost WebGL give way to a composed still.
- The lazy-loaded renderer pauses offscreen, in hidden tabs and behind native dialogs.
- Particle counts, frame cadence and pixel ratio are capped.
- Settings settles into a still and stops drawing.

---

## Inside the archive

<p align="center">
  <img src="docs/readme/plate-overview.webp" alt="Desktop Overview framed as an exhibition plate: the Memory Core sits beside archive counts and the Currently Watching rail">
  <br>
  <sub><em>Overview · <a href="docs/readme/overview.webp">Open the original capture</a> · All interface plates and captures use local synthetic fixtures, not production data.</em></sub>
</p>

<details>
<summary><b>Origin</b> · The public entrance</summary>

<br>

![Signed-out desktop Origin with the VAULT wordmark, particle sculpture and owner sign-in](docs/readme/origin.webp)

_Origin frames the owner sign-in without revealing any archive records._

</details>

### The shelves

<p align="center">
  <img src="docs/readme/plate-gallery.webp" alt="Desktop Movies gallery framed as an exhibition plate with four portrait covers beneath the Memory Core">
  <br>
  <sub><em>Movies · Gallery puts the artwork first. <a href="docs/readme/movies-gallery.webp">Open the original capture</a>.</em></sub>
</p>

#### Movies & TV Shows

Discover titles and retrieve artwork and metadata through TMDB. Keep a watchlist, record watched films and track television by season. Use **Gallery** for an artwork-led view or **Compact** to see more at once.

#### Xbox / PlayStation

Discover games through IGDB and manually choose Xbox, PlayStation or both. Each platform has its own Wishlist, Playing or Completed status. No console account or library import is connected.

#### Steam Collection

- A separate library of imported games, playtime, recent activity and achievement progress where available.
- Mark unwanted entries **Ignored** and optionally hide them from the Steam shelf, without changing library membership, synchronization or Perfect Games.
- Server-side synchronization works in bounded, resumable batches, even when the browser is closed.
- A title can appear in the console and Steam collections without sharing its status.

#### Perfect Games

- A verified Perfect Game has all achievements unlocked against a complete, nonempty Steam achievement list.
- The archive distinguishes **current observations** from **retained verified values**: when a refresh cannot verify a source, the last verified record can remain visible and marked as retained.
- Missing data is not zero.
- A Perfect Game does not set the manual status to Completed.

<details>
<summary><b>TV Shows</b> · Compact view</summary>

<br>

![TV Shows in Compact view with small landscape tiles and season progress](docs/readme/tv-compact.webp)

</details>

<details>
<summary><b>Steam Collection</b> · Library and Game Details</summary>

<br>

![Steam Collection index showing fictional library entries and their separate statuses](docs/readme/steam-library.webp)

_Library activity and achievements remain separate from the owner’s status._

![Steam game detail sheet with cover art, metadata and platform playtime](docs/readme/steam-detail.webp)

_Game Details brings artwork, catalog metadata, manual controls and provider observations into one reading surface._

</details>

### On iPhone

<p align="center">
  <img src="docs/readme/plate-iphone.webp" alt="Three framed iPhone-profile screens: a manual console shelf, a verified Perfect Game, and Settings with appearance and backup controls">
  <br>
  <sub><em>Synthetic browser captures, not physical-device or installed-mode screenshots.<br>Full-size: <a href="docs/readme/iphone-collection.webp">Xbox / PlayStation</a> · <a href="docs/readme/iphone-perfect.webp">Perfect Games</a> · <a href="docs/readme/iphone-settings.webp">Settings</a></em></sub>
</p>

The phone layout has its own composition, with single-column reading and bottom navigation. VAULT can be added to the iPhone Home Screen and opened as an installed PWA. Installation caches public shell assets, not the archive; authentication and private data still need a connection.

---

## Behind the archive

<p align="center">
  <img alt="React" src="https://img.shields.io/badge/React-0b0b0d?style=flat-square&logo=react&logoColor=c9ccd1">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-0b0b0d?style=flat-square&logo=typescript&logoColor=c9ccd1">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-0b0b0d?style=flat-square&logo=vite&logoColor=c9ccd1">
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind%20CSS-0b0b0d?style=flat-square&logo=tailwindcss&logoColor=c9ccd1">
  <img alt="WebGL" src="https://img.shields.io/badge/WebGL-0b0b0d?style=flat-square&logo=webgl&logoColor=c9ccd1">
  <br>
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-0b0b0d?style=flat-square&logo=supabase&logoColor=c8102e">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-0b0b0d?style=flat-square&logo=postgresql&logoColor=c8102e">
  <img alt="Vitest" src="https://img.shields.io/badge/Vitest-0b0b0d?style=flat-square&logo=vitest&logoColor=c8102e">
  <img alt="Playwright" src="https://img.shields.io/badge/Playwright-0b0b0d?style=flat-square&logo=playwright&logoColor=c8102e">
  <img alt="GitHub Actions" src="https://img.shields.io/badge/GitHub%20Actions-0b0b0d?style=flat-square&logo=githubactions&logoColor=c8102e">
</p>

| Layer                       | Built with                                                                                                     |
| :-------------------------- | :------------------------------------------------------------------------------------------------------------- |
| **Interface**               | React, TypeScript, Vite, Tailwind CSS and WebGL                                                                |
| **Private data**            | Supabase Auth and Edge Functions, PostgreSQL and row-level security                                            |
| **Verification & delivery** | Vitest and Playwright in GitHub Actions; a validated main-branch build is eligible for GitHub Pages deployment |

<p align="center">
  <img src="docs/readme/architecture.svg" width="700" alt="VAULT trust boundaries: public GitHub Pages serves the browser; Supabase Auth handles GitHub sign-in; owner requests reach PostgreSQL and Edge Functions; signed Cron ticks drive Steam synchronization independently.">
</p>

1. **GitHub Pages** delivers the public shell.
2. The browser signs in through **Supabase Auth** with GitHub OAuth and PKCE.
3. The owner session is checked by the database or by Edge Functions, depending on the operation.
4. Those functions broker provider requests to **TMDB**, **IGDB** and **Steam**.
5. Separately, **Supabase Cron** sends a signed tick to the scheduled Steam function, which pulls a bounded batch, can use IGDB for catalog matching, and persists checkpoints and verified records in PostgreSQL.

<p align="center">
  <a href="docs/ARCHITECTURE.md">Architecture and trust boundaries</a> &nbsp;·&nbsp;
  <a href="docs/STEAM_SCHEDULER_ROLLOUT.md">Steam scheduler</a> &nbsp;·&nbsp;
  <a href=".github/workflows/pages.yml">Pages workflow</a>
</p>

---

## Private by design

The public site serves code and artwork, not collection records. GitHub sign-in establishes a session; access also requires the server-side owner check. PostgreSQL row-level security and protected operations enforce that boundary independently of the interface. Privileged provider credentials stay in Supabase server secrets, never in the browser build.

### Backup & Restore

In **Settings → Backup & Restore**, the owner can download a versioned JSON snapshot and preview a restore before confirming. The database revalidates the restore and preserves existing conflicting values.

> [!WARNING]
> The download is private and unencrypted. It does not include credentials or Steam telemetry, and it is not an infrastructure backup.

See the [backup and restore contract](docs/BACKUP_RESTORE.md) and the [security record](docs/SECURITY_AUDIT.md).

---

## Run locally

Use Node **22.23.1** ([.nvmrc](.nvmrc)) and npm.

> [!TIP]
> No credentials or environment file are needed to open the disconnected public shell.

```sh
npm ci
npm run dev
```

Open the printed local URL under `/vault/`.

**Connecting a real owner environment.** To connect a real, explicitly provisioned owner environment, follow [Supabase setup](docs/SUPABASE_SETUP.md). Copy [.env.example](.env.example) to `.env.local` and set both:

| Variable                        | Value                    |
| :------------------------------ | :----------------------- |
| `VITE_SUPABASE_URL`             | The HTTPS project URL    |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | The publishable key only |

Leave both empty for the disconnected shell. Catalog providers have separate [TMDB](docs/TMDB_SETUP.md) and [IGDB](docs/IGDB_SETUP.md) setup.

<details>
<summary><b>Safe mocked owner preview</b></summary>

<br>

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

> [!NOTE]
> Local synthetic tests do not establish hosted authorization, live provider behavior or physical iPhone and installed PWA acceptance. See the [Phase 12A record](docs/PHASE_12A.md) for what was verified and what remains open.

---

## Documentation

| Area                        | Documents                                                                                                                                         |
| :-------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Product**                 | [Product contract](docs/PROJECT_SPEC.md) · [Design system](docs/DESIGN_SYSTEM.md) · [Roadmap](docs/ROADMAP.md) · [Progress](docs/PROGRESS.md)     |
| **Architecture & security** | [Architecture](docs/ARCHITECTURE.md) · [Security record](docs/SECURITY_AUDIT.md) · [Backup and restore](docs/BACKUP_RESTORE.md)                   |
| **Setup & operations**      | [Supabase](docs/SUPABASE_SETUP.md) · [TMDB](docs/TMDB_SETUP.md) · [IGDB](docs/IGDB_SETUP.md) · [Steam scheduler](docs/STEAM_SCHEDULER_ROLLOUT.md) |
| **Contributing**            | [Contributor guide](AGENTS.md) · [Phase 12A record](docs/PHASE_12A.md)                                                                            |

<br>

<div align="center">
  <img src="docs/readme/closing.webp" alt="VAULT — The Living Archive, beneath the quiet Settings form of the Memory Core">
  <br><br>
  <b>Everything leaves a trace.</b>
</div>
