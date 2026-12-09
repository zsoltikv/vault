begin;

-- A completed sweep is a successfully persisted traversal, not a guarantee
-- that every provider source returned complete data. Existing history is unknown.
alter table public.steam_profile
  add column achievement_sweep_completed_at timestamptz,
  add column stats_sweep_completed_at timestamptz;
grant update (achievement_sweep_completed_at, stats_sweep_completed_at)
  on public.steam_profile to service_role;

-- Preserve existing RPC signatures, security invoker mode and execution grants.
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
  profile_data jsonb;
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

  -- Keep profile -> run -> library lock order consistent with claims and
  -- the achievement/statistics RPCs now that the final batch writes profile data.
  perform 1 from public.steam_profile where steam_id = p_steam_id for no key update;
  if not found then return '{"state":"stale"}'; end if;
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
    profile_data := p_batch->'profile';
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
  -- Optional metadata is accepted only with the final, leased library batch.
  -- Absent fields never erase the last known profile observation.
  if profile_data is not null then
    if not finished or jsonb_typeof(profile_data) is distinct from 'object'
      or (profile_data ? 'display_name' and jsonb_typeof(profile_data->'display_name') not in ('string','null'))
      or (profile_data ? 'avatar_url' and jsonb_typeof(profile_data->'avatar_url') not in ('string','null'))
      or length(profile_data->>'display_name') > 4096
      or length(profile_data->>'avatar_url') > 512
      or (profile_data->>'avatar_url' is not null and
        (profile_data->>'avatar_url') !~* '^https://(avatars\.steamstatic\.com|avatars\.akamai\.steamstatic\.com|avatars\.cloudflare\.steamstatic\.com|avatars\.fastly\.steamstatic\.com|cdn\.akamai\.steamstatic\.com|cdn\.cloudflare\.steamstatic\.com|shared\.akamai\.steamstatic\.com|shared\.fastly\.steamstatic\.com|steamcdn-a\.akamaihd\.net|steamcommunity-a\.akamaihd\.net)/([a-zA-Z0-9_-]+/)*[a-fA-F0-9]{32,64}(_full|_medium)?\.(jpg|jpeg|png)$') then
      raise exception 'Invalid Steam profile observation' using errcode = '22023';
    end if;
    if nullif(btrim(profile_data->>'display_name'), '') is not null or profile_data->>'avatar_url' is not null then
      update public.steam_profile set
        display_name = coalesce(nullif(btrim(profile_data->>'display_name'), ''), display_name),
        avatar_url = coalesce(profile_data->>'avatar_url', avatar_url),
        observed_at = observed_since
      where steam_id = p_steam_id and observed_at <= observed_since;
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

