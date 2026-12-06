# TMDB: deploy and accept Phase 4A

The Pages frontend does not call this integration yet. Deploying a Pages build does not migrate Supabase or publish an Edge Function. These are separate, manual owner operations. Keep the existing OAuth configuration and owner policies.

1. In your TMDB account go to **Settings → API**, apply for developer API access for this non-commercial project and accept the current terms. Copy the **API Read Access Token** (not the v3 query-string API key). See [application authentication](https://developer.themoviedb.org/docs/authentication-application).
2. In the intended Supabase project's **Edge Functions → Secrets**, add **TMDB_READ_ACCESS_TOKEN** and paste the value there. Do not put it in Vite, repository variables, source, logs, commands saved to shell history or chat. The function uses the platform-provided SUPABASE_URL and SUPABASE_ANON_KEY with a verified caller JWT; no service role is needed.
3. From the repository root with the project's Node version, use the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) through npx (no global npm install). Run:

   ```sh
   npx supabase@2 --version
   npx supabase@2 login
   npx supabase@2 link --project-ref <your-project-ref>
   npx supabase@2 migration list
   ```

   Verify the linked project and take a recoverable database backup before migration. If Phase 2 was applied through SQL Editor rather than the CLI, compare the existing tables, functions, grants and policies with the unchanged Phase 2 migration. **Only if they match** and its history row is missing, record that version with `npx supabase@2 migration repair 202612050001 --status applied`. Resolve any other history/schema mismatch before pushing. Do not reset the hosted database or replay Phase 2.

4. Run `npx supabase@2 db push --dry-run`. Expect only [the TMDB migration](../supabase/migrations/202612060001_tmdb_metadata.sql). Review it, then run `npx supabase@2 db push` and recheck migration list. No backfill is required. Existing records can later acquire metadata via their TMDB mapping; refreshing does not change manual status or season progress.
5. Run `npx supabase@2 functions deploy tmdb` from the repository root. The function-local import map pins the official client. The function-specific verify_jwt=false setting disables the **legacy gateway check only**: the handler verifies the session against this project's Auth server via getUser(jwt), then calls is_vault_owner as that user, before even looking up cached data. Do not deploy a handler without these checks. See [Supabase function auth](https://supabase.com/docs/guides/functions/auth).
6. Verify denial first: GET `https://<project-ref>.supabase.co/functions/v1/tmdb?op=search&kind=movie&query=Alien&page=1` without Authorization, then with an invalid/expired bearer: expect 401. A valid non-owner session should get 403; use a controlled staging project for that case if none exists. Do not enable public registration or create a production outsider for testing. OPTIONS is only a CORS preflight, not a successful auth check.
7. For live owner acceptance start VAULT locally at **http://localhost:5173/vault/** using the configured public environment and sign in normally. In that local Vite page's browser console, use the real session through the service without displaying keys or tokens:

   ```js
   const tmdb = await import("/vault/src/services/tmdb.ts");
   const movies = await tmdb.searchMovies("Alien", 1);
   const shows = await tmdb.searchShows("Planet Earth", 1);
   console.table(
     movies.results.map(({ id, title, year }) => ({ id, title, year })),
   );
   const film = await tmdb.mediaDetails("movie", movies.results[0].id);
   const series = await tmdb.mediaDetails("tv", shows.results[0].id);
   console.table(series.seasons);
   ```

   Check English titles, nullable dates/artwork/runtime, pagination and season counts against TMDB. No write is needed for this smoke test. Caller UI should show loading while awaiting calls, cancel obsolete searches with AbortSignal, show an unavailable/duplicate/error state on rejection, and respect Retry-After on 429. Never retry mutations blindly.

8. Before displaying provider results or artwork in Phase 4B, add a visible About/Credits section with an [approved TMDB logo](https://www.themoviedb.org/about/logos-attribution), linked to TMDB, smaller than the VAULT mark. Include this notice: “This product uses the TMDB API but is not endorsed or certified by TMDB.” Follow [TMDB attribution requirements](https://developer.themoviedb.org/docs/faq). Phase 4A adds no public provider content.

## Operational boundaries

Only GET search/details for movie or TV and CORS preflight are supported. Person search, arbitrary upstream URLs, provider headers and season episode lists are not forwarded. English summaries expose genre IDs; detail responses include names. Null means missing, not zero. Each warm instance caches at most 100 successful normalized results for five minutes and budgets 40 upstream attempts per minute. TMDB 429 pauses that instance; cold starts/other instances do not share counters. There is no paid cache, durable global quota, or background sync. Fetch timeout: six seconds (five per auth request). Do not log request headers, tokens or private query histories.

The handler/auth tests intercept HTTP (real SDK, synthetic users/provider responses); database integration tests use embedded PostgreSQL with synthetic Auth roles. Neither is a live TMDB or hosted authorization test. To type-check the Edge entry locally with Deno 2 after npm ci: `deno check --config supabase/functions/tmdb/deno.json --node-modules-dir=manual --no-lock supabase/functions/tmdb/index.ts`.

**Acceptance status:** the Phase 4A migration and access policies have been exercised locally, and the Edge entry point type-checked with Deno. The repository checks do not supply a real TMDB token or apply this migration to the hosted project. Steps 4–7 are the outstanding hosted acceptance path, not deployment actions performed by GitHub Pages.
