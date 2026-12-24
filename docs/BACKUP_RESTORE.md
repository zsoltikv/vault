# Archive backup and restore — formats 1, 2 and 3

Use **Settings → Backup & Restore → Export backup → Download JSON**. The second action keeps the download under a browser/user gesture, including in Safari. The UTF-8 file is named `vault-backup-<UTC timestamp>.json`. Keep it private: it is **not encrypted or signed**, and a valid format does not certify its origin. Only restore a file you trust. VAULT does not store a downloaded copy, upload it to another provider, or place its contents in URLs or service worker caches.

## Envelope and records

A version 1 document has exactly the keys below. All buckets are required arrays (empty is valid); all row properties are required even when their value is nullable. The [format allowlist](../src/services/backupSchema.json) specifies exact keys, types, enum values, lengths and per-array bounds. The browser and database validate independently. A file is limited to 8 MiB and each top-level bucket to 20,000 rows, with smaller bounds for nested catalog arrays. The database also limits the PostgreSQL JSON representation to 8 MiB and rejects incomplete or invalid data rather than issuing a partial backup. IDs are decimal integers where numeric, canonical UUID strings for archive references, or strings for external identifiers. Dates are ISO calendar dates and timestamps have an explicit offset.

| Key                                | Contents                                                                                                                                                                                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `format`, `version`, `exported_at` | `"vault-archive"`, integer `1`, UTC export timestamp.                                                                                                                                                                                                                          |
| `entries`                          | UUID, title, kind, context, status, canonical provider and external ID, original added timestamp. Includes Movies, TV Shows and manual games; also preserves supported legacy Steam-context archive entries without merging them with Xbox / PlayStation or native Steam rows. |
| `identifiers`                      | Canonical and secondary aliases: entry UUID, kind, context, provider and external ID. No Xbox or PlayStation integration aliases.                                                                                                                                              |
| `seasons`                          | TV UUID, season number (including specials at 0) and watched boolean. Progress can exist without current TMDB season metadata.                                                                                                                                                 |
| `tmdb`, `tmdb_seasons`             | Saved normalized metadata linked by archive UUID and TMDB identifier: original title, release date, overview, runtime, poster/backdrop paths, genre IDs/names; season number, name, poster and episode count. No artwork bytes.                                                |
| `igdb`                             | Saved normalized metadata linked by supported game aliases (not the whole catalog cache): IGDB ID, observation timestamp, title, date, image IDs, overview, genres, platforms and external catalog source/UID hints. Catalog labels and hints are not platform integrations.   |
| `ownership`                        | Supported legacy Steam relationship: archive UUID, platform and AppID plus original first-import and last-observed timestamps. This does not create a native Steam library row.                                                                                                |
| `steam_statuses`                   | Explicitly assigned status by exact native Steam AppID. Unassigned is neutral and is not exported. Assigned statuses for inactive apps are exported, but restoring them requires the app to be active in the destination.                                                      |

Export takes one database snapshot with deterministic ordering and is independent of REST pagination and providers. The app does not export Steam profile identity, native library membership or IGDB matching state, telemetry (including achievements, rarity, playtime and recent activity), Personal Statistics, accounts, owner provisioning, tokens, PKCE material, secrets, scheduler state, Cron, leases, checkpoints, or unsupported platform data. Recreate native Steam membership and provider observations with existing synchronization; nothing imported is marked as a fresh Steam observation. Saved TMDB/IGDB data is restored as an archive snapshot, not re-verified against providers.

## Restore policy

All three versions support Ignored in `steam_statuses`. It can fill an unassigned active Steam AppID but never overwrites an existing assigned status. Older valid backups remain supported; a frontend or database from before this change cannot validate backups containing Ignored.

