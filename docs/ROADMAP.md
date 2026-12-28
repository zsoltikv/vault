# Delivery phases

1. **Foundation:** docs, strict tooling, tests, validated Pages workflow, temporary responsive launch identity.
2. **Private core:** owner-approved Supabase/GitHub configuration, database migrations, RLS denial tests, session recovery and account states. Confirm restored data after clearing Safari storage.
3. **Cinematic workspace:** responsive dashboard, local archive search, filtered collections, read-only media and season details, and reduced-motion design system.
4. **Film and TV:** TMDB adapter, attribution, global search foundation, movie statuses and season-level TV progress.
5. **Games:** 5A establishes independent collection identities and the IGDB backend. 5B completes the IGDB frontend and manual game collection management.
6. **Steam:** Independent integration and synchronization.
7. **Xbox — cancelled:** Xbox and PlayStation integrations are excluded. Phase numbering remains unchanged.
8. **PWA and iPhone:** 8A local implementation and verification; 8B separately authorized deployment and hosted/physical iPhone acceptance.
9. **Backup and restore:** Validated archive round trips.
10. **Audit:** Security and functional acceptance, plus pre-overhaul codebase cleanup.
11. **Creative Rebirth:** Explore distinct concepts and working interactive prototypes from the owner's seven saved references before choosing the final visual identity and frontend overhaul.
12. **Final acceptance:** Final cleanup, performance optimization and regression testing.

Finish functional development first. The current appearance is provisional: use the existing design system and prioritize usability, accessibility and stability. Phase 11 is not bound to the current identity, palette, layout or Image Gateway; it must preserve functionality, data, security and iPhone usability.

At each phase, verify the production path, record limitations, update progress, commit and push. No new accounts, real secrets or backend deployment in Phase 1.

Steam phase sequence: verify available fields and exact IGDB matches → add isolated Steam storage → secure read-only backend → initial/manual idempotent imports → playtime and activity → achievements and rarity → incremental daily sync → game detail and gaming dashboard. Preserve statuses and partial-data semantics at each step. Validate terms and free-tier budget before enabling synchronization.

Film/TV split: 4A delivers backend proxy, metadata migration and typed services only. 4B will connect search, details, artwork, credits and collection edits to the UI after separate authorization and hosted acceptance.

## Phase 4B.5: Functional Verification and Finalization

Phase 4B implementation is complete. Final verification covers the wired movie/TV search, pagination and obsolete-request cancellation; details and collection mutations; canonical duplicate prevention; TV season progress and metadata refresh; dashboard synchronization and dynamic artwork; fallback/error states; responsive and accessible behavior; and required TMDB attribution. Automated browser tests use synthetic provider/Auth responses, while database tests use a local embedded database; these do not establish hosted authorization or provider acceptance.

Remaining manual acceptance:

- In a controlled hosted environment, verify invalid/expired bearer tokens are denied with HTTP 401 and an authenticated non-owner is denied with HTTP 403. Do not create an unauthorized production account.
- With the authorized owner account, verify the deployed Phase 4B movie/TV search, detail, add/update/remove, season progress, metadata refresh, dashboard artwork/synchronization and TMDB attribution.
- Test native Safari on a physical iPhone. Browser emulation and CI's iPhone-profile WebKit are not physical-device acceptance.

Do not begin Phase 4C until this acceptance is deliberately authorized; its redesign remains separately planned below.

## Phase 4C: Experimental Cinematic Visual Overhaul

Phases 4C.1–4C.7 are complete: the owner approved the [Image Gateway references](DESIGN_SYSTEM.md), and the delivered scenes passed local visual checks and CI browser regression checks. Physical Safari and hosted acceptance remain separate verification items, not evidence supplied by emulation.

