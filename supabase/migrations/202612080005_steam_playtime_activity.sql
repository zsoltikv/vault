begin;

-- A missing row is unobserved; an empty array is an authoritative observation.
create table public.steam_recent_activity (
  steam_id text primary key references public.steam_profile (steam_id),
  observed_at timestamptz not null,
  games jsonb not null check (jsonb_typeof(games) = 'array' and octet_length(games::text) <= 524288)
);
alter table public.steam_recent_activity enable row level security;
revoke all on public.steam_recent_activity from public, anon, authenticated, service_role;
grant select on public.steam_recent_activity to authenticated, service_role;
grant insert (steam_id, observed_at, games), update (observed_at, games)
  on public.steam_recent_activity to service_role;
create policy owner_read on public.steam_recent_activity
  for select to authenticated using ((select public.is_vault_owner()));

-- Preserve the existing signature, security invoker mode, and execution grants.
create or replace function public.steam_library_sync(
  p_action text, p_steam_id text, p_run uuid default null, p_lease uuid default null,
  p_cursor bigint default null, p_snapshot text default null, p_total integer default null,
  p_batch jsonb default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  run public.steam_sync_runs%rowtype;
  next_checkpoint jsonb;
  observed timestamptz;
  item record;
  processed integer;
  cursor_id bigint;
  finished boolean;
  activity jsonb;
  expects_activity boolean;
  activity_count integer;
  observed_since timestamptz;
  activity_games jsonb;
begin
  if p_steam_id is null or p_steam_id !~ '^[1-9][0-9]{16}$' then
    raise exception 'Invalid sync account' using errcode = '22023';
  end if;

  if p_action = 'claim' then
    insert into public.steam_profile (steam_id, observed_at)
      values (p_steam_id, clock_timestamp()) on conflict (steam_id) do nothing;
    -- Serialize claims per profile without blocking the library foreign-key check.
    perform 1 from public.steam_profile where steam_id = p_steam_id for no key update;
    select * into run from public.steam_sync_runs
      where steam_id = p_steam_id and state = 'running' for update;
    observed := clock_timestamp();
    if not found then
      insert into public.steam_sync_runs (steam_id, checkpoint, started_at, updated_at)
        values (p_steam_id, '{"cursor":0,"processed":0}', observed, observed)
        returning * into run;
    end if;
    if (run.checkpoint->>'leaseUntil')::timestamptz > observed then
      return '{"state":"busy"}';
    end if;
    p_lease := gen_random_uuid();
    next_checkpoint := '{"cursor":0,"processed":0}'::jsonb || coalesce(run.checkpoint, '{}'::jsonb) || jsonb_build_object(
      'lease', p_lease, 'leaseUntil', observed + interval '90 seconds'
    );
    update public.steam_sync_runs set checkpoint = next_checkpoint, updated_at = observed
      where id = run.id;
    return next_checkpoint || jsonb_build_object('runId', run.id);
  end if;

  select * into run from public.steam_sync_runs
    where id = p_run and steam_id = p_steam_id and state = 'running' for update;
  observed := clock_timestamp();
  if not found or p_lease is null or (run.checkpoint->>'lease')::uuid is distinct from p_lease
    or ((run.checkpoint->>'leaseUntil')::timestamptz > observed) is not true
    or (run.checkpoint->>'cursor')::bigint is distinct from p_cursor then
    return '{"state":"stale"}';
  end if;
  next_checkpoint := run.checkpoint - 'lease' - 'leaseUntil';

  if p_action = 'release' then
    update public.steam_sync_runs set checkpoint = next_checkpoint,
      updated_at = observed, result_code = 'retryable_failure' where id = run.id;
    return '{"state":"released"}';
  end if;

  if p_action is distinct from 'commit' or p_snapshot is null or p_snapshot !~ '^[a-f0-9]{64}$'
    or p_total is null or p_total not between 1 and 20000
    or p_batch is null or octet_length(p_batch::text) > 2200000 then
    raise exception 'Invalid sync batch' using errcode = '22023';
  end if;
  if next_checkpoint ? 'snapshot' and
      (next_checkpoint->>'snapshot' <> p_snapshot or (next_checkpoint->>'total')::integer <> p_total) then
    update public.steam_sync_runs set checkpoint = next_checkpoint,
      state = 'partial', updated_at = observed, finished_at = observed, result_code = 'snapshot_changed'
      where id = run.id;
    return '{"state":"snapshot_changed"}';
  end if;

  -- Accept the old library-only array during rollout of the updated Edge Function.
  expects_activity := jsonb_typeof(p_batch) = 'object';
  if expects_activity then
    activity := p_batch->'recent';
    p_batch := p_batch->'entries';
  end if;
  if jsonb_typeof(p_batch) is distinct from 'array' then
    raise exception 'Invalid sync batch' using errcode = '22023';
  end if;
  observed_since := (run.checkpoint->>'leaseUntil')::timestamptz - interval '90 seconds';

  processed := (next_checkpoint->>'processed')::integer + jsonb_array_length(p_batch);
  if jsonb_array_length(p_batch) not between 1 and 10 or processed > p_total then
    raise exception 'Invalid sync progress' using errcode = '22023';
  end if;
  cursor_id := p_cursor;
  for item in select * from jsonb_to_recordset(p_batch) as batch(
    app_id bigint, title text, icon_url text, igdb_id bigint, mapping text, metadata jsonb,
    total_minutes integer, recent_minutes integer, windows_minutes integer,
    linux_minutes integer, macos_minutes integer, deck_minutes integer, last_played_seconds bigint
  ) order by app_id loop
    if item.app_id is null or item.app_id <= cursor_id or item.app_id > 4294967295
      or item.mapping is null or item.mapping not in ('matched','missing','ambiguous')
      or ((item.mapping = 'matched') <> (item.igdb_id is not null))
      or ((item.mapping = 'matched') <> (item.metadata is not null))
      or (item.igdb_id is not null and (item.metadata->'id' = to_jsonb(item.igdb_id)) is not true)
      or length(item.title) > 4096 or item.last_played_seconds not between 0 and 253402300799 then
      raise exception 'Invalid sync entry' using errcode = '22023';
    end if;
    cursor_id := item.app_id;
    if item.igdb_id is not null and not exists (
      select 1 from public.igdb_metadata where igdb_id = item.igdb_id
    ) then
      perform public.save_igdb_metadata(item.igdb_id, item.metadata,
        observed_since);
    end if;
    insert into public.steam_library as existing
      (app_id, steam_id, title, icon_url, igdb_id, igdb_mapping, first_seen_at, last_seen_at,
        total_minutes, recent_minutes, windows_minutes, linux_minutes, macos_minutes, deck_minutes, last_played_at)
      values (item.app_id, p_steam_id, item.title, item.icon_url, item.igdb_id,
        item.mapping, observed, observed, item.total_minutes, item.recent_minutes,
        item.windows_minutes, item.linux_minutes, item.macos_minutes, item.deck_minutes,
        to_timestamp(nullif(item.last_played_seconds, 0)))
    on conflict (app_id) do update set
      title = coalesce(excluded.title, existing.title),
      icon_url = coalesce(excluded.icon_url, existing.icon_url),
      igdb_id = coalesce(excluded.igdb_id, existing.igdb_id),
      igdb_mapping = case when excluded.igdb_id is null and existing.igdb_id is not null
        then existing.igdb_mapping else excluded.igdb_mapping end,
      total_minutes = coalesce(excluded.total_minutes, existing.total_minutes),
      recent_minutes = coalesce(excluded.recent_minutes, existing.recent_minutes),
      windows_minutes = coalesce(excluded.windows_minutes, existing.windows_minutes),
      linux_minutes = coalesce(excluded.linux_minutes, existing.linux_minutes),
      macos_minutes = coalesce(excluded.macos_minutes, existing.macos_minutes),
      deck_minutes = coalesce(excluded.deck_minutes, existing.deck_minutes),
      last_played_at = coalesce(excluded.last_played_at, existing.last_played_at),
      last_seen_at = excluded.last_seen_at,
      removed_at = null
    where existing.steam_id = p_steam_id and existing.last_seen_at <= observed_since;
    if not found then
      raise exception 'Stale library observation' using errcode = '40001';
    end if;
  end loop;

  finished := processed = p_total;
  if finished and expects_activity and activity is null then
    raise exception 'Missing recent activity' using errcode = '22023';
  end if;
  if activity is not null then
    if not finished or jsonb_typeof(activity) is distinct from 'array'
      or octet_length(activity::text) > 524288 or jsonb_array_length(activity) > 20000 then
      raise exception 'Invalid recent activity' using errcode = '22023';
    end if;
    select count(distinct app_id), coalesce(jsonb_agg(jsonb_build_object(
        'appId', app_id, 'title', title, 'recentMinutes', recent_minutes,
        'lastPlayedUnixSeconds', nullif(last_played_seconds, 0)
      ) order by position), '[]'::jsonb)
      into activity_count, activity_games
      from rows from (jsonb_to_recordset(activity) as (
        app_id bigint, title text, recent_minutes integer, last_played_seconds bigint
      )) with ordinality as entries(app_id, title, recent_minutes, last_played_seconds, position)
      where app_id between 1 and 4294967295 and (title is null or length(title) <= 4096)
        and (recent_minutes is null or recent_minutes >= 0)
        and (last_played_seconds is null or last_played_seconds between 0 and 253402300799);
    if activity_count <> jsonb_array_length(activity) then
      raise exception 'Invalid recent activity entries' using errcode = '22023';
    end if;
    insert into public.steam_recent_activity as existing (steam_id, observed_at, games)
      values (p_steam_id, observed_since, activity_games)
    on conflict (steam_id) do update set observed_at = excluded.observed_at, games = excluded.games
      where existing.observed_at < excluded.observed_at;
    if not found then
      raise exception 'Stale recent activity' using errcode = '40001';
    end if;
  end if;
  update public.steam_sync_runs set
    checkpoint = jsonb_build_object('cursor', cursor_id, 'processed', processed,
      'total', p_total, 'snapshot', p_snapshot),
    state = case when finished then 'succeeded' else 'running' end,
    result_code = case when finished then 'complete' else null end,
    updated_at = observed, finished_at = case when finished then observed end
    where id = run.id;
  return jsonb_build_object('state', case when finished then 'succeeded' else 'running' end,
    'runId', run.id, 'processed', processed, 'total', p_total);
end;
$$;
commit;
