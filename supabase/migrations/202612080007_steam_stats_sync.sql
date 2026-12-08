begin;

alter table public.steam_profile add column stats_checkpoint jsonb
  check (jsonb_typeof(stats_checkpoint) = 'object' and octet_length(stats_checkpoint::text) <= 1024);
grant update (stats_checkpoint) on public.steam_profile to service_role;

create table public.steam_stat_definitions (
  app_id bigint not null references public.steam_library (app_id),
  stat_key text not null check (length(btrim(stat_key)) between 1 and 255),
  name text,
  description text,
  observed_at timestamptz not null,
  primary key (app_id, stat_key)
);

create table public.steam_stat_observations (
  app_id bigint primary key references public.steam_library (app_id),
  attempted_at timestamptz not null,
  availability jsonb not null
);

alter table public.steam_stat_definitions enable row level security;
alter table public.steam_stat_observations enable row level security;
revoke all on public.steam_stat_definitions, public.steam_stat_observations
  from public, anon, authenticated, service_role;
grant select on public.steam_stat_definitions, public.steam_stat_observations to authenticated, service_role;
grant insert (app_id, stat_key, name, description, observed_at), update (name, description, observed_at)
  on public.steam_stat_definitions to service_role;
grant insert (app_id, attempted_at, availability), update (attempted_at, availability)
  on public.steam_stat_observations to service_role;
create policy owner_read on public.steam_stat_definitions
  for select to authenticated using ((select public.is_vault_owner()));
create policy owner_read on public.steam_stat_observations
  for select to authenticated using ((select public.is_vault_owner()));

create function public.steam_stats_sync(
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
      update public.steam_profile set stats_checkpoint = null where steam_id = p_steam_id;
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
    checkpoint || jsonb_build_object('cursor', p_app_id, 'processed', processed) end
    where steam_id = p_steam_id;
  return jsonb_build_object('state', case when finished then 'succeeded' else 'running' end,
    'processed', processed, 'availability', availability);
end;
$$;
revoke all on function public.steam_stats_sync(text,text,uuid,uuid,bigint,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.steam_stats_sync(text,text,uuid,uuid,bigint,jsonb)
  to service_role;

commit;
