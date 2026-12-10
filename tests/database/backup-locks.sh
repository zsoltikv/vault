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
  case "$migration" in *_steam_scheduler.sql) continue ;; esac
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
