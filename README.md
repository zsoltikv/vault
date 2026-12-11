# VAULT

**Everything leaves a trace.** VAULT is a private, single-owner archive for film, television and games. Phase 11E applies The Memory Core to the application. See [Supabase setup](docs/SUPABASE_SETUP.md) before enabling real authentication.

## Run locally

Use Node 22.23.1 (see .nvmrc) and npm. No credentials or environment file are required.

```sh
npm ci
npm run dev
```

Open the printed local URL under /vault/. To verify a production build:

```sh
npm run format:check
npm run lint
npm test
npm run build
npx playwright install --with-deps chromium webkit
npm run test:e2e
```

On Linux the Playwright system dependencies may require administrator access or a supported Ubuntu environment. Use npm run preview to inspect dist locally.

### Safe mocked owner preview

After installing the locked packages and Chromium, start the Playwright Inspector from the repository root:

```sh
VITE_SUPABASE_URL= VITE_SUPABASE_PUBLISHABLE_KEY= VAULT_MOCK_PREVIEW=1 PWDEBUG=1 \
  npm run test:e2e -- --project desktop --workers 1 \
  --output=test-results/e2e --grep "safe mocked preview"
```

If this checkout already has the Phase 11E browser cache, reuse it by running `export PLAYWRIGHT_BROWSERS_PATH="$PWD/node_modules/.cache/vault-browsers"` before the command. Otherwise, install Chromium with `npx --no-install playwright install chromium` only if Playwright's browser is missing.

In the Inspector, select **Resume** to reach the authenticated Overview and its scripted pause. Explore in that controlled browser window; the fixture intercepts Auth, archive, catalog, telemetry and artwork requests, and blocks unexpected external requests. The preview is read-only except for simulated sign-in and sign-out. Do not copy the fixture URL to a separate browser to preview the owner view: it lacks the interceptors. Close the Inspector and stop the command with Ctrl+C when finished. No environment file or real account is needed.

## Publish

In GitHub Settings → Pages, select GitHub Actions. The workflow validates pull requests and main, and publishes only a validated main artifact. Expected project URL: https://zsoltikv.github.io/vault/. Do not include private data in the public build. Private screens use fragment navigation; GitHub Pages does not provide arbitrary route rewrites.

## Project guide

[Requirements](docs/PROJECT_SPEC.md) · [Architecture](docs/ARCHITECTURE.md) · [Design](docs/DESIGN_SYSTEM.md) · [Roadmap](docs/ROADMAP.md) · [Progress](docs/PROGRESS.md) · [Contributor instructions](AGENTS.md)

[TMDB backend setup and verification](docs/TMDB_SETUP.md) is optional and separate from the Pages deployment. The current UI does not require the catalog backend.