create or replace function public.steam_achievement_sync(
  p_action text, p_steam_id text, p_run uuid default null, p_lease uuid default null,
  p_app_id bigint default null, p_batch jsonb default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  checkpoint jsonb;
  observed timestamptz;
  lease_at timestamptz;
  app bigint;
  upper_app bigint;
  processed integer;
  finished boolean;
  source text;
  definitions jsonb := p_batch->'schema';
  progress jsonb := p_batch->'progress';
  rarity jsonb := p_batch->'rarity';
  definition_status text;
  progress_status text;
  rarity_status text;
  availability jsonb;
  definition_count integer;
  matched integer;
begin
  if p_steam_id is null or p_steam_id !~ '^[1-9][0-9]{16}$'
    or p_action is null or p_action not in ('claim', 'release', 'commit') then
    raise exception 'Invalid achievement sync request' using errcode = '22023';
  end if;

  select achievement_checkpoint into checkpoint from public.steam_profile
    where steam_id = p_steam_id for no key update;
  if not found then
    if p_action = 'claim' then return '{"state":"succeeded","processed":0}'; end if;
    return '{"state":"stale"}';
  end if;
  observed := clock_timestamp();
  lease_at := (checkpoint->>'leaseAt')::timestamptz;
  if p_action = 'claim' then
    if lease_at + interval '90 seconds' > observed then
      return '{"state":"busy"}';
    end if;
    if checkpoint is null then
      select max(l.app_id) into upper_app from public.steam_library l
        where l.steam_id = p_steam_id and l.removed_at is null;
      checkpoint := jsonb_build_object('runId', gen_random_uuid(), 'cursor', 0,
        'upperApp', upper_app, 'processed', 0);
    end if;
    select l.app_id into app from public.steam_library l where l.steam_id = p_steam_id
      and l.removed_at is null and l.app_id > (checkpoint->>'cursor')::bigint
      and l.app_id <= (checkpoint->>'upperApp')::bigint order by l.app_id limit 1;
    if app is null then
      update public.steam_profile set achievement_checkpoint = null,
        achievement_sweep_completed_at = case when coalesce((checkpoint->>'processed')::integer, 0) > 0
          then observed else achievement_sweep_completed_at end where steam_id = p_steam_id;
      return '{"state":"succeeded","processed":0}';
    end if;
    checkpoint := checkpoint || jsonb_build_object('appId', app,
      'lease', gen_random_uuid(), 'leaseAt', observed);
    update public.steam_profile set achievement_checkpoint = checkpoint where steam_id = p_steam_id;
    return checkpoint;
  end if;

  if p_run is null or p_lease is null or p_app_id is null
    or p_run is distinct from (checkpoint->>'runId')::uuid
    or p_lease is distinct from (checkpoint->>'lease')::uuid
    or p_app_id is distinct from (checkpoint->>'appId')::bigint
    or (lease_at + interval '90 seconds' > observed) is not true then
    return '{"state":"stale"}';
  end if;
  checkpoint := checkpoint - 'lease' - 'leaseAt' - 'appId';
  if p_action = 'release' then
    update public.steam_profile set achievement_checkpoint = checkpoint where steam_id = p_steam_id;
    return '{"state":"released"}';
  end if;

  perform 1 from public.steam_library l
    where l.app_id = p_app_id and l.steam_id = p_steam_id and l.removed_at is null for share;
  if not found then
    update public.steam_profile set achievement_checkpoint = checkpoint where steam_id = p_steam_id;
    return '{"state":"stale"}';
  end if;
  if exists (select 1 from public.steam_achievement_observations
      where app_id = p_app_id and attempted_at >= lease_at)
    or exists (select 1 from public.steam_achievement_definitions where app_id = p_app_id
      and (definition_observed_at >= lease_at or rarity_observed_at >= lease_at))
    or exists (select 1 from public.steam_achievement_progress
      where app_id = p_app_id and observed_at >= lease_at) then
    raise exception 'Stale achievement observation' using errcode = '40001';
  end if;

  if jsonb_typeof(p_batch) is distinct from 'object' or octet_length(p_batch::text) > 2200000 then
    raise exception 'Invalid achievement batch' using errcode = '22023';
  end if;
  foreach source in array array['schema', 'progress', 'rarity'] loop
    if jsonb_typeof(p_batch->source) = 'array' then
      if jsonb_array_length(p_batch->source) > 20000 or
        (select count(distinct value->>'key') from jsonb_array_elements(p_batch->source)
          where jsonb_typeof(value->'key') = 'string'
            and length(value->>'key') <= 255 and btrim(value->>'key') <> '')
          <> jsonb_array_length(p_batch->source) then
        raise exception 'Invalid achievement identifiers' using errcode = '22023';
      end if;
    elsif coalesce(p_batch->>source, '') not in ('unknown', 'unsupported', 'failed') then
      raise exception 'Invalid achievement source' using errcode = '22023';
    end if;
  end loop;

  definition_status := p_batch->>'schema';
  if jsonb_typeof(definitions) = 'array' then
    -- Personal keys absent from the returned schema contradict its denominator.
    -- Do not promote that schema (including an apparent empty one).
    if jsonb_typeof(progress) = 'array' and exists (
      select 1 from jsonb_to_recordset(progress) as p(key text)
      where not exists (select 1 from jsonb_to_recordset(definitions) as d(key text)
        where d.key = p.key)
    ) then
      definition_status := 'incomplete';
      definitions := null;
    end if;
  end if;
  if definitions is not null and jsonb_typeof(definitions) = 'array' then
    definition_count := jsonb_array_length(definitions);
    definition_status := case when definition_count = 0 then 'empty' else 'complete' end;
    insert into public.steam_achievement_definitions as existing
      (app_id, achievement_key, name, description, icon_url, locked_icon_url, hidden, definition_observed_at)
    select p_app_id, key, name, description, "iconUrl", "lockedIconUrl", hidden, lease_at
      from jsonb_to_recordset(definitions) as d(key text, name text, description text,
        "iconUrl" text, "lockedIconUrl" text, hidden boolean)
    on conflict (app_id, achievement_key) do update set
      name = coalesce(excluded.name, existing.name),
      description = coalesce(excluded.description, existing.description),
      icon_url = coalesce(excluded.icon_url, existing.icon_url),
      locked_icon_url = coalesce(excluded.locked_icon_url, existing.locked_icon_url),
      hidden = coalesce(excluded.hidden, existing.hidden),
      definition_observed_at = excluded.definition_observed_at;
  end if;

  progress_status := p_batch->>'progress';
  if jsonb_typeof(progress) = 'array' then
    if exists (select 1 from jsonb_to_recordset(progress) as p(
        unlocked boolean, "unlockedAtUnixSeconds" bigint)
      where unlocked is null or "unlockedAtUnixSeconds" not between 1 and 253402300799
        or (not unlocked and "unlockedAtUnixSeconds" is not null)) then
      raise exception 'Invalid achievement progress' using errcode = '22023';
    end if;
    select count(*) into matched from jsonb_to_recordset(progress) as p(key text)
      join public.steam_achievement_definitions d on d.app_id = p_app_id
        and d.achievement_key = p.key and d.definition_observed_at = lease_at;
    progress_status := case
      when matched = definition_count and matched = jsonb_array_length(progress)
        then case when matched = 0 then 'empty' else 'complete' end
      else 'incomplete' end;
    insert into public.steam_achievement_progress as existing
      (app_id, achievement_key, unlocked, unlocked_at, observed_at)
    select p_app_id, p.key, p.unlocked, to_timestamp(p."unlockedAtUnixSeconds"), lease_at
      from jsonb_to_recordset(progress) as p(key text, unlocked boolean, "unlockedAtUnixSeconds" bigint)
      join public.steam_achievement_definitions d on d.app_id = p_app_id
        and d.achievement_key = p.key and d.definition_observed_at = lease_at
    on conflict (app_id, achievement_key) do update set
      unlocked = excluded.unlocked,
      unlocked_at = case when excluded.unlocked then coalesce(excluded.unlocked_at, existing.unlocked_at) end,
      observed_at = excluded.observed_at
    where progress_status = 'complete';
  end if;

  rarity_status := p_batch->>'rarity';
  if jsonb_typeof(rarity) = 'array' then
    if exists (select 1 from jsonb_to_recordset(rarity) as r(percent numeric)
      where percent not between 0 and 100) then
      raise exception 'Invalid achievement rarity' using errcode = '22023';
    end if;
    select count(*) into matched from jsonb_to_recordset(rarity) as r(key text, percent numeric)
      join public.steam_achievement_definitions d on d.app_id = p_app_id
        and d.achievement_key = r.key and d.definition_observed_at = lease_at
      where r.percent is not null;
    rarity_status := case
      when matched = definition_count and matched = jsonb_array_length(rarity)
        then case when matched = 0 then 'empty' else 'complete' end
      else 'incomplete' end;
    update public.steam_achievement_definitions d set
      global_percent = r.percent, rarity_observed_at = lease_at
      from jsonb_to_recordset(rarity) as r(key text, percent numeric)
      where d.app_id = p_app_id and d.achievement_key = r.key and d.definition_observed_at = lease_at
        and r.percent is not null and (rarity_status = 'complete' or d.global_percent is null);
  end if;

  availability := jsonb_build_object('schema', definition_status,
    'progress', progress_status, 'rarity', rarity_status);
  insert into public.steam_achievement_observations as existing
    (app_id, attempted_at, definitions_at, progress_at, availability)
  values (p_app_id, lease_at, case when definition_count is not null then lease_at end,
    case when progress_status in ('complete', 'empty') then lease_at end, availability)
  on conflict (app_id) do update set attempted_at = excluded.attempted_at,
    definitions_at = coalesce(excluded.definitions_at, existing.definitions_at),
    progress_at = coalesce(excluded.progress_at, existing.progress_at),
    availability = excluded.availability;

  processed := (checkpoint->>'processed')::integer + 1;
  finished := not exists (select 1 from public.steam_library l where l.steam_id = p_steam_id
    and l.removed_at is null and l.app_id > p_app_id and l.app_id <= (checkpoint->>'upperApp')::bigint);
  update public.steam_profile set achievement_checkpoint = case when not finished then
    checkpoint || jsonb_build_object('cursor', p_app_id, 'processed', processed) end,
    achievement_sweep_completed_at = case when finished then observed else achievement_sweep_completed_at end
    where steam_id = p_steam_id;
  return jsonb_build_object('state', case when finished then 'succeeded' else 'running' end,
    'processed', processed, 'availability', availability);
end;
$$;

create or replace function public.steam_stats_sync(
  p_action text, p_steam_id text, p_run uuid default null, p_lease uuid default null,
  p_app_id bigint default null, p_batch jsonb default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  checkpoint jsonb;
  observed timestamptz;
  lease_at timestamptz;
  app bigint;
  upper_app bigint;
  processed integer;
  finished boolean;
  source text;
  definitions jsonb := p_batch->'definitions';
  readings jsonb := p_batch->'values';
  definition_status text;
  definition_count integer;
  value_status text;
  availability jsonb;
begin
  if p_steam_id is null or p_steam_id !~ '^[1-9][0-9]{16}$'
    or p_action is null or p_action not in ('claim', 'release', 'commit') then
    raise exception 'Invalid statistic sync request' using errcode = '22023';
  end if;

  select stats_checkpoint into checkpoint from public.steam_profile
    where steam_id = p_steam_id for no key update;
  if not found then
    if p_action = 'claim' then return '{"state":"succeeded","processed":0}'; end if;
    return '{"state":"stale"}';
  end if;
  observed := clock_timestamp();
  lease_at := (checkpoint->>'leaseAt')::timestamptz;
  if p_action = 'claim' then
    if lease_at + interval '90 seconds' > observed then
      return '{"state":"busy"}';
    end if;
    if checkpoint is null then
      select max(l.app_id) into upper_app from public.steam_library l
        where l.steam_id = p_steam_id and l.removed_at is null;
      checkpoint := jsonb_build_object('runId', gen_random_uuid(), 'cursor', 0,
        'upperApp', upper_app, 'processed', 0);
    end if;
    select l.app_id into app from public.steam_library l where l.steam_id = p_steam_id
      and l.removed_at is null and l.app_id > (checkpoint->>'cursor')::bigint
      and l.app_id <= (checkpoint->>'upperApp')::bigint order by l.app_id limit 1;
    if app is null then
      update public.steam_profile set stats_checkpoint = null,
        stats_sweep_completed_at = case when coalesce((checkpoint->>'processed')::integer, 0) > 0
          then observed else stats_sweep_completed_at end where steam_id = p_steam_id;
      return '{"state":"succeeded","processed":0}';
    end if;
    checkpoint := checkpoint || jsonb_build_object('appId', app,
      'lease', gen_random_uuid(), 'leaseAt', observed);
    update public.steam_profile set stats_checkpoint = checkpoint where steam_id = p_steam_id;
    return checkpoint;
  end if;

  if p_run is null or p_lease is null or p_app_id is null
    or p_run is distinct from (checkpoint->>'runId')::uuid
    or p_lease is distinct from (checkpoint->>'lease')::uuid
    or p_app_id is distinct from (checkpoint->>'appId')::bigint
    or (lease_at + interval '90 seconds' > observed) is not true then
    return '{"state":"stale"}';
  end if;
  checkpoint := checkpoint - 'lease' - 'leaseAt' - 'appId';
  if p_action = 'release' then
    update public.steam_profile set stats_checkpoint = checkpoint where steam_id = p_steam_id;
    return '{"state":"released"}';
  end if;

  perform 1 from public.steam_library l
    where l.app_id = p_app_id and l.steam_id = p_steam_id and l.removed_at is null for share;
  if not found then
    update public.steam_profile set stats_checkpoint = checkpoint where steam_id = p_steam_id;
    return '{"state":"stale"}';
  end if;
  if exists (select 1 from public.steam_stat_observations
      where app_id = p_app_id and attempted_at >= lease_at)
    or exists (select 1 from public.steam_stat_definitions
      where app_id = p_app_id and observed_at >= lease_at)
    or exists (select 1 from public.steam_player_stats
      where app_id = p_app_id and observed_at >= lease_at) then
    raise exception 'Stale statistic observation' using errcode = '40001';
  end if;

  if jsonb_typeof(p_batch) is distinct from 'object' or octet_length(p_batch::text) > 1600000 then
    raise exception 'Invalid statistic batch' using errcode = '22023';
  end if;
  foreach source in array array['definitions', 'values'] loop
    if jsonb_typeof(p_batch->source) = 'array' then
      if jsonb_array_length(p_batch->source) > 20000 or
        (select count(distinct value->>'key') from jsonb_array_elements(p_batch->source)
          where jsonb_typeof(value->'key') = 'string'
            and length(value->>'key') <= 255 and btrim(value->>'key') <> '')
          <> jsonb_array_length(p_batch->source) then
        raise exception 'Invalid statistic identifiers' using errcode = '22023';
      end if;
    elsif coalesce(p_batch->>source, '') not in ('unknown', 'unsupported', 'failed') then
      raise exception 'Invalid statistic source' using errcode = '22023';
    end if;
  end loop;

  definition_status := p_batch->>'definitions';
  if jsonb_typeof(definitions) = 'array' then
    definition_status := 'successful';
    definition_count := jsonb_array_length(definitions);
    insert into public.steam_stat_definitions as existing (app_id, stat_key, name, description, observed_at)
    select p_app_id, key, name, description, lease_at
      from jsonb_to_recordset(definitions) as d(key text, name text, description text)
    on conflict (app_id, stat_key) do update set
      name = coalesce(excluded.name, existing.name),
      description = coalesce(excluded.description, existing.description),
      observed_at = excluded.observed_at;
  end if;

  value_status := p_batch->>'values';
  if jsonb_typeof(readings) = 'array' then
    if exists (select 1 from jsonb_array_elements(readings) as r(row)
      where jsonb_typeof(row->'value') not in ('null', 'string')
        or row->>'value' !~ '^-?[0-9]{1,128}(\.[0-9]{1,128})?([eE][+-]?[0-9]{1,3})?$') then
      raise exception 'Invalid statistic value' using errcode = '22023';
    end if;
    value_status := case when
        definition_count = jsonb_array_length(readings) and
        (select count(*) from jsonb_to_recordset(readings) as r(key text, value text)
          join public.steam_stat_definitions d on d.app_id = p_app_id and d.stat_key = r.key
            and d.observed_at = lease_at where r.value is not null) = jsonb_array_length(readings)
      then 'successful' else 'incomplete' end;

    -- Explicit numeric observations in a partial response are valid independently.
    -- Omitted and unmatched values never change the saved value.
    insert into public.steam_player_stats as existing (app_id, stat_key, value, observed_at)
    select p_app_id, r.key, r.value::numeric, lease_at
      from jsonb_to_recordset(readings) as r(key text, value text)
      join public.steam_stat_definitions d on d.app_id = p_app_id and d.stat_key = r.key
        and (definition_status <> 'successful' or d.observed_at = lease_at)
      where r.value is not null
    on conflict (app_id, stat_key) do update set value = excluded.value, observed_at = excluded.observed_at;
  end if;

  availability := jsonb_build_object('definitions', definition_status, 'values', value_status);
  insert into public.steam_stat_observations (app_id, attempted_at, availability)
    values (p_app_id, lease_at, availability)
  on conflict (app_id) do update set attempted_at = excluded.attempted_at, availability = excluded.availability;

  processed := (checkpoint->>'processed')::integer + 1;
  finished := not exists (select 1 from public.steam_library l where l.steam_id = p_steam_id
    and l.removed_at is null and l.app_id > p_app_id and l.app_id <= (checkpoint->>'upperApp')::bigint);
  update public.steam_profile set stats_checkpoint = case when not finished then
    checkpoint || jsonb_build_object('cursor', p_app_id, 'processed', processed) end,
    stats_sweep_completed_at = case when finished then observed else stats_sweep_completed_at end
    where steam_id = p_steam_id;
  return jsonb_build_object('state', case when finished then 'succeeded' else 'running' end,
    'processed', processed, 'availability', availability);
end;
$$;

commit;
