# Working on VAULT

Speak Hungarian with the owner; ship English product copy. Read the spec, architecture, design system, roadmap and progress notes before changing behavior. Work one authorized phase at a time. Avoid dependencies without a concrete use.

Keep components under src/features, composition under src/app, and shared design tokens under src/styles. Keep provider calls out of UI components. Never commit collections, exports, credentials or privileged keys. No local-only persistence, mock sign-ins or client-only authorization. Never infer game completion from ownership or playtime.

For every milestone inspect the diff for scope, credentials and personal data; synchronize docs; run format:check, lint, test, build (includes strict typecheck), and the applicable desktop/mobile Playwright suite. Use conventional commits and push verified changes to the agreed branch; never force push. Distinguish locally tested behavior, CI results and live provider verification.
