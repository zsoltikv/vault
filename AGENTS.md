# Working on VAULT

Speak Hungarian with the owner; ship English product copy. Read the spec, architecture, design system, roadmap and progress notes before changing behavior. Work one authorized phase at a time. Avoid dependencies without a concrete use.

Keep components under src/features, composition under src/app, and shared design tokens under src/styles. Keep provider calls out of UI components. Never commit collections, exports, credentials or privileged keys. No local-only persistence, mock sign-ins or client-only authorization. Never infer game completion from ownership, playtime or achievements.

For every milestone inspect the diff for scope, credentials and personal data; synchronize docs; run format:check, lint, test, build (includes strict typecheck), and the applicable desktop/mobile Playwright suite. Use conventional commits and push verified changes to the agreed branch; never force push. Distinguish locally tested behavior, CI results and live provider verification.

Steam playtime and achievements are permitted provider telemetry, not manual statuses. Never fabricate missing data or treat a failed refresh as a zero. Keep Steam credentials in Supabase server secrets and respect privacy and free-tier limits.

For VAULT visual development, use [$vault-cinematic-design](.agents/skills/vault-cinematic-design/SKILL.md) for the project’s art direction. Pair it with `$frontend-app-builder` for major frontend work: use the approved references for their respective compositions and compare the real desktop and iPhone renders before sign-off.

## Token Efficiency

Use [$vault-token-economy](.agents/skills/vault-token-economy/SKILL.md) for VAULT development.
