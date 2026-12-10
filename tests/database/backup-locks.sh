#!/usr/bin/env bash
# Run as postgres inside the isolated local PostgreSQL test image.
set -euo pipefail

scratch=$(mktemp -d)
export PGHOST="$scratch" PGPORT=5432 PGUSER=postgres PGDATABASE=postgres
unset PGHOSTADDR PGSERVICE
initdb -D "$scratch/data" --auth=trust --no-locale >/dev/null
pg_ctl -D "$scratch/data" -o "-c listen_addresses='' -k $scratch" -w start >/dev/null
trap 'pg_ctl -D "$scratch/data" -m immediate -w stop >/dev/null' EXIT
sql=(psql -X -v ON_ERROR_STOP=1)

"${sql[@]}" -q <<'SQL'
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create table auth.identities(user_id uuid references auth.users, provider text, provider_id text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
SQL
for migration in supabase/migrations/*.sql; do
  "${sql[@]}" -q -f "$migration"
done

"${sql[@]}" -q <<'SQL'
insert into vault_private.owner_identity(github_id) values ('101');
begin;
insert into auth.users values ('10000000-0000-4000-8000-000000000001');
insert into auth.identities values ('10000000-0000-4000-8000-000000000001','github','101');
commit;
insert into public.steam_profile(steam_id,observed_at) values ('10000000000000001',now());
insert into public.steam_library(app_id,steam_id,total_minutes) values (42,'10000000000000001',5);
create table public.backup_lock_fixture(payload jsonb, revision text);
grant select on public.backup_lock_fixture to authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
insert into public.backup_lock_fixture(payload)
select jsonb_set(public.export_vault_backup(),'{steam_statuses}','[{"app_id":42,"status":"Playing"}]');
update public.backup_lock_fixture set revision=public.preview_vault_restore(payload)->>'revision';
SQL

# A separate connection holds the same RowExclusiveLock as a sync batch.
(
  "${sql[@]}" -q <<SQL
begin;
set local role service_role;
update public.steam_library set total_minutes=6 where app_id=42;
\! touch '$scratch/locked'
\! for attempt in \$(seq 1 200); do test ! -f '$scratch/finish' || break; sleep 0.05; done
commit;
SQL
) &
writer=$!
for attempt in $(seq 1 200); do
  if [[ -f "$scratch/locked" ]]; then break; fi
  sleep 0.05
done
test -f "$scratch/locked"
"${sql[@]}" -q <<'SQL'
set role authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
do $$
begin
  perform public.apply_vault_restore(payload,revision) from public.backup_lock_fixture;
  raise exception 'Unexpected success while a sync write held the lock';
exception when lock_not_available then
  null;
end $$;
SQL
touch "$scratch/finish"
wait "$writer"
"${sql[@]}" -q <<'SQL'
set role authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
do $$
begin
  perform public.apply_vault_restore(payload,revision) from public.backup_lock_fixture;
  if not exists (select 1 from public.steam_library where app_id=42 and total_minutes=6 and status='Playing') then
    raise exception 'Restore did not preserve the provider observation and apply the owner status';
  end if;
end $$;
SQL
printf '%s\n' 'Backup/Steam two-connection isolation passed.'

# Hold an independent transaction until the contender is demonstrably blocked
# by it. A timeout is a test failure, not a way to pass without contention.
wait_for_tick_lock() {
  for attempt in $(seq 1 200); do
    if [[ $("${sql[@]}" -Atqc "select exists (
      select from pg_stat_activity where application_name = 'tick-contender'
        and cardinality(pg_blocking_pids(pid)) > 0)") = t ]]; then
      return
    fi
    sleep 0.05
  done
  return 1
}

tick=$("${sql[@]}" -Atqc "select floor(extract(epoch from clock_timestamp()))::bigint")
account=10000000000000001
"${sql[@]}" -qc 'update vault_private.steam_schedule set enabled = true'
(
  "${sql[@]}" -Atq -v tick="$tick" -v account="$account" <<SQL
begin;
set local role service_role;
select public.steam_scheduler_claim_tick(:'account', :tick) as claim \gset
select :'claim'::jsonb->>'state';
-- Finish before commit: the duplicate must not merely run into a live lease.
select public.steam_sync_gate_finish((:'claim'::jsonb->>'lease')::uuid, 'succeeded');
\! touch '$scratch/claimed'
\! for attempt in \$(seq 1 240); do test ! -f '$scratch/commit-tick' || break; sleep 0.05; done
commit;
SQL
) > "$scratch/first-tick" &
first_tick=$!
for attempt in $(seq 1 200); do
  [[ ! -f "$scratch/claimed" ]] || break
  sleep 0.05
done
test -f "$scratch/claimed"
PGAPPNAME=tick-contender "${sql[@]}" -Atqc "
  set role service_role;
  select public.steam_scheduler_claim_tick('$account', $tick)->>'state'" > "$scratch/duplicate-tick" &
duplicate_tick=$!
wait_for_tick_lock
touch "$scratch/commit-tick"
wait "$first_tick"
wait "$duplicate_tick"
[[ $(cat "$scratch/first-tick") = $'claimed\nt' ]]
[[ $(cat "$scratch/duplicate-tick") = replay ]]

"${sql[@]}" -q -v tick="$tick" <<'SQL'
set vault_test.tick = :'tick';
set role service_role;
do $$
begin
  begin
    if public.steam_scheduler_claim_tick('10000000000000001',
      current_setting('vault_test.tick')::bigint + 1)->>'state' is distinct from 'claimed'
    then raise exception 'Expected a lease before rolling back'; end if;
    raise sqlstate 'VT001';
  exception when sqlstate 'VT001' then
    null; -- Rolls back both the new lease and watermark.
  end;
end $$;
reset role;
do $$
begin
  if not exists (
    select from vault_private.steam_schedule where lease is null
      and last_finalized_result = 'succeeded' and cardinality(batch_started_at) = 1
      and last_signed_tick = current_setting('vault_test.tick')::bigint
  ) then raise exception 'Duplicate or rolled-back claim advanced the gate'; end if;
end $$;

-- Stand-in observations make automatic work idle, but do not prevent manual claims.
insert into public.steam_sync_runs(steam_id,state,finished_at,checkpoint)
values ('10000000000000001','succeeded',now(),'{"cursor":10}');
update public.steam_profile set achievement_sweep_completed_at = now();
set role service_role;
do $$
declare
  account constant text := '10000000000000001';
  tick bigint := current_setting('vault_test.tick')::bigint;
  result jsonb;
  lease uuid;
begin
  if public.steam_scheduler_claim_tick(account, tick - 1)->>'state' is distinct from 'replay'
    or public.steam_scheduler_claim_tick(account, tick - 121)->>'state' is distinct from 'replay'
  then raise exception 'Older or expired tick was accepted'; end if;

  if public.steam_scheduler_claim_tick(account, tick + 1)->>'state' is distinct from 'idle'
  then raise exception 'Expected the rolled-back tick to be accepted as idle'; end if;
  if public.steam_scheduler_claim_tick(account, tick + 1)->>'state' is distinct from 'replay'
  then raise exception 'Idle tick was not consumed'; end if;

  result := public.steam_sync_gate_claim('library', account);
  lease := (result->>'lease')::uuid;
  if result->>'state' is distinct from 'claimed'
  then raise exception 'Manual synchronization could not claim a lease'; end if;
  if public.steam_sync_gate_cooldown(lease, 60) is not true
  then raise exception 'Manual synchronization could not save a cooldown'; end if;
  if public.steam_sync_gate_finish(lease, 'rate_limited', 60) is not true
  then raise exception 'Manual synchronization could not finalize its lease'; end if;
  if public.steam_sync_gate_claim('library', account)->>'state' is distinct from 'cooldown'
  then raise exception 'Manual synchronization ignored its saved cooldown'; end if;
end $$;
reset role;
update vault_private.steam_schedule set enabled = false;
set role service_role;
do $$
declare
  tick bigint := current_setting('vault_test.tick')::bigint + 2;
begin
  if public.steam_scheduler_claim_tick('10000000000000001', tick)->>'state' is distinct from 'disabled'
  then raise exception 'Expected disabled'; end if;
  if public.steam_scheduler_claim_tick('10000000000000001', tick)->>'state' is distinct from 'replay'
  then raise exception 'Disabled tick was not consumed'; end if;
end $$;
reset role;
do $$
begin
  if not exists (select from public.steam_library where app_id = 42
      and total_minutes = 6 and status = 'Playing')
    or not exists (select from public.steam_sync_runs where state = 'succeeded' and checkpoint = '{"cursor":10}')
  then raise exception 'Scheduler claims changed status, observations or checkpoints'; end if;
end $$;
SQL

# A lock-only transaction must not allow a tick that expires while waiting.
# Use a fresh replay state so monotonic ordering cannot mask the freshness check.
expiring_tick=$("${sql[@]}" -Atqc "select floor(extract(epoch from clock_timestamp()))::bigint - 117")
(
  "${sql[@]}" -q <<SQL
begin;
update vault_private.steam_schedule set last_signed_tick = null;
commit;
begin;
select 1 from vault_private.steam_schedule for update;
\! touch '$scratch/tick-locked'
\! for attempt in \$(seq 1 200); do test ! -f '$scratch/unlock-tick' || break; sleep 0.05; done
commit;
SQL
) > /dev/null &
locker=$!
for attempt in $(seq 1 200); do
  [[ ! -f "$scratch/tick-locked" ]] || break
  sleep 0.05
done
test -f "$scratch/tick-locked"
PGAPPNAME=tick-contender "${sql[@]}" -Atqc "
  set role service_role;
  select public.steam_scheduler_claim_tick('$account', $expiring_tick)->>'state'" > "$scratch/expired-tick" &
expired_tick=$!
wait_for_tick_lock
"${sql[@]}" -q -c "select pg_sleep(greatest(0, $expiring_tick + 120.1 - extract(epoch from clock_timestamp())))" > /dev/null
touch "$scratch/unlock-tick"
wait "$locker"
wait "$expired_tick"
[[ $(cat "$scratch/expired-tick") = replay ]]
[[ $("${sql[@]}" -Atqc 'select last_signed_tick is null from vault_private.steam_schedule') = t ]]
printf '%s\n' 'Steam scheduler replay, lock-wait expiry and manual gate compatibility passed.'
