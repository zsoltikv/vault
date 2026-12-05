# VAULT

Your media. Your universe. A private, single-owner media archive in development. Phase 1 is an English, public-safe launch screen with original CSS eclipse artwork, not a working collection or a login demo.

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

## Publish

In GitHub Settings → Pages, select GitHub Actions. The workflow validates pull requests and main, and publishes only a validated main artifact. Expected project URL: https://zsoltikv.github.io/vault/. Do not include private data in the public build. Use fragment navigation for future screens; GitHub Pages does not provide arbitrary route rewrites.

## Project guide

[Requirements](docs/PROJECT_SPEC.md) · [Architecture](docs/ARCHITECTURE.md) · [Design](docs/DESIGN_SYSTEM.md) · [Roadmap](docs/ROADMAP.md) · [Progress](docs/PROGRESS.md) · [Contributor instructions](AGENTS.md)
