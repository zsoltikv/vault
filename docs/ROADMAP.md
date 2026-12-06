# Delivery phases

1. **Foundation:** docs, strict tooling, tests, validated Pages workflow, temporary responsive launch identity.
2. **Private core:** owner-approved Supabase/GitHub configuration, database migrations, RLS denial tests, session recovery and account states. Confirm restored data after clearing Safari storage.
3. **Cinematic workspace:** responsive dashboard, local archive search, filtered collections, read-only media and season details, and reduced-motion design system.
4. **Film and TV:** TMDB adapter, attribution, global search foundation, movie statuses and season-level TV progress.
5. **Games:** IGDB adapter, catalogs and status tracking, safe repeatable Steam imports. Evaluate Xbox separately; no speculative integration.
6. **Personal workspace:** dashboard, global search across types, sync settings and validated backup round trips.
7. **Finishing:** PWA installation, immersive motion, responsive navigation, accessibility/performance checks and real iPhone validation.

At each phase, verify the production path, record limitations, update progress, commit and push. No new accounts, real secrets or backend deployment in Phase 1.

Games phase sequence: validate official Steam API visibility/terms and free-tier budget → migrate telemetry tables → initial/manual idempotent imports → incremental daily sync → game detail and gaming dashboard. Preserve statuses and partial-data semantics at each step. Phase 2 provides only provider identifiers and ownership/import timestamps.

Film/TV split: 4A delivers backend proxy, metadata migration and typed services only. 4B will connect search, details, artwork, credits and collection edits to the UI after separate authorization and hosted acceptance.
