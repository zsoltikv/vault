# Delivery phases

1. **Foundation:** docs, strict tooling, tests, validated Pages workflow, temporary responsive launch identity.
2. **Private core:** owner-approved Supabase/GitHub configuration, database migrations, RLS denial tests, session recovery and account states. Confirm restored data after clearing Safari storage.
3. **Film and TV:** TMDB adapter, attribution, global search foundation, movie statuses and season-level TV progress.
4. **Games:** IGDB adapter, catalogs and status tracking, safe repeatable Steam imports. Evaluate Xbox separately; no speculative integration.
5. **Personal workspace:** dashboard, global search across types, sync settings and validated backup round trips.
6. **Finishing:** PWA installation, immersive motion, responsive navigation, accessibility/performance checks and real iPhone validation.

At each phase, verify the production path, record limitations, update progress, commit and push. No new accounts, real secrets or backend deployment in Phase 1.