1. Open a file. The preview validates the document and shows additions, identical records, differing values kept, Steam status updates and blocking conflicts; preview does not write archive records. Cancel discards the preview.
2. Missing or inactive Steam AppIDs block the **entire** restore. Synchronize those apps in the intended account before retrying. A legacy Steam ownership link has the same prerequisite. An external alias/ownership key claimed by a different entry, or a colliding UUID with no canonical match, blocks the entire restore. Resolve identity conflicts before trying again; no automatic reassignment.
3. Confirm **Keep existing; add missing**. Canonical matching uses kind, collection context, provider and external ID; it never matches by title or merges manual and Steam by IGDB ID. New entries keep their UUID and timestamps; matched entries keep the destination UUID and incoming references are remapped to it. Existing differing statuses, titles, progress, timestamps and metadata stay intact. Missing relationships can be added. Native Steam statuses are set only on active, unassigned AppIDs; existing assigned statuses are kept. Absence from the file is never a deletion or reset.
4. Apply revalidates the file and preview revision after acquiring write-excluding locks on the affected archive tables and Steam library. A concurrent writer causes a retryable busy result instead of interrupting synchronization. Changed data or input requires a new preview. The transaction is atomic, including the deferred canonical FK check. Repeating the restore with a fresh preview does not duplicate records. The app refreshes the archive after a confirmed commit; if that read fails, reload rather than assuming rollback.

The three POST-only RPCs are `export_vault_backup`, `preview_vault_restore` and `apply_vault_restore`. They check the provisioned owner, use a hardened search path and return `Cache-Control: no-store`. The console iteration adds no tables, scheduler changes, providers or broader table privileges. A transport failure during apply can leave the outcome unknown; obtain a fresh preview before retrying.

## Hosted acceptance (9B, separate approval)

Rehearse the forward-only migration and JSON round trip in an isolated initialized environment first. On an authorized rollout, deploy the migration before the frontend, verify the RPC response headers and anonymous/non-owner denial in a controlled environment, and verify export/download and preview/cancel on desktop, physical iPhone Safari and the installed app. Restore synthetic data into an isolated destination, including a sync-seeded Steam library; verify status separation, repeat restore, rollback and stale-preview handling. Do not use the owner's production archive to test writes. The JSON file is not a Supabase disaster-recovery backup: schema, authentication/provisioning, configuration, secrets and operational data need the infrastructure-level recovery process.

## Console platform records (format 2)

When no exported IGDB record has a release field, an archive with personal console assignments exports version 2. Its envelope is identical to version 1 plus a required `console_platforms` array of `{ "entry_id": "<manual game UUID>", "platform": "xbox" | "playstation", "status": "Wishlist" | "Playing" | "Completed" }` records (maximum 20,000; one record per entry/platform). Without either extension, archives still export version 1, which remains accepted and never infers platforms from title, metadata or legacy status.

Preview remaps platform references through the canonical title mapping and reports additions, matches and conflicts kept. Apply adds only missing slots, preserves existing conflicting statuses, treats absence as no change, and includes platform writes in the same revision and lock scope as the existing archive restore. Empty slots are not exported. The title-wide legacy status remains in the original entries bucket.

## IGDB catalog precision (format 3, local integration)

[Migration 0018](../supabase/migrations/202612230018_igdb_release_backup_v3.sql)
selects version 3 when at least one IGDB record in the archive projection has
a `release` key, including JSON null. This does not export the entire Steam
catalog cache. V3 retains the v2 envelope with a required, possibly empty
`console_platforms` array. Every IGDB metadata object must include
`release`. Legacy rows in a mixed export use null and can keep their old
`releasedAt` value, which is not evidence of day precision.

A non-null release contains exactly `precision`, `value`, `sourceId`,
`platformId` and `regionId`. IDs are positive safe integers; platform and
region may be null. Day values must be valid YYYY-MM-DD dates equal to
`releasedAt`. Month (YYYY-MM), quarter (YYYY-Q1 through YYYY-Q4), year
(YYYY) and TBD (null) require null `releasedAt`. The client and SQL validate
these relationships before restore. Existing destination metadata wins.
No import refreshes provider data or changes native Steam telemetry.

The earlier staging-only 0015 is not a production migration. Before any
separately approved rollout, reconcile the actual migration histories and
ensure v3 readers are available before the first v3 export or structured
write. Old clients cannot consume format 3. See the [Phase 3 report](oracle/PHASE_3_BACKEND_BACKUP_V3.md).

## Console archive rollout

Run these steps only after owner approval and green CI. No production access is needed for implementation.

