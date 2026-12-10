# Steam scheduler hosted rollout

Phase 10's replay fence was deployed on 2026-12-10 using migration `202612100012` before Steam Scheduler v4. Natural signed ticks and cooldown recovery passed. See the [production verification record](PROGRESS.md#phase-10b--production-rollout-and-acceptance). Existing manual synchronization and Cron configuration were preserved.

Phase 6.9.2 ships with the database switch off and no Cron job. The commands below are for a separately authorized rollout. Supabase Cron uses `pg_net` to invoke the dedicated `steam-scheduler` Edge Function.

## Current production status

The owner-authorized rollout was activated on 2026-12-09. Both Edge Functions are deployed, the named Cron job is active, and the automatic library traversal and achievement checkpoint continuation are verified. Persistent cooldown and automatic recovery have also been observed.

Final hosted acceptance remains pending. See the [production verification record](PROGRESS.md#phase-693--production-rollout-and-initial-hosted-acceptance).

The checklist below is retained for reproducible deployment and recovery. Do not repeat activation or rotate credentials solely to complete documentation.

## Rollout checklist

1. **Backup and baseline.** Record the currently deployed frontend and Steam Edge versions and migration history. Take a verified backup and test restoration in isolation. Disable any copied Cron jobs and isolate outbound traffic before starting a restored database. Record counts for Steam library, saved statuses, IGDB mappings, recent activity, achievement records and verified Perfect Games, plus My Collection. The Phase 6 acceptance baseline was 88 Steam AppIDs and seven verified Perfect Games. Use current hosted counts for the comparison.
2. **Retire the old Personal Statistics clients.** Deploy the Phase 6.9.1 frontend and Steam Edge Function against the existing schema first. Confirm the new frontend loads library and achievements and both manual operations still work. Old cached frontends can still select the retired columns and fail after the drop. Refresh all owner tabs and installed PWAs before proceeding. The legacy statistics operation should be rejected by the replacement Edge Function.
3. **Apply migrations in order.** After verifying client compatibility, apply `202612090009` if pending, then `202612090010`. Verify counts, protections and existing library and achievement history. Check that the scheduler switch is false and no scheduler job exists. Migration 009 irreversibly drops the statistics data from the active database. Migration 010 accepts explicit zero-game snapshots and installs private state and the service-only gate.
4. **Deploy Edge Functions.** Deploy Phase 6.9.2 `steam` first so manual requests use the shared gate. Let earlier requests drain before scheduling. Deploy `steam-scheduler` with its configured `verify_jwt=false`. Both versions use the same server-side Steam and IGDB configuration. Confirm authenticated owner manual sync and anonymous/non-owner rejection with scheduling still disabled.
5. **Configure signing.** Enable Cron and `pg_net` through the Supabase dashboard and confirm `extensions.hmac(text,text,text)` is available through `pgcrypto` in the `extensions` schema. Generate a random 32-byte value encoded as 64 lowercase hex characters, for example with `openssl rand -hex 32` in a private environment. Store the same text in the Edge secret `STEAM_SCHEDULER_SECRET` and the Vault entry `vault_steam_scheduler_secret`. Store the hosted project base URL, without a trailing slash, as `vault_steam_scheduler_url`. Use the Vault and Edge secret UIs or a secret manager, and keep values out of SQL history, shell arguments, committed files and logs. Verify unauthenticated and tampered requests return 401 and an authorized empty POST returns `disabled`. A signature is valid for two minutes and should also be treated as sensitive during that window.
6. **Enable and observe.** Run [enable_steam_scheduler.sql](../supabase/operations/enable_steam_scheduler.sql) as `postgres`. Re-running it updates the same named job and retains checkpoints and history. Close the browser. Confirm Cron enqueues requests and the scheduler resumes any unfinished library refresh before starting new achievement work. Observe that both traversals complete, a following tick is idle when neither is due, and manual sync continues to work after cooldowns. Verify that the next refresh is due from the traversal start. Retries, contention and large libraries can delay the daily target. Each tick still runs at most one batch, with no replay of missed intervals. Check counts against the backup baseline, preserved status and Perfect Game behavior, source availability, authentication, rate limiting and actual usage. Hosted extension and real provider acceptance are separate from fixture validation.

## Inspect and recover

Run the following as a database operator. These queries show outcomes and timestamps without retrieving signing headers, private credentials, provider payloads or account identifiers.

```sql
select enabled, operation, lease_until, retry_at, failures, last_result,
  last_finished_at, achievement_started_at, empty_achievement_completed_at,
  last_request_id, last_enqueued_at
from vault_private.steam_schedule;

select state, started_at, finished_at
from public.steam_sync_runs order by started_at desc limit 5;

select jobid, schedule, active from cron.job where jobname = 'vault-steam-scheduler';

select d.status, d.start_time, d.end_time
from cron.job_run_details d join cron.job j using (jobid)
where j.jobname = 'vault-steam-scheduler'
order by d.start_time desc limit 10;

select response.status_code, response.timed_out, response.created
from net._http_response response
join vault_private.steam_schedule schedule on schedule.last_request_id = response.id;
```

A successful Cron execution means the HTTP request was queued. An HTTP 200 can mean idle, disabled, busy, running or succeeded. Inspect schedule state and the normal library and achievement history to confirm persistence. HTTP 401 indicates a signing, timestamp or secret mismatch. HTTP 409 means the batch lease or finalization became stale. HTTP 429 means a cooldown is active. HTTP 502 or 503 calls for checking retry state, deployment and provider configuration. The pg_net response is short-lived and the latest request may still be pending.

After fixing a logged configuration error, the operator may reset the configuration cooldown with the statement below. Rate-limit cooldowns should expire normally. Leave expired leases and all inner checkpoints intact. The first claimant that encounters an abandoned lease records a five-minute recovery delay and preserves any longer recorded cooldown. A provider response can still be lost before the deadline is durably recorded. Confirm automatic recovery after the delay and check that stale workers did not write or clear newer state.

```sql
update vault_private.steam_schedule set retry_at = null, failures = 0
where singleton and last_result = 'configuration' and lease is null;
```

## Rollback

1. Run [disable_steam_scheduler.sql](../supabase/operations/disable_steam_scheduler.sql). The switch blocks new automatic claims, including requests already queued, and the script removes the named job if present. Let any active lease drain or expire before redeploying or rotating secrets.
2. Keep the 6.9.1-compatible frontend and use the accepted 6.9.1 Steam Edge version if the 6.9.2 backend needs reverting. This restores manual-only operation. Leave migration 010 and its state in place for review and recovery. Remove the scheduler deployment or its signing secret once drained if a longer rollback is needed.
3. Preserve post-backup writes. If pre-6.9.1 compatibility is genuinely required, restore and validate the backup separately and plan an explicit forward recovery of the dropped statistics schema and data. A pre-6.9.1 frontend or Edge version expects objects removed by 009. Verify the manual flows, saved data and access protections after rollback before considering a new activation.

Supabase references: [Scheduling Edge Functions](https://supabase.com/docs/guides/functions/schedule-functions), [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net), [Cron quickstart](https://supabase.com/docs/guides/cron/quickstart).

## Phase 10B scheduler update

Migration `202612100012` and Steam Scheduler v4 are deployed. The 21:00 natural tick initialized the replay marker; the 21:10 tick recovered from cooldown, advanced the achievement checkpoint from six to seven and reset failures to zero.

Phase 6.9 remains open for its remaining operational acceptance, including usage review and post-automation manual synchronization. No additional production scheduler configuration change was made during Phase 10.