| Slice | Deliverable                                                      | How to verify it                                                                                                                                                                             |
| ----- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4C.1  | Approved Image Gateway concepts (complete)                       | Identify the primary action in both stills; compare type, focal point and materials with the design direction.                                                                               |
| 4C.2  | Apply the composition to the workspace shell and navigation      | Compare browser screenshots with the concept; reach each destination by keyboard and touch.                                                                                                  |
| 4C.3  | One original procedural sculpture and its static counterpart     | Disable WebGL and enable reduced motion separately; the composition and immediate access to the archive must survive both.                                                                   |
| 4C.4  | One collection-to-detail gallery transition                      | Open a title and return; verify artwork continuity, focus restoration and the missing-artwork state.                                                                                         |
| 4C.5  | Full-screen archive search                                       | Find a title, handle no results and dismiss back to the invoking control, including with the iPhone keyboard visible.                                                                        |
| 4C.6  | Performance and fidelity pass on the delivered scenes (complete) | Compare final desktop and iPhone renders; profile rendering on scroll and tab hide, and distinguish physical Safari results from WebKit emulation.                                           |
| 4C.7  | Canonical detail artwork, living Gateway and editorial polish    | Verify entry-point parity, interaction and suspension, compact controls and accessible details in Chromium and iPhone-profile WebKit. Physical Safari and hosted acceptance remain separate. |

## Phase 5A: Collection architecture

Prepare the owner-only database for independent My Collection, Steam and Xbox game entries, deduplicated within each context. Shared IGDB catalog metadata may be added without merging records, statuses, ownership, playtime, achievements, activity or statistics. Keep provider authentication, synchronization, caching, errors and refresh independent. Preserve the existing film and TV paths. Phase 5A does not implement Steam or Xbox; do not apply the production migration without owner approval.

The original Phase 5A follow-ups were the IGDB catalog and manual Games flows, independent Steam integration, and Xbox feasibility. The Xbox follow-up was later cancelled.

Phase 5A also delivers the owner-authorized IGDB search, canonical details, typed service and provider-only catalog refresh. The [IGDB deployment guide](IGDB_SETUP.md) describes the separately authorized production migration and hosted verification. Phase 5B connects manual Games interactions to the backend; neither Steam nor Xbox is implemented here.

### Phase 5A hosted acceptance

The owner confirmed both migrations were applied and the IGDB Edge Function is active. Twitch authentication, owner search/details, metadata refresh/persistence/retrieval, and HTTP 401 for anonymous and invalid-token calls were verified. Hosted expired-token and valid authenticated non-owner checks are tracked separately below.

### Phase 5B — Games frontend