1. Save a private application JSON backup and a verified pre-release database backup (Supabase-managed backup/restore point or an authorized full PostgreSQL backup). Confirm the latter can restore schema and archive data; the JSON file is not a database recovery image.
2. On an isolated database, rehearse a clean initialization and an upgrade from the previous release with synthetic legacy games, including Backlog. Run `npm test -- tests/database/backup.test.ts`; additionally run [the PostgreSQL lock check](../tests/database/backup-locks.sh) in the isolated PostgreSQL test environment. Check v1 restore, v2 export/preview/apply, repeated restore, owner-only access and preservation of existing slots.
3. In the approved release checkout, verify the linked Supabase project and migration history: `supabase link --project-ref <approved-project-ref>`, then `supabase migration list --linked` and `supabase db push --linked --dry-run`. Only [202612130013_console_archive.sql](../supabase/migrations/202612130013_console_archive.sql) should be pending; stop on drift or unexpected migrations.
4. Apply with `supabase db push --linked`, then confirm the migration with `supabase migration list --linked`. Check pre-existing manual title IDs, statuses and counts; both new slots should be NULL on pre-existing rows at rollout. Check Movies, TV and Steam counts and access without changing them. No Edge Functions, scheduler or Auth settings need deployment.
5. Release the verified frontend through the existing [Pages workflow](../.github/workflows/pages.yml) on the approved `main` revision. The migration must be applied before that revision is released. Confirm manual platform assignment, independent statuses, filtering and existing collection access with the owner. Verify that a console assignment produces a valid v2 export. Keep the backup private; rehearse restore against a disposable database, not the live archive.
6. If the frontend must be rolled back, leave the additive migration in place and switch back to the new frontend before managing console records or reading v2 backups. The old frontend preserves platform slots but cannot display them or consume v2 exports. Do not drop the columns as a rollback: that discards platform assignments. If database recovery is needed, preserve a current snapshot, rehearse restoration off-production and account for writes since the recovery point before proceeding.

## Steam Ignored rollout

Perform only after owner approval and green CI, before merging the verified revision to the automatically deployed `main` branch.

1. Download a private JSON export and take a verified Supabase database recovery backup/restore point. Rehearse infrastructure recovery and the v1/v2 Ignored export, preview and restore against an isolated database. Keep backups and verification output private and outside the repository.
2. Record pre-migration Steam AppID/status and removal state, library/telemetry counts, and Xbox/PlayStation title IDs and statuses using read-only queries. For the status baselines use `select app_id,status,removed_at from public.steam_library order by app_id;` and `select id,status,xbox_status,playstation_status from public.collection_entries where kind='game' and collection_context='manual' order by id;`.
3. From the approved release checkout run `supabase link --project-ref <approved-project-ref>`, `supabase migration list --linked` and `supabase db push --linked --dry-run`. Only [202612130014_steam_ignored_status.sql](../supabase/migrations/202612130014_steam_ignored_status.sql) should be pending; stop on drift or unexpected migrations. Apply with `supabase db push --linked` and confirm with `supabase migration list --linked`.
4. Repeat the read-only baselines. All existing manual statuses and console assignments must match; account separately for any normal concurrent Steam sync observations or membership changes. Confirm `steam_library_status_check` includes Ignored and legacy Backlog. The migration does not write archive rows, and the deployed frontend remains compatible before anyone assigns Ignored. No scheduler, Auth or Edge deployment is needed.
5. Release the verified revision through the existing [GitHub Pages workflow](../.github/workflows/pages.yml). Verify loading and export on desktop and iPhone. With the owner's agreement, save Ignored on an intended entry and verify reload, filter, hide and an export containing that AppID/status. Use a disposable destination for restore tests, not production.
6. If reverting the frontend, leave the broader database constraint in place. The old frontend cannot manage Ignored correctly or validate backups containing it; use the updated frontend for those records and backups. Do not narrow the database constraint or reset saved statuses as a rollback.

## ORACLE Phase 4 boundary (local)

The synthetic release history is not persisted or included in formats 1–3.
Imports do not create observations, rebuild history, or trigger notifications.
Neither a legacy date nor the selected v3 catalog release is a complete
baseline. A future durable monitor needs a separate recovery decision before
activation; archive restore alone cannot reconstruct its event identities.

## ORACLE Phase 5 recovery boundary (local only)

