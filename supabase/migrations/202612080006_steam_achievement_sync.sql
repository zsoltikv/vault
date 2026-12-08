begin;

alter table public.steam_achievement_definitions add column hidden boolean;
grant update (hidden) on public.steam_achievement_definitions to service_role;

-- A separate cursor lets achievement sweeps coexist with library imports.
alter table public.steam_profile add column achievement_checkpoint jsonb
  check (jsonb_typeof(achievement_checkpoint) = 'object'
    and octet_length(achievement_checkpoint::text) <= 1024);
grant update (achievement_checkpoint) on public.steam_profile to service_role;

create table public.steam_achievement_observations (
  app_id bigint primary key references public.steam_library (app_id),
  attempted_at timestamptz not null,
  definitions_at timestamptz,
  progress_at timestamptz,
  availability jsonb not null
);
alter table public.steam_achievement_observations enable row level security;
revoke all on public.steam_achievement_observations from public, anon, authenticated, service_role;
grant select on public.steam_achievement_observations to authenticated, service_role;
grant insert (app_id, attempted_at, definitions_at, progress_at, availability),
  update (attempted_at, definitions_at, progress_at, availability)
  on public.steam_achievement_observations to service_role;
create policy owner_read on public.steam_achievement_observations
  for select to authenticated using ((select public.is_vault_owner()));

-- Use only the latest accepted definition set and an exactly matching complete
-- personal snapshot. Historical rows and individually observed partial rows remain stored.
create view public.steam_achievement_summary with (security_invoker = true) as
select o.app_id, o.attempted_at, o.definitions_at, o.progress_at, o.availability,
  case when o.definitions_at is not null then counts.total end as achievement_total,
  case when valid.matched then counts.unlocked end as unlocked_count,
  case when valid.matched and counts.total > 0
    then round(100.0 * counts.unlocked / counts.total, 4) end as completion_percent,
  case when o.definitions_at is not null and counts.total = 0 then false
    when valid.matched then counts.unlocked = counts.total end as perfect_game
from public.steam_achievement_observations o
cross join lateral (
  select count(*) as total, count(p.achievement_key) as matched,
    count(*) filter (where p.unlocked) as unlocked
  from public.steam_achievement_definitions d
  left join public.steam_achievement_progress p on p.app_id = d.app_id
    and p.achievement_key = d.achievement_key and p.observed_at = o.progress_at
  where d.app_id = o.app_id and d.definition_observed_at = o.definitions_at
) counts
cross join lateral (
  select o.definitions_at is not null and o.progress_at is not null
    and counts.matched = counts.total
    and counts.total = (
      select count(*) from public.steam_achievement_progress p
      where p.app_id = o.app_id and p.observed_at = o.progress_at
    ) as matched
) valid;
revoke all on public.steam_achievement_summary from public, anon, authenticated, service_role;
grant select on public.steam_achievement_summary to authenticated, service_role;

create function public.steam_achievement_sync(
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
      update public.steam_profile set achievement_checkpoint = null where steam_id = p_steam_id;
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
    checkpoint || jsonb_build_object('cursor', p_app_id, 'processed', processed) end
    where steam_id = p_steam_id;
  return jsonb_build_object('state', case when finished then 'succeeded' else 'running' end,
    'processed', processed, 'availability', availability);
end;
$$;
revoke all on function public.steam_achievement_sync(text,text,uuid,uuid,bigint,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.steam_achievement_sync(text,text,uuid,uuid,bigint,jsonb)
  to service_role;

commit;
