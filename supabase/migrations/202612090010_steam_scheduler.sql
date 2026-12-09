begin;

-- Keep the existing fenced import, including acceptance of a confirmed zero-item batch.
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
  -- the achievement RPC now that the final batch writes profile data.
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
    or p_total is null or p_total not between 0 and 20000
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
  if jsonb_array_length(p_batch) > 10 or processed > p_total
    or (jsonb_array_length(p_batch) = 0 and
      (p_total <> 0 or p_cursor <> 0 or not expects_activity)) then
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

create table vault_private.steam_schedule (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  library_interval interval not null default interval '24 hours' check (library_interval > interval '0'),
  achievement_interval interval not null default interval '24 hours' check (achievement_interval > interval '0'),
  empty_achievement_completed_at timestamptz,
  achievement_started_at timestamptz,
  batch_claim jsonb,
  batch_result jsonb,
  last_finalized_lease uuid,
  last_finalized_result text,
  lease uuid,
  account text,
  lease_until timestamptz,
  operation text check (operation in ('library', 'achievements')),
  retry_at timestamptz,
  batch_started_at timestamptz[] not null default '{}',
  failures integer not null default 0 check (failures between 0 and 8),
  last_result text,
  last_finished_at timestamptz,
  last_request_id bigint,
  last_enqueued_at timestamptz
);
alter table vault_private.steam_schedule enable row level security;
revoke all on vault_private.steam_schedule from public, anon, authenticated, service_role;
insert into vault_private.steam_schedule default values;