Archive formats 1–3 still exclude operational state. Import does not seed,
rewind or erase monitoring. Treat the entire private vault_oracle schema
as one recovery unit, not two independent table exports. Recover a trusted
consistent snapshot into an isolated empty database with matching roles,
validate ownership, ACLs, RLS, constraints and both tables against the
snapshot, then verify replay and a subsequent observation before any
separately approved use. Never reconstruct history from a catalog date or
combine baselines and events from different restore points. The
[local recovery rehearsal](oracle/PHASE_5_DURABLE_MONITORING.md) is not
a hosted recovery procedure or a substitute for infrastructure backups.

## ORACLE Phase 6 role prerequisite (local only)

Migration 0020 introduces the cluster-level NOLOGIN role vault_oracle_writer.
A schema-only or schema-scoped dump is not a role backup. For an isolated
rehearsal, the matching restricted role must exist before restoring policies
and grants. Verify its attributes, membership, RLS scope and denial tests;
never recreate it as a login, owner or service role. The native test restores
to another database in the same disposable cluster. A new cluster and hosted
recovery remain unverified. Archive v1–v3 is unchanged. An older restore
point invalidates in-flight commit checks: suspend processing and reconcile
before reuse, never infer a failed commit from an older restored head.

## ORACLE Phase 7: private recovery boundary

User backups v1–v3 exclude monitoring receipts as well as heads and events.
Restore all three together from one private schema snapshot, never by
importing a collection. Stop writers and pre-provision the verified NOLOGIN
role from 0020 in a new cluster before restoring policies and ACLs. Do not
replay 0020 against an existing role. Verify permissions, schema and ordered
data before resuming. Missing evidence after a rewind is not proof of abort.
See the [local rehearsal](oracle/PHASE_7_CONNECTION_RECOVERY.md).

## ORACLE Phase 8: primary switch

Fence the previous writer, discard old connections and check the new
primary, role and TLS before reconciling frozen observations. An absent
post-snapshot receipt cannot prove that the old primary aborted. Do not
automatically replay unknown outcomes. See the [runbook](oracle/PHASE_8_RUNTIME_OPERATIONAL_READINESS.md#üzemeltetési-runbook).

## ORACLE Phase 10: include the batch ledger in private recovery

From migration 0022, the private snapshot must contain **four** tables:
baselines, events, receipts and batches. User backups v1–v3 still exclude
all four. Fence old workers, verify the restored schema, policies, cursor,
manifest and receipt evidence before resuming. An expired lease says nothing
about commits on the former primary after the snapshot. Do not clear review
or restart a restored batch on that basis. See the [recovery procedure](oracle/PHASE_10_RESILIENT_PROCESSING_RECOVERY.md).

### ORACLE Phase 11

Include runs, run_slots and run_history with all four preceding ORACLE
tables in **one consistent private schema backup**, including sequence,
constraints, triggers, view, policies and grants. They are never archive
backup payloads. After restoration fence the former writer and reconcile
post-snapshot work independently. Discovery and elapsed leases are not
evidence of rollback. Do not execute, re-link or approve uncertain work.
See [run recovery](oracle/PHASE_11_MULTI_BATCH_ORCHESTRATION.md).

### ORACLE Phase 12

The private snapshot now includes all twelve tables, including capacity,
operator_log, archive_catalog, archive_parts and restored_parts. Provision
the separate NOLOGIN operator role for schema restoration. Restore the
sequence positions and verify grants, policies, triggers, counts, budgets
and independent archive fingerprints. A package-only restore goes to
quarantine, not the live run ledger. No retention operation deletes the
source. User backup formats v1–v3 remain separate. See the
[operations runbook](oracle/ORACLE_OPERATIONS_RUNBOOK.md).

### ORACLE Phase 13

Keep a trusted, quiescent source checkpoint independent of the restore
target. A logical dump does not restore cluster logins, role memberships or
the former server incarnation. Recreate only the reviewed role boundaries,
fence the old writer and compare all twelve private tables, including the
operator log, budgets and capacity. Validate archive roots independently.
Even a structurally valid but older copy is not safe for automatic resume.
See the [environment gate](oracle/ORACLE_OPERATIONS_RUNBOOK.md#7-phase-13--környezeti-kapu-és-leállás).

Release preferences and delivery evidence are private operational data, not
part of the portable collection export. Preserve release_watch, release_clock,
release_log and Push tables consistently with ORACLE observations and VAULT
identities in a protected database backup. Disable dispatch during recovery;
never replay restored pending sends. See the [runbook](oracle/ORACLE_OPERATIONS_RUNBOOK.md).