- **5B.1 — IGDB search (complete):** the fullscreen search shows IGDB in All and Games, with independent pagination and exact-title ranking within the returned page only. The owner confirmed hosted desktop and physical iPhone search.
- **5B.2 — Game details:** delivered canonical read-only IGDB details. The owner confirmed hosted desktop; physical iPhone acceptance and CI results are not recorded. The owner-reported Clair Obscur: Expedition 33 artwork crop is deferred to Phase 11.
- **5B.3 — Game collection writes and statuses:** implemented manual-only add, status changes, confirmed removal, and a Games → My Collection gallery with persisted IGDB details. Hosted owner and physical iPhone acceptance confirmed; CI (desktop Chromium and iPhone-profile WebKit) passed.
- **5B.4 — Dashboard integration:** manual-only game counts, status summary, queues and Recently Added; status filters and sorting in My Collection; saved details from both views. All 12 hosted owner checks passed, including desktop and physical iPhone. [CI and Pages deployment](https://github.com/zsoltikv/vault/actions/runs/48096358747) passed, including desktop Chromium and iPhone-profile WebKit.

- **5B.5 — Functional verification and closure (complete):** the full local fixture suite passed; see the [verification record](PROGRESS.md#phase-5b5--igdb-functional-verification-and-closure). Phase 5B implementation is complete; hosted security acceptance remains separate. The existing Vite chunk-size warning is deferred to Phase 10/12.

### Phase 6 — Steam (complete)

- **6.1 — API research (complete):** verified library fields, sampled achievement and statistics coverage, and exact Steam AppID mapping through IGDB; see the [research record](PROGRESS.md#phase-61--steam-api-research).
- **6.2 — Database architecture:** additive, owner-only Steam storage, verified locally without production access. No provider or UI implementation.
- **6.3 — Secure Steam backend:** owner-only, read-only Steam Edge Function and bounded server API client; no deployment or live provider verification.
- **6.4 — Library synchronization and IGDB mapping:** owner-authorized manual batches, resumable checkpoints, exact AppID matching and Steam artwork fallback. Verified locally with synthetic providers; not deployed. Scheduling and presentation follow separately.
- **6.5 — Playtime and activity:** bounded library batches persist observed minutes and last-played timestamps; the final batch replaces the recent-activity snapshot only after an authoritative response. No scheduling or frontend changes.
- **6.6A — Achievement synchronization:** owner-gated sweeps persist Steam definitions, personal unlocks and global rarity for saved AppIDs. Per-source availability is separate from last-known totals, and Perfect Game never sets a status.
- **6.6B — Personal game statistics (historical, retired in 6.9.1):** owner-gated sweeps persist exact numeric observations and matching definitions without changing collection statuses.
- **6.7A–B — Steam frontend data and collection:** owner-only persisted reads and an independent Steam collection by AppID. Detail and later frontend slices are not included.
- **6.7C–D — Steam details and telemetry:** AppID-specific dialogs, independent status and playtime, achievements and exact personal statistics. Synchronization UI is not included.
- **6.7E–F — Steam synchronization and shelf controls:** owner-started bounded batches, checkpoint resume, availability feedback, and Steam-only search, filters and sorting. The profile and completed-sweep history follow-up is implemented and locally verified. Phase 6.7 local implementation is complete; hosted acceptance remains pending in Phase 6.8.

- **6.8 — Deployment and functional acceptance (complete):** production backup, isolated restore, additive migrations, secure Edge deployment, hosted library and telemetry synchronization, repeat synchronization, desktop and physical iPhone functional acceptance. Remaining visual refinement and hosted security acceptance are deferred to their designated phases.

### Phase 6.9.1 — Retire Steam Personal Statistics

Game-specific Personal Statistics have been removed from the UI, backend and production database. Manual library and achievement synchronization, existing collection data and checkpoints are preserved. Hosted retirement is complete.

### Phase 6.9.2 — Automatic Steam synchronization

Server-side daily library, activity and achievement refreshes use bounded existing batches and a shared persistent gate. Implementation is complete and deployed. Cron is active, and initial automatic execution and recovery have been verified. See the [hosted checklist](STEAM_SCHEDULER_ROLLOUT.md).

### Phase 6.9.3 — Hosted rollout and acceptance (in progress)

Production migrations, Edge deployments, HMAC authentication, Cron activation, automatic library completion, achievement checkpoint continuation and cooldown recovery are verified.

The first full achievement traversal, idle behavior, retained counts, seven Perfect Games and all ten hosted frontend checks passed. Recurring daily scheduling and post-automation manual synchronization verification remain pending; final hosted acceptance is not complete. See [PROGRESS.md](PROGRESS.md#phase-693--production-rollout-and-initial-hosted-acceptance).

Phase 7 is skipped. Existing Xbox schema and fixture history are retained; any cleanup requires its own scope.

### Phase 8 — PWA and iPhone (complete)

- **8A — Local implementation:** provisional VAULT install identity, versioned public-only shell cache, offline connection notice, and iPhone viewport, safe-area and dialog fixes. Supported game contexts are My Collection (IGDB) and Steam Collection.
- **8B — Complete:** hosted deployment, desktop installation and release update, physical iPhone installation, OAuth, session recovery, offline behavior and functional acceptance passed. See PROGRESS.md for evidence and remaining limitations.

### Phase 9 — Backup and restore (complete)

- **9A — Local implementation:** owner-authorized archive export, validated preview, non-destructive transactional restore. See the [backup contract](BACKUP_RESTORE.md).
- **9B — Complete:** isolated migration and archive round trip, production deployment, hosted anonymous RPC denial, desktop and physical iPhone functional acceptance passed. Hosted authenticated non-owner HTTP acceptance is deferred to Phase 12. See PROGRESS.md for verification evidence and limitations.

### Phase 10 — Security audit and cleanup

- **10A — Local audit and hardening:** see the [security audit](SECURITY_AUDIT.md) and [verification record](PROGRESS.md#phase-10a--security-audit-and-cleanup). The reviewed changes were deployed during Phase 10B.
- **10A.1 — Local cleanup and review follow-up:** see the [repository cleanup inventory](SECURITY_AUDIT.md#phase-10a1--repository-cleanup-and-review-follow-up). Confirmed dead code is removed; the existing owner-access shell and Image Gateway remain active. TMDB now reports its effective shared cooldown, and isolated PostgreSQL checks cover scheduler replay and expiry under concurrent claims.
- **10B — Closed with documented verification limits:** production migration, Edge/Pages rollout, scheduler recovery, direct HTTP authorization checks, isolated non-owner SQL checks and final desktop/physical iPhone functional checks passed. See the [production verification record](PROGRESS.md#phase-10b--production-rollout-and-acceptance). Remaining security acceptance is deferred to Phase 12; Phase 6.9 operational acceptance remains separate.

### Phase 11 — Creative Rebirth

The owner approved [11D.2 — The Memory Core](../prototypes/memory-core/README.md#phase-11d2--signature-experience). Phase 11E applied the identity in the implementation branch. [Phase 11F](PHASE_11F.md) refines the existing design and the Settings renderer handoff for local owner review. Physical iPhone and hosted acceptance remain pending; no rollout is recorded.

Preserve established application behavior, owner-only security, independent My Collection and Steam Collection identities, backup compatibility and PWA support. Xbox and PlayStation integrations remain excluded.

### Phase 12 — Deferred security acceptance

- **12A / 12A.1 — Local audit and regressions:** see the [audit and verification record](PHASE_12A.md). The two P2 corrections do not close production acceptance or authorize rollout.

Complete the outstanding checks listed in the [security audit closure](SECURITY_AUDIT.md#phase-10b--executed-acceptance-and-deferred-checks), including actual expired-token rejection and controlled valid non-owner HTTP denial. Do not weaken production registration protection.

Phase 6.9 usage review and post-automation manual synchronization acceptance remain separately tracked until verified.

## Post-release maintenance — Console Archive Refinement

Preserve the released Memory Core and owner-only architecture. Replace My Collection with a manual Xbox / PlayStation shelf, independent of Steam; remove Recently Added and active Backlog workflows; refine the game shelves and detail actions; and present durations, achievement completion and Last Played for everyday reading. Rehearse the additive migration and versioned backup flow locally before any separately authorized release. Physical iPhone and hosted verification follow the owner review.

### High-resolution game artwork

Use the existing IGDB IDs across Dashboard, Search, Collection, game details,
Steam Library and Perfect Games. Select display-sized Fit variants for each
frame and display density, preserve fallback order and artwork framing, and
verify locally in desktop Chromium and iPhone-profile WebKit. No data-model,
Backup v3, Steam synchronization or Web Push work is in scope. Hosted rollout
and physical-device acceptance are separate from this local milestone.

### Crimson CRT opening

Replace the silver lockup with the [two-cut signal sequence](DESIGN_SYSTEM.md#crimson-crt-opening).
Keep initialization concurrent, resume on foreground, hold for pending reads
and retain the existing recovery and deep-link behavior. Physical Home Screen
and app-switcher checks remain separate from browser emulation.

### Crimson CRT archive — feature review

Carry the opening's visual identity into the public Origin and all existing
archive routes. Preserve the opening and game sheet. Compare desktop, tablet
and phone renders using synthetic records. Owner review precedes any merge
or Pages deployment; installed-device acceptance is separate.
