# Architecture and trust boundaries

## Implemented foundation

Vite bundles a strict TypeScript React client. Tailwind v4 integrates through its Vite plugin. Entry → app composition → launch feature; shared CSS owns tokens, layout and original artwork. No runtime network APIs, cookies, collection storage or authentication. Browser requests for the shell use the repository base path. Use hash routes when navigation arrives so refreshes resolve to the static entry. Vitest checks rendered content; Playwright exercises the production preview. CI separates the read-only verification job from the Pages deployment identity.

## Planned private data path

Browser → Supabase Auth via GitHub OAuth → authorized PostgreSQL queries or Edge Functions. Verify JWTs and an explicitly provisioned owner mapping tied to the immutable provider identity. Do not trust usernames, email alone, user-editable metadata or frontend route guards. Reject non-owner provisioning/access; deny anonymous access. Enable RLS on each exposed table with owner-scoped policies and write checks. Verify unauthenticated, non-owner and cross-owner denial before enabling private features. Never ship service-role keys, OAuth client secrets or provider credentials to Vite.

Keep domain status transitions independent of UI; add provider adapters behind Edge Functions. Server-side secrets protect TMDB, IGDB/Twitch and Steam requests. Verify provider quotas, current terms and attribution before enabling each integration. Xbox depends on an officially accessible, zero-recurring-cost history API; omit or disable it with an explanation if infeasible.

Postgres is authoritative. Separate provider identifiers from collection entries and season progress. Use unique provider/type/id keys and explicit cross-provider mappings; ambiguous game matches require review. Make imports idempotent and preserve owner edits. Validate backup versions, types and statuses before transactional import. Test reauthentication and full collection recovery after clearing browser storage. Never cache private responses in a future PWA service worker.