create function public.steam_sync_gate_claim(p_mode text, p_steam_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  config vault_private.steam_schedule%rowtype;
  observed timestamptz;
  work text := p_mode;
  last_library timestamptz;
  last_achievement timestamptz;
  achievement_pending boolean;
  library_pending boolean;
begin
  if p_mode is null or p_mode not in ('automatic', 'library', 'achievements') then
    raise exception 'Invalid synchronization mode' using errcode = '22023';
  end if;
  select * into strict config from vault_private.steam_schedule where singleton for update;
  observed := clock_timestamp();
  if p_mode = 'automatic' and not config.enabled then return '{"state":"disabled"}'; end if;
  if config.lease_until > observed then return '{"state":"busy"}'; end if;
  if config.lease is not null then
    -- A worker may have died after seeing a 429 and before persisting it.
    config.retry_at := greatest(config.retry_at, observed + interval '5 minutes');
    update vault_private.steam_schedule set
      retry_at = config.retry_at, lease = null, lease_until = null, account = null,
      last_result = 'abandoned', last_finished_at = observed
      where singleton;
  end if;
  if config.retry_at > observed then
    return jsonb_build_object('state', 'cooldown',
      'retryAfter', ceil(extract(epoch from config.retry_at - observed)));
  end if;
  if p_mode = 'automatic' then
    select max(started_at) filter (where state = 'succeeded'),
      coalesce(bool_or(state = 'running'), false)
      into last_library, library_pending
      from public.steam_sync_runs where steam_id = p_steam_id;
    select achievement_sweep_completed_at, achievement_checkpoint is not null
      into last_achievement, achievement_pending from public.steam_profile where steam_id = p_steam_id;
    last_achievement := coalesce(config.achievement_started_at,
      greatest(last_achievement, config.empty_achievement_completed_at));
    if library_pending then
      work := 'library';
    elsif achievement_pending then
      work := 'achievements';
    elsif last_library is null or last_library + config.library_interval <= observed then
      work := 'library';
    elsif last_achievement is null or last_achievement + config.achievement_interval <= observed then
      work := 'achievements';
    else
      return '{"state":"idle"}';
    end if;
  end if;
  select coalesce(array_agg(started order by started), '{}') into config.batch_started_at
    from unnest(config.batch_started_at) as started where started > observed - interval '60 seconds';
  if cardinality(config.batch_started_at) >= 10 then
    return jsonb_build_object('state', 'cooldown', 'retryAfter',
      ceil(extract(epoch from config.batch_started_at[1] + interval '60 seconds' - observed)));
  end if;
  config.lease := gen_random_uuid();
  update vault_private.steam_schedule set lease = config.lease, operation = work, account = p_steam_id,
    lease_until = observed + interval '120 seconds', batch_claim = null, batch_result = null,
    batch_started_at = array_append(config.batch_started_at, observed),
    failures = case when config.operation = work then config.failures else 0 end where singleton;
  return jsonb_build_object('state', 'claimed', 'operation', work, 'lease', config.lease,
    'failures', case when config.operation = work then config.failures else 0 end);
end;
$$;

create function public.steam_sync_gate_finish(p_lease uuid, p_result text, p_retry_seconds integer default 0)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  config vault_private.steam_schedule%rowtype;
  observed timestamptz;
  next_failures integer;
  delay_seconds integer;
begin
  if p_result is null or p_result not in ('running', 'succeeded', 'empty', 'busy', 'stale',
    'snapshot_changed', 'transient', 'configuration', 'rate_limited')
    or p_retry_seconds is null or p_retry_seconds < 0 then
    raise exception 'Invalid synchronization outcome' using errcode = '22023';
  end if;
  select * into strict config from vault_private.steam_schedule where singleton for update;
  observed := clock_timestamp();
  if p_lease is not null and config.last_finalized_lease = p_lease then
    return config.last_finalized_result = p_result;
  end if;
  if p_lease is null or config.lease is distinct from p_lease or config.lease_until <= observed
    or (p_result = 'empty' and not coalesce(config.operation = 'achievements'
      and config.batch_claim @> '{"state":"succeeded","processed":0}', false)) then
    return false;
  end if;
  next_failures := case when p_result = 'transient' then least(config.failures + 1, 8)
    when p_result in ('busy', 'stale', 'rate_limited') then config.failures else 0 end;
  delay_seconds := case p_result
    when 'rate_limited' then greatest(1, p_retry_seconds)
    when 'configuration' then 86400
    when 'transient' then least(3600, 300 * (1 << (next_failures - 1)))
    else 0 end;
  update vault_private.steam_schedule set
    lease = null, lease_until = null, account = null, last_result = p_result, last_finished_at = observed,
    batch_started_at = array_append(config.batch_started_at[1:cardinality(config.batch_started_at) - 1], observed),
    failures = next_failures, last_finalized_lease = p_lease, last_finalized_result = p_result,
    retry_at = greatest(config.retry_at,
      case when delay_seconds > 0 then observed + make_interval(secs => delay_seconds) end)
    where singleton;
  return true;
end;
$$;

-- Record a provider cooldown as soon as the response arrives, before releasing
-- either lease or waiting for the other reads in an achievement batch.
create function public.steam_sync_gate_cooldown(p_lease uuid, p_retry_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_retry_seconds is null or p_retry_seconds < 1 then
    raise exception 'Invalid synchronization cooldown' using errcode = '22023';
  end if;
  update vault_private.steam_schedule set
    retry_at = greatest(retry_at, clock_timestamp() + make_interval(secs => p_retry_seconds))
    where singleton and lease = p_lease and lease_until > clock_timestamp();
  return found;
end;
$$;

-- Check both fences in the same transaction. The gate can expire while an Edge
-- worker is suspended between provider reads and even before its inner claim.
create function public.steam_sync_gated_batch(
  p_gate uuid, p_action text, p_steam_id text, p_run uuid default null,
  p_lease uuid default null, p_cursor bigint default null, p_snapshot text default null,
  p_total integer default null, p_batch jsonb default null, p_app_id bigint default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  config vault_private.steam_schedule%rowtype;
  result jsonb;
  achievement_pending boolean;
  observed timestamptz;
begin
  select * into strict config from vault_private.steam_schedule where singleton for update;
  if p_gate is null or config.lease is distinct from p_gate
    or config.lease_until <= clock_timestamp() or config.account is distinct from p_steam_id then
    return '{"state":"stale"}';
  end if;
  -- Replay only a response already accepted under this outer lease. The
  -- checkpoint write and its response are saved in the same transaction.
  if p_action = 'claim' and config.batch_claim is not null then return config.batch_claim; end if;
  if p_action = 'commit' and config.batch_result is not null then
    if p_lease is null or p_lease::text is distinct from config.batch_claim->>'lease'
      or p_run::text is distinct from config.batch_claim->>'runId'
      or (config.operation = 'library' and p_cursor::text is distinct from config.batch_claim->>'cursor')
      or (config.operation = 'achievements' and p_app_id::text is distinct from config.batch_claim->>'appId') then
      return '{"state":"stale"}';
    end if;
    return config.batch_result;
  end if;

  observed := clock_timestamp();
  if config.operation = 'library' then
    result := public.steam_library_sync(p_action, p_steam_id, p_run, p_lease,
      p_cursor, p_snapshot, p_total, p_batch);
  else
    if p_action = 'claim' then
      select achievement_checkpoint is not null into achievement_pending
        from public.steam_profile where steam_id = p_steam_id;
    end if;
    result := public.steam_achievement_sync(p_action, p_steam_id, p_run, p_lease, p_app_id, p_batch);
    if p_action = 'claim' and (result ? 'runId' or result->>'state' = 'succeeded') then
      update vault_private.steam_schedule set
        achievement_started_at = case when achievement_pending
          then coalesce(achievement_started_at, observed) else observed end,
        empty_achievement_completed_at = case when result->>'state' = 'succeeded'
          and not coalesce(achievement_pending, false) then observed else empty_achievement_completed_at end
        where singleton;
    end if;
  end if;
  if p_action = 'claim' then
    update vault_private.steam_schedule set batch_claim = result where singleton;
  elsif p_action = 'commit' and result->>'state' <> 'stale' then
    update vault_private.steam_schedule set batch_result = result where singleton;
  end if;
  return result;
end;
$$;

revoke all on function public.steam_sync_gate_claim(text, text),
  public.steam_sync_gate_finish(uuid, text, integer),
  public.steam_sync_gate_cooldown(uuid, integer),
  public.steam_sync_gated_batch(uuid, text, text, uuid, uuid, bigint, text, integer, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.steam_sync_gate_claim(text, text),
  public.steam_sync_gate_finish(uuid, text, integer),
  public.steam_sync_gate_cooldown(uuid, integer),
  public.steam_sync_gated_batch(uuid, text, text, uuid, uuid, bigint, text, integer, jsonb, bigint) to service_role;

commit;
