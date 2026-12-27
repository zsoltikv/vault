# Architecture and trust boundaries

## Implemented foundation

Vite bundles a strict TypeScript React client. Tailwind v4 integrates through its Vite plugin. The app entry renders owner access; signed-out and unavailable states use the public launch shell, while verified owners reach the archive. Shared CSS owns tokens, layout and original artwork. Without public Supabase configuration the shell makes no backend requests. Configured builds use the private core below. Browser requests use the repository base path and hash routes so refreshes resolve to the static entry. Vitest checks rendered content; Playwright exercises the production preview. CI separates the read-only verification job from the Pages deployment identity.

The opening runs alongside Auth and archive reads. The destination mounts
inert: focus, shortcuts and native detail dialogs wait, not route or data
resolution. A top-layer dialog also covers an already-open search on resume.
The presentation clock stops on the completed wordmark if the owner read
is pending. Once ready, including a terminal access error, the signal tears
away. The 30-second recovery and retry remain owned by OwnerAccess; another
pending read after handoff shows the settled mark, not a new intro.

- A new document defaults to the full cut. [Navigation Timing](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceNavigationTiming/type)
  identifies reloads and history traversals for the short cut. A hash or
  menu change creates no document and cannot start playback.
- A [visibility change](https://developer.mozilla.org/en-US/docs/Web/API/Document/visibilitychange_event)
  to hidden unmounts the signal and cancels its timer. The next visible
  presentation plays the short cut, including after an interrupted opening.
  [Pagehide](https://developer.mozilla.org/en-US/docs/Web/API/Window/pagehide_event)
  and [pageshow](https://developer.mozilla.org/en-US/docs/Web/API/Window/pageshow_event)
  feed the same latch for history-cache restores. A document first opened
  in the background waits for its first presentation. Focus alone does nothing.
- [WebKit can suspend iOS pages](https://webkit.org/blog/8970/how-web-content-can-affect-power-usage/).
  A mobile process can disappear without a final event. A fresh navigation
  after termination plays in full, but a system restoration reported as a
  reload/history traversal gets the short cut. Conversely, a discarded tab
  reopened as a new navigation gets the full cut. No web API used here
  proves force-quit. No stored flags, age thresholds or worker changes.

## Private data path

Browser → Supabase Auth via GitHub OAuth → authorized PostgreSQL queries or Edge Functions. Verify JWTs and an explicitly provisioned owner mapping tied to the immutable provider identity. Do not trust usernames, email alone, user-editable metadata or frontend route guards. Reject non-owner provisioning/access; deny anonymous access. Enable RLS on each exposed table with owner-scoped policies and write checks. Verify unauthenticated, non-owner and cross-owner denial before enabling private features. Never ship service-role keys, OAuth client secrets or provider credentials to Vite.

Keep domain status transitions independent of UI; add provider adapters behind Edge Functions. Server-side secrets protect TMDB, IGDB/Twitch and Steam requests. Verify provider quotas, current terms and attribution before enabling each integration. Supported game collections are manual (IGDB-backed) and Steam; Xbox and PlayStation integrations are out of scope.

Postgres is authoritative. Separate provider identifiers from collection entries and season progress. Use context-scoped provider/type/id keys. An IGDB match links catalog metadata, not collection records; ambiguous game matches require review. Make imports idempotent and preserve owner edits. Validate backup versions, types and statuses before transactional import. Test reauthentication and full collection recovery after clearing browser storage. Never cache private responses in the PWA service worker.

Phase 2 implements GitHub PKCE, a transaction-end registration guard and owner-only RLS (see [setup](SUPABASE_SETUP.md)). The single archive is not partitioned by a client-supplied owner ID. A discriminated collection row holds title, status and canonical identity; secondary provider IDs, season progress and platform ownership reference it. A deferred foreign key plus atomic insertion RPC prevents orphan canonical IDs. Synced ownership and manual status occupy separate tables. Future backend functions must validate the caller JWT and check is_vault_owner using the caller-scoped client before accessing secrets or performing privileged work. Backup design: versioned envelope of entries, identifiers, seasons and ownership with stable references, validated and imported atomically; the three-title preview is not an export.

Steam has its own schema (see Phase 6.2 below); provider library membership does not extend platform ownership.

Phase 3 replaces the three-title preview with paged, ordered RLS-protected reads of collection entries and (for TV libraries) season progress. Only a successful owner response mounts the workspace. Hash navigation stays within the Pages base path; filters and local title search operate on the in-memory collection. Session loss removes private views. No media or Steam provider calls and no changes to SQL, Auth settings or deployment configuration.

Phase 4A adds a fixed-route TMDB Edge Function: Auth verifies the caller, a caller-scoped RPC checks ownership, and only then may the handler use its bounded in-memory cache or read from TMDB. The atomic, invoker-rights save_tmdb_details RPC reuses the existing canonical/alias uniqueness constraint. Catalog seasons and manually watched seasons are separate; deleting an entry cascades, but metadata refresh cannot reset status/progress. See [deployment and acceptance](TMDB_SETUP.md).

For future Phase 4C rendering, keep the decorative Image Gateway independent of owner data and provider services. Mount it behind semantic UI as an optional enhancement to a static composition; a renderer failure must not unmount the workspace.

## Manual Xbox / PlayStation archive

The existing manual game entry remains the canonical title and sole IGDB relationship. Two nullable, checked slots (`xbox_status`, `playstation_status`) represent independent platform memberships. Each slot can occur only once per title; NULL is no membership. They are restricted to manual game rows and inherit collection owner RLS. The invoker-rights `add_console_game` RPC inserts the canonical title and both memberships atomically; editing updates the same row only when both loaded slots still match. The existing canonical key prevents duplicate titles, and deleting the row removes both slots with no orphan records. The title-wide status is retained and shown as a fallback when no platform is selected. New titles store their initial selected status as this compatibility value (Xbox first when both are selected); changing or clearing a platform never rewrites it. No status is inferred from IGDB or Steam. Legacy Backlog stays in storage and backups, not as a selectable status. No console account integration or Edge Function change.

Overview counts unique console titles and unique titles per status; a title with differing console statuses can appear under more than one status. Platform and status filters match the same membership. The two Steam views read native Steam records only. See [migration rollout and backup contract](BACKUP_RESTORE.md#console-archive-rollout).

## Historical phases

## Phase 5A: Game identity boundaries

The old kind/provider/external-ID key was archive-wide, and ownership could reference aliases from multiple providers on one game entry. The additive migration scopes identifier uniqueness to kind, collection context, provider and ID. Film and TV retain the existing default namespace and keep their RPCs and foreign keys. Game contexts are `manual` (My Collection), `steam` and `xbox`. Ownership and platform aliases must reference the matching platform context. Existing single-provider game aliases identify the context of their existing row; ambiguous mixed-provider entries stop the transaction rather than silently splitting or merging data.

A future shared IGDB catalog can key metadata by IGDB ID, but must not share entry IDs, status, ownership, telemetry, activity or statistics. Provider credentials/authentication, refreshes, sync cursors, caches and failures must remain independent; disconnection of either provider must not affect the other or My Collection. Backups must preserve the context along with identifiers. Future catalog adapters should reuse TMDB's owner authorization pattern; no IGDB calls, Steam/Xbox integration, or production schema application are part of this migration.

The IGDB Edge Function uses the same caller JWT verification and owner RPC as TMDB, before reading cache or secrets. Twitch Client Credentials tokens are server-only, shared across concurrent acquisition attempts in a warm worker and discarded before expiry or on IGDB 401. Only fixed search, canonical detail and explicit refresh operations are exposed. A refresh uses a separate server-only Supabase client to write normalized catalog metadata keyed by IGDB ID; the owner can read via RLS but cannot write provider data through the browser. Refresh never mutates collection rows, aliases, status or platform tracking. Older observations cannot overwrite newer successful refreshes. See the [IGDB deployment guide](IGDB_SETUP.md) for rate limits, mapping rules and hosted acceptance.

Phase 5B.2 uses the authenticated IGDB detail GET for the selected canonical ID. Fullscreen search keeps the result tree mounted and uses its existing same-route history and focus return. Game details share the cinematic artwork layout with TMDB, but do not mount collection actions or read membership or telemetry. External IDs stay in the normalized response, not in the visible UI or history. Detail data is transient; dismissing a detail aborts its request, and fetching it never persists metadata or writes collection data in any context.

## Phase 5B.3: Manual game collection

The archive reads collection rows and external identifiers from the `manual` context only. Movies and TV already use that context. Games → My Collection displays the saved rows and their explicit Wishlist, Backlog, Playing or Completed status. The gallery and saved details read normalized IGDB metadata by canonical ID from PostgreSQL; they never need a live IGDB lookup. A missing catalog record leaves the saved title and controls usable, with fallback artwork.

Adding reuses already-persisted normalized metadata or invokes the owner-authorized IGDB refresh before calling the existing `add_collection_entry` RPC. The RPC atomically adds the entry and canonical identifier using the schema's `manual` defaults; context-scoped uniqueness also rejects concurrent duplicates. The metadata and entry commits are separate: a failed entry insert may leave valid reusable catalog metadata, but a failed metadata save does not insert a collection entry. Status writes and deletes match the specific entry ID, `kind = game` and `collection_context = manual`; they require a returned row. Manual deletion cascades to that entry's identifiers, not shared catalog metadata or other collection contexts.

The client reloads from Supabase after confirmed writes. A failed reload is distinguishable from a failed mutation and can be retried without resubmitting a confirmed write. Saved membership and status are not stored in the browser. IGDB platform labels are catalog information only; there are no ownership, telemetry, Steam/Xbox, or new dashboard workflows in this slice.

## Phase 5B.4: Manual dashboard and collection projections

The Supabase collection read still requests only the manual context. The workspace also checks context before projecting games into dashboard counts and queues, Recently Added, detail lookup and the My Collection gallery. Membership and status come from the persisted entry; normalized IGDB metadata is resolved independently for artwork and release date. Dashboard and gallery share the saved-detail dialog and refresh the same archive snapshot after confirmed writes. The game gallery preserves collection query order for Recent and breaks title/release ties by that same order; Release date shows newest known dates first and unknown dates last.

## Phase 6.2: Isolated Steam database

The additive migration leaves legacy collection entries, identifiers, platform ownership and Auth unchanged. Steam uses one profile and one library row per AppID, with no links to the manual or Xbox contexts or to legacy platform rows. Only an optional, non-unique foreign key to canonical IGDB metadata crosses the boundary. Mapping starts unresolved; a missing or ambiguous match leaves the foreign key null. A library row represents observed membership, not a purchase.

Owner RLS uses the existing verified GitHub identity check. The authenticated owner can read Steam data and update only the library status; it defaults to `Unassigned`. The server role can write provider data and sync state, but cannot set a status, change stable keys or delete rows. Future privileged endpoints must verify the owner before accessing secrets or writing. Removal from an authoritative library snapshot can be recorded without deleting the row or its telemetry.

Playtime stores nullable minute counts (total, last two weeks, Windows, Linux, macOS and Deck); these counts need not add up. Last played is nullable. Achievements separate definitions and global rarity from personal unlock state and timestamps. Missing progress rows represent unobserved achievements. An observed zero-minute playtime is stored as zero.

Sync runs have timestamps, a bounded checkpoint, a result code and one running slot per profile. Credentials and raw provider payloads do not belong in checkpoints or result codes.

## Phase 6.3: Secure Steam backend

`GET /functions/v1/steam?op=…` validates the caller JWT against Supabase Auth and requires `is_vault_owner()` before reading secrets, accessing the worker cache or contacting Steam. `profile`, `library` and `recent` accept no other parameters; `achievements`, `schema` and `rarity` require one positive uint32 `appId`. There are no writes, caller-supplied Steam account IDs or general-purpose upstream requests. The server reads `STEAM_ID64` and `STEAM_WEB_API_KEY`; only fixed Steam endpoints receive the account where required and the API key is sent in a header. Profile output contains display name and avatar, not the configured ID, profile URL or the raw payload.

Responses normalize provider observations only. Nullable fields and lists represent missing data; explicit zeros and empty lists remain distinct. An empty library envelope is unavailable, not an empty library; an explicit count must agree with the returned list. Last-played retains the provider's Unix seconds (including explicit zero); Steam's zero unlock timestamp means no timestamp. A privacy or unsupported-data outcome returns a generic 404, a malformed or failed response a generic 502, a timeout 504 and a limit 429 with bounded `Retry-After`. Failures do not become observations. No operation derives a manual status.

The reusable server client uses a six-second upstream deadline, a 4 MiB body limit, up to four concurrent misses and 30 dispatches per rolling minute per warm worker. Identical in-flight requests share one dispatch; successful observations are cached for one minute (recent), five minutes (profile, library, achievements) or one hour (schema, rarity). The cache is capped at 32 entries and 2 Mi JSON characters, and HTTP responses use `Cache-Control: no-store`. Limits and cache are worker-local, not a distributed sync budget. Secret rotation requires a fresh worker. These GET operations use no database writes or other providers.

## Phase 6.4: Resumable Steam library synchronization

`POST /functions/v1/steam?op=sync` accepts no body or additional parameters. It uses the same verified owner authorization before reading secrets, touching the cache or calling the service-role RPC. Each request imports at most ten AppIDs and returns run ID and progress. Repeat while the run is `running`; the next request after `succeeded` starts a fresh import. No scheduler or background work is started. Missing, malformed or empty library snapshots are not importable.

The service-role-only, security-invoker RPC serializes claims per configured profile and grants a 90-second lease. It validates account, run, lease and cursor while holding the run row lock, and applies catalog inserts, Steam upserts and checkpoint progression in one transaction. Retryable failures release the lease without changing the last accepted cursor; if release fails, it expires. A changed membership fingerprint closes the run as partial with HTTP 409 and preserves accepted rows; the next call starts from the new snapshot. Busy or stale requests also return 409. No sync deletes entries or marks unseen membership removed.

IGDB lookup verifies source ID 1 is Steam, then matches exact decimal AppID UIDs using [external game records](https://api-docs.igdb.com/#external-game). It counts distinct canonical IDs, rejecting malformed or potentially truncated results. Unique matches share canonical catalog rows without sharing Steam entry identity; new missing or ambiguous matches still import the Steam row. Neither an omitted Steam title/icon nor an inconclusive mapping replaces a known value. A Steam icon is stored separately and checked against its AppID. Steam import fills missing canonical catalog rows through the existing IGDB RPC without refreshing already cached canonical metadata. Request quotas and source validation cache are worker-local; there is no distributed IGDB quota.

## Phase 6.5: Steam playtime and activity

Each leased batch fetches a fresh library so an earlier cached observation cannot replace newer persisted playtime. The existing service-role RPC merges observed integer minute counts independently with the library upsert and cursor. Zero minutes is an observation; missing counts and zero or missing last-played timestamps do not replace known values. Total minutes come directly from Steam, never from platform totals. The lease start fences stale observations and `last_seen_at` records the accepted library batch.

The final batch also fetches recent activity. A response with an explicit count matching its entries replaces the preceding snapshot, including an authoritative count of zero. Missing, malformed or failed activity leaves the preceding snapshot and final-batch checkpoint unchanged. Earlier accepted batches remain committed. The owner-readable snapshot records one observation per profile, independently of library membership; it does not create library entries, ownership or manual statuses. There is no independent activity refresh, scheduling, achievement sync or frontend change.

## Phase 6.6A: Steam achievement synchronization

`POST /functions/v1/steam?op=sync-achievements` uses the existing owner gate and accepts no body or AppID override. Each call processes one active saved AppID in ascending order, with up to three fresh Steam requests (schema, personal achievements and global rarity); it reuses the bounded worker client. Repeat while the sweep is `running`. The initial highest AppID bounds the sweep; entries added above it or behind the cursor are picked up by the next sweep. `succeeded` means the cursor finished, not that every source supplied data. Provider failures are recorded and revisited on a subsequent sweep; rate limits and persistence failures release the lease without advancing the cursor, for retry of the same AppID.

The service-role-only, security-invoker RPC uses a separate checkpoint on the Steam profile. It locks the profile, verifies the 90-second lease and the claimed AppID, rejects stale observations, and writes definitions, progress, rarity, per-source availability and checkpoint advancement in one transaction. Achievement identifiers are matched exactly, including case and whitespace, within their AppID only. Unsupported denotes an explicit Steam no-stats response; missing or inaccessible data is unknown, malformed or unsuccessful requests are failed, and unmatched or missing rows are incomplete. An absent list is not an empty list. A schema contradicted by extra personal keys, including an apparent empty schema, does not replace the previous accepted definition set. Partial progress or rarity can fill previously unobserved values for matching current definitions but cannot replace established values. Unavailable unlock timestamps are null unless a known timestamp can be retained for an achievement still unlocked.

The owner-only, security-invoker summary uses the latest accepted definition set and only counts a complete personal snapshot that matches that set exactly. Older definition and progress rows are retained, not counted as current by default. A confirmed zero denominator has no completion percentage and cannot be perfect; otherwise Perfect Game requires every achievement unlocked. Latest-attempt availability is separate from last-known totals. No provider data sets the user's status, and no other collection context, game-statistics sync, schedule, or frontend is changed.

## Phase 6.6B: Personal Steam game statistics (historical, retired in 6.9.1)

`POST /functions/v1/steam?op=sync-stats` used the owner gate and accepted no body or AppID override. It shared the achievement sweep runner, but has an independent lease and cursor. Each call processes one active saved AppID with at most two fresh requests. Rate limits and persistence failures release the lease without advancing; other availability outcomes are recorded and revisited on a subsequent sweep. Definitions, values, availability and cursor advancement commit together through a service-role-only, security-invoker RPC.

Definitions and values match by AppID and exact case-sensitive API key. The sync path preserves the JSON number token as a bounded decimal and stores it in the existing PostgreSQL numeric field without passing through floating-point conversion. Explicit zero and negative values are observations; null or omitted values do not erase existing data. Valid matched values can be accepted in a partial response. If schema is unavailable, values can only update previously known keys and the result remains incomplete. An explicit no-stats response is unsupported; privacy and missing envelopes are unknown; malformed or unsuccessful requests are failed. Successful values require an exact current definition match, including explicitly empty lists. The read-only Steam operations, archive statuses and other collection contexts are unchanged.

## Phase 6.7A–B: Steam frontend data and collection

The owner-only Steam route reads persisted Supabase rows independently of My Collection. Active library rows are paged by Steam AppID; shared IGDB metadata is optional and never controls identity or status. Status writes target only the active Steam AppID and require confirmation. The collection shows persisted playtime and recent activity without deriving purchase or completion. Artwork falls back from the IGDB cover to the Steam icon, then to the archive placeholder.

Ignored is an owner-assigned Steam status, not a provider instruction. The normal shelf shows ignored entries by default. Its in-memory hide toggle narrows the visible results unless the status filter is explicitly set to Ignored. It does not change library totals, telemetry, synchronization, or Perfect Games membership. Backlog remains valid for legacy records but is not selectable.

AppID-scoped achievement reads keep definitions, observations and availability separate. The current import RPC creates a Steam profile row but does not populate its display name or avatar. The collection shows a neutral profile label unless those fields are persisted, with no live lookup or backend changes in this slice.

## Phase 6.7C–D: Steam game details and telemetry

Steam opens saved details by AppID in the existing archive dialog; browser history and focus return stay within the Steam shelf. The detail uses stored IGDB artwork and metadata when available, with Steam icon and archive fallbacks. Playtime shows each stored metric separately, including zero, with no platform summation or inferred status changes.

The latest accepted achievement definition set and the server's achievement summary govern progress and Perfect Game. Earlier retained observations are labeled last known when their timestamps predate the latest attempt; missing unlock rows are not locked. The latest source availability is shown separately.

## Phase 6.7E–F: Manual Steam synchronization and shelf controls

The owner can run two bodyless Edge operations: library plus recent activity, and achievements. Recent activity commits with the final library batch; there is no separate persisted activity refresh operation. The browser sends one request at a time, continues only on accepted advancing batches, and stops between batches on request or route exit. Resume uses server checkpoints, never a cursor supplied by the browser. The client honors Retry-After before allowing another operation; server leases remain the concurrency boundary across clients. Saved data stays visible on failures and is re-read after the operation stops.

Library history provides its last successful run timestamp; activity has a separate observation timestamp. Achievement sweeps clear their checkpoint at completion and persist the last completed traversal timestamp. The interface reports the observed batch count and per-source availability without treating a finished sweep as complete data. Steam-only search and status filtering preserve AppID identity. Numeric and time sorts put missing values last, keep observed zero, and break ties by title then AppID; achievement sorting uses saved, verified percentages.

## Phase 6.7 follow-up: Profile and sweep history

The final library batch optionally reads the configured account profile and persists the normalized display name and avatar in the existing service-role RPC. Missing or unavailable profile data preserves known metadata; rate limits release the lease for retry. The achievement RPC records the completed-sweep timestamp atomically with the checkpoint; an empty initial sweep or stale/released batch does not advance history. Completion denotes a persisted traversal, not complete provider data. The owner UI displays these timestamps beside the achievement availability summary.

## Phase 6.9.1: Steam Personal Statistics retirement

The Steam client and UI use library, activity and achievement data. Migration `202612090009` removes the Personal Statistics RPC, three dedicated tables and two profile columns, including the statistics lease and cursor. The migration uses restricted drops in one transaction. Any future rollout must replace the old frontend and Edge Function before dropping the schema they used.

## Phase 6.9.2: Automatic Steam synchronization

A named Supabase Cron job posts every five minutes via pg_net once explicitly enabled. The dedicated Edge handler verifies a timestamped HMAC-SHA256 signature before reading Steam credentials or using persistence. Vault and an Edge secret hold the signing key. pg_net queues a short-lived signature. Requests accept an empty body or the empty JSON object used by Cron. The manual Steam endpoint still authenticates the owner JWT and checks ownership.

Phase 10 adds a migration-first replay fence, deployed during Phase 10B: an authenticated timestamp is consumed atomically with the automatic database claim, even when a tick has no work. The previous RPC remains for manual Steam and deployment compatibility. See the [security audit](SECURITY_AUDIT.md) for role inventory and hosted acceptance.

The private scheduler row stores the enable switch, 24-hour defaults, shared lease, budget, retry deadline, and last outcome. Automatic claims resume unfinished work before starting another traversal, with library work first when both are eligible to start. The next refresh is due about 24 hours after the prior traversal started. Library runs use their persisted start time, and achievements keep one start anchor for the entire sweep, including manual and zero-item sweeps. Earlier achievement history provides a fallback until the first new anchor is recorded. An explicit zero-game library snapshot refreshes recent activity and records a completed traversal while retaining saved library rows and statuses. Idle claims do no provider work.

Both Edge paths acquire a 120-second database fence. A fixed service-role RPC verifies that fence and delegates to the existing independently fenced 90-second library or achievement RPC in the same transaction. Each invocation runs one batch of up to ten library entries or one AppID with three achievement requests. A batch claim or accepted commit reply is saved with the checkpoint so a retry under the same lease can recover the reply without advancing twice. The most recent finalization records its lease and outcome for idempotent retry. An unconfirmed finalization yields stale or an error. Empty achievement completion is durable in the inner claim transaction even if finalization is lost.

The shared gate reserves at most ten batches in a rolling minute, accounting conservatively through batch finish. During synchronization, Steam, IGDB and Twitch Retry-After deadlines are persisted under the active fence as soon as the response is observed. Later updates cannot shorten the deadline. The first claim that detects an abandoned lease adds a five-minute recovery delay while preserving any longer recorded cooldown and all checkpoints. Transient errors back off from five minutes to one hour. Rejected credentials and missing configuration pause work for 24 hours. An automatic achievement read failure is retried up to three times before recording failed-source availability and continuing. Rate limits and failed persistence leave the cursor in place. A completed traversal can contain unavailable sources. A crash or database outage between receiving a provider response and recording its cooldown can still lose the exact Retry-After. The five-minute recovery delay bounds how soon work resumes in that case, but may be shorter than the lost deadline.

Retries, contention, and library growth can push a traversal past the daily target. If already overdue when it finishes, the next eligible tick can start a fresh traversal. The scheduler never replays missed intervals, and each tick still runs at most one batch.

At the accepted 88-AppID baseline, a clean cycle uses nine library batches, 88 achievement batches, about 275 Steam requests, up to 27 IGDB queries and up to nine Twitch token requests if every library batch runs on a cold worker. At a five-minute cadence it takes about eight hours without contention or retries. Cron makes up to 288 Edge calls per day (8,640 per 30 days), including idle calls. Idle ticks use one database gate call and no provider requests. A working tick normally uses four RPC calls (gate claim, inner claim, commit, gate finish). Review actual usage before leaving Cron enabled. See the [hosted rollout and rollback checklist](STEAM_SCHEDULER_ROLLOUT.md).

## Phase 8A — Public PWA shell

Vite emits a scope-relative worker with a release hash derived from the exact built JavaScript/CSS asset list, worker source, HTML source and manifest source. Installation precaches only those public, content-hashed URLs using anonymous, non-redirecting requests. No runtime request writes Cache Storage. Only exact allowlisted script/style reads can use that cache; Supabase, providers, authenticated requests, callback URLs and private data do not enter it. Asset cache misses go to the network. The app document is never stored in Cache Storage: the clean scope root revalidates online and shows a public connection notice only when the network request fails. Query-bearing navigations, including PKCE callbacks, use the browser's regular network path.

New workers wait for old clients to close before activating; activation removes only older VAULT shell caches for the same scope. The current worker does not substitute old content for new asset paths, reload open clients or touch the Supabase SDK session. The app needs a connection for authentication and archive access. Offline fallback requires a prior successful worker installation. Manifest, icons and worker registration resolve within the GitHub Pages repository path.

## Phase 9A — Application backup

The [backup contract](BACKUP_RESTORE.md) covers the initialized owner's JSON archive and is separate from Supabase disaster recovery. A one-snapshot, allowlisted export and a versioned restore plan run entirely in PostgreSQL behind owner-checked RPCs. The browser validates and previews before confirmation; PostgreSQL revalidates and checks the preview revision while excluding concurrent writes. Restore inserts missing records, preserves existing values and updates only unassigned active Steam statuses; provider and scheduler state are not restored. The Settings download uses an in-memory object URL, and no backup request is eligible for service worker caching.

## Phase 11E — Production frontend composition

The owner gate still mounts the workspace only after the existing Supabase decision. The public Origin and authenticated archive each own a disposable, data-independent Core host; authenticated navigation moves one live canvas between slots. No fixture, owner title or telemetry reaches the renderer. The lazily loaded engine retains seeded correspondence across presets, snapshots an interrupted blend, pauses draws offscreen/hidden or behind native dialogs, and releases observers, frames and GPU resources when its host is torn down. It uses a matching still for reduced motion, manually paused motion and unavailable/lost WebGL. Neither service-worker behavior nor private storage boundaries changed.

Collection density is in-memory UI state. Movie, TV and manual-game shelves filter and sort all loaded entries but mount an initial 48 cards; “Show more titles” reveals the next batch and moves focus to the first newly shown card. Search and detail dialogs continue to use their existing provider adapters, mutation flows and browser history. The overview Steam projection reads only AppIDs through the existing owner check and RLS; Perfect Games combines active AppIDs with the existing server-calculated flag. Neither reads live providers nor infers manual status. Steam detail and synchronization, OAuth, and the backup/restore contract remain unchanged.

### Phase 11F — Settings renderer handoff

The shared Core marks a newly attached slot `pending` before the first intersection report. A visible Settings entry with a live context can draw the existing bounded transition as `morphing`. The engine cancels scheduling and publishes `still` only when the Settings print takes over. A hidden or offscreen Settings slot settles directly, as do pause, reduced motion, dialog suspension or context loss. Visibility, resize, pointer activity and context restoration cannot restart settled Settings; an animated destination can reuse the existing canvas and context. See the [local acceptance record](PHASE_11F.md).

## Responsive IGDB artwork

Saved IGDB cover and artwork IDs and the Backup v3 payload stay unchanged. The
client validates those IDs before constructing URLs on the IGDB CDN. One
shared selector measures the reserved frame in CSS pixels, multiplies by
device pixel ratio (clamped to 1–3), and chooses the first documented Fit box
that covers both axes, or the largest tier in that profile. Dashboard:
90 × 128, then 180 × 256; list and detail posters: 264 × 374, 528 × 748,
then the 1920 × 1080 Fit box; detail backgrounds: 1280 × 720, then
1920 × 1080. The limits are bounding boxes, not intrinsic dimensions.
The existing landscape fallbacks keep the 720p URL.

List images use native lazy loading, while initially visible detail images
load eagerly with high priority. The client debounces frame and DPR changes
for 150 ms and only upgrades during a mount. A replacement becomes visible
only after successful decode; failed upgrades retain the last good image.
An artwork identity change clears previous loading and failure state.
Initial failures retain each surface's existing artwork, Steam icon or
placeholder fallbacks. The stable CDN URLs use the browser's normal HTTP
cache; no image proxy, persistent client cache or service worker change.

## ORACLE Phase 2: reading IGDB catalog dates

The V2 client accepts optional structured IGDB release metadata alongside
legacy `releasedAt`. Search, dashboard and shelf project the year. Details
show the supplied day, month, quarter or year in English, with a machine-readable
date only for day precision. Explicit TBD does not borrow a legacy date.
Legacy records supply at most a year; unknown dates display TBA in details.
Quarter start months are sorting keys only, never inferred release dates.

The shared Steam detail panel labels this as an IGDB catalog date, not a
Steam store launch. The reader does not refresh metadata, change saved data,
or supply a monitoring baseline. The existing provider, backup, synchronization
and push paths remain unchanged.

## ORACLE Phase 3: IGDB enrichment and archive compatibility (local)

The existing owner-only IGDB handler now enriches details and explicit
refreshes with a bounded, complete set of linked release records. Search
and Steam mapping remain independent of this lookup. The general catalog
selection is deterministic across regions and platforms, not a Steam store
date. An incomplete lookup can fall back to legacy metadata on GET only.
A failed refresh never persists a fallback; only an explicit empty link
list can clear a saved release. The existing timestamp-guarded metadata RPC
persists one selected release, not monitoring history.

[Migration 0018](../supabase/migrations/202612230018_igdb_release_backup_v3.sql)
accepts the known pre-v3 and historical staging v3 function bodies. The
[backup contract](BACKUP_RESTORE.md#igdb-catalog-precision-format-3-local-integration)
preserves structured metadata in the existing archive projection and keeps
legacy imports strict. The previous Phase 2 note describes the pre-port
backend; no hosted deployment has been made as part of this integration.

## ORACLE Phase 4: local release history

[The transition](../supabase/functions/_shared/release-monitor.ts) consumes
explicit synthetic observations, not catalog summaries. It shares the IGDB
normalizer, checks the complete reference set and compares distinct calendar
facts within one game, provider, platform and region. It returns a replacement
snapshot and history together or rejects the whole observation. No handler,
database writer, schedule or delivery code invokes it. This is catalog
evidence, not a Steam launch or notification. Durable updates would require
per-stream serialization and one database transaction; see the
[Phase 4 report](oracle/PHASE_4_RELEASE_MONITORING.md).

## ORACLE Phase 5: transactional release storage (local only)

[Migration 0019](../supabase/migrations/202612230019_oracle_monitoring.sql)
adds a private, RLS-enabled schema with one full baseline per IGDB game
and a separate ordered event log. No runtime grants or RPCs. The
[transaction adapter](../supabase/functions/_shared/release-store.ts)
requires a pinned connection. A transaction-scoped advisory lock covers
initialization as well as updates. A separate READ COMMITTED row read
after the lock feeds the unchanged Phase 4 comparator. A guarded revision
update and one event batch commit together. The log is not loaded on each
write. Never split the callback across HTTP requests.

The [local verification report](oracle/PHASE_5_DURABLE_MONITORING.md)
covers PostgreSQL concurrency, retries and recovery. No provider, client,
scheduler, delivery or hosted database is connected to this storage.

## ORACLE Phase 6: restricted local execution

The [internal executor](../supabase/functions/_shared/release-execution.ts)
accepts a pinned transaction factory and a [provider adapter](../supabase/functions/_shared/release-provider.ts).
Only synthetic data is wired in tests. No HTTP entry point, client import,
provider request, schedule or notification is registered. The observation
clock belongs to the caller. The Phase 4 transition still normalizes and
compares the complete set inside the Phase 5 transaction.

[Migration 0020](../supabase/migrations/202612230020_oracle_writer.sql)
adds a NOLOGIN role with no members. Transaction-local RLS scope restricts
the head to the requested IGDB game. The role may append events for the
current revision but cannot read or modify history. No client or service
role receives access. Lost commit acknowledgements require a fresh,
serialized head check, not a second write. See the [Phase 6 report](oracle/PHASE_6_SECURE_EXECUTION.md)
for the driver contract, ambiguous outcomes and local sizing evidence.

## ORACLE Phase 7: connection and recovery (local only)

The exclusive [lease adapter](../supabase/functions/_shared/release-connection.ts)
returns only acknowledged healthy sessions and discards failures. Only the
local libpq test harness supplies a lease. No deployed login or pooler is configured.
[Migration 0021](../supabase/migrations/202612230021_oracle_receipts.sql)
records an immutable, scoped fingerprint on each head write in the same
transaction. A matching receipt can prove an intermediate observation even
after a later silent revision. Missing historical evidence remains unknown.
See the [recovery report](oracle/PHASE_7_CONNECTION_RECOVERY.md).

## ORACLE Phase 8: private Node runtime (offline validation)

The [Node adapter](../server/oracle/runtime.ts) leases one direct libpq
worker per active transaction. Only a synthetic loopback configuration is
accepted. The adapter does not assume continuity across reconnects; missing
evidence after an ambiguous commit requires review. This is not a Pages
component, Edge deployment or verified Supavisor integration. See the
[operational report](oracle/PHASE_8_RUNTIME_OPERATIONAL_READINESS.md).

## ORACLE Phase 9: deployment decision (local validation)

Prefer one bounded private Node job with at most two direct libpq connections,
drained at the end of each run. This is a deployment proposal, not an enabled
job. Application FIFO admission and separate direct backends were tested;
external transaction pooling was not. See the [decision and retention model](oracle/PHASE_9_POOLER_DEPLOYMENT_ARCHITECTURE.md).

## ORACLE Phase 10: durable bounded processing (local only)

The [batch coordinator](../server/oracle/batch.ts) stores an ordered frozen
manifest, a fenced lease, a contiguous cursor and the lifetime attempt
budget for the current position. Only one batch runs at a time. The existing
executor writes its success checkpoint in the same transaction as the head,
receipt and events. Uncertain work requires evidence, not blind replay.
See [Phase 10](oracle/PHASE_10_RESILIENT_PROCESSING_RECOVERY.md).

## ORACLE Phase 11: private run catalog (local only)

The [run coordinator](../server/oracle/run.ts) reserves a complete ordered
digest plan, then materializes bounded Phase 10 manifests. Each batch change
fences and updates its owning run in PostgreSQL, including reservations,
checkpoints and review. Execution is serial, explicit and synthetic only.
[Phase 11](oracle/PHASE_11_MULTI_BATCH_ORCHESTRATION.md) describes discovery,
limits and recovery. No provider, browser or scheduling entry point was added.

## ORACLE Phase 12: local operational safety

[Lifecycle 0024](../supabase/migrations/202612240024_oracle_lifecycle.sql)
separates stable inspection from explicit, authenticated PostgreSQL decisions.
The ordinary writer cannot clear review. Global manifest/copy admission is
durable. Verified copies of complete runs and quarantined reconstructions
never delete or replace the live evidence. No background job or public RPC.
See the [policy](oracle/PHASE_12_OPERATIONAL_SAFETY_DATA_LIFECYCLE.md) and
[local runbook](oracle/ORACLE_OPERATIONS_RUNBOOK.md).

## ORACLE Phase 13: isolated environment validation

The [read-only preflight](../server/oracle/preflight.ts) checks the local
PostgreSQL 17 schema and privileges against the reviewed Phase 12 contract.
The direct TLS runtime now checks the pinned database incarnation and
effective login on each transaction, not only at connection time. A change
requires independent continuity review, not automatic pin rotation. The
local admission queue and simulated backend handoff are not an external
transaction pooler. [Evidence and limits](oracle/PHASE_13_DEPLOYMENT_ENVIRONMENT_VALIDATION.md).

## ORACLE release delivery (local acceptance)

The owner opts into one exact platform per saved record. A signed vault-push
tick reads only leased targets. The existing monitor supplies the transition;
one service-only RPC fences the lease, locks the IGDB stream, updates only the
verified release record and commits receipts, events and existing Push queue
entries together. Dispatch rechecks watch generation, membership, latest fact
and device validity. No general historical replay or browser writer is exposed.
See [acceptance boundaries](oracle/ORACLE_FINAL_ACCEPTANCE.md).
