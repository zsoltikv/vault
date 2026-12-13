begin;

-- Personal membership is separate from commercial IGDB platforms and Steam.
-- A NULL slot means the title is not in that platform's archive.
alter table public.collection_entries
  add column xbox_status text,
  add column playstation_status text,
  add constraint console_status_scope check (
    (xbox_status is null and playstation_status is null)
    or (kind = 'game' and collection_context = 'manual')
  ),
  add constraint console_xbox_status check (xbox_status in ('Wishlist','Playing','Completed')),
  add constraint console_playstation_status check (playstation_status in ('Wishlist','Playing','Completed'));

create function public.add_console_game(
  p_title text, p_igdb_id bigint, p_xbox_status text, p_playstation_status text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  entry uuid;
begin
  if public.is_vault_owner() is not true then
    raise exception 'Owner access required.' using errcode = '42501';
  end if;
  if p_igdb_id is null or p_igdb_id not between 1 and 999999999999999
    or coalesce(p_xbox_status, p_playstation_status) is null then
    raise exception 'Choose at least one console status and a valid game.' using errcode = '22023';
  end if;

  entry := public.add_collection_entry(
    'game', p_title, coalesce(p_xbox_status, p_playstation_status), 'igdb', p_igdb_id::text
  );
  update public.collection_entries
    set xbox_status = p_xbox_status, playstation_status = p_playstation_status
    where id = entry;
  return entry;
end;
$$;

revoke all on function public.add_console_game(text,bigint,text,text) from public, anon, authenticated, service_role;
grant execute on function public.add_console_game(text,bigint,text,text) to authenticated;

-- Keep the deployed v1 allowlist and projections intact. The v2 extension
-- carries only personal platform memberships; it never includes provider data.
alter function vault_private.backup_snapshot(jsonb) rename to backup_snapshot_v1;
alter function vault_private.backup_validate(jsonb) rename to backup_validate_v1;

create function vault_private.backup_snapshot(extra_igdb jsonb default '[]') returns jsonb
language sql stable set search_path = '' as $$
  with base as (select vault_private.backup_snapshot_v1(extra_igdb) as data)
  select data || jsonb_build_object('console_platforms', (
    select coalesce(jsonb_agg(
      jsonb_build_object('entry_id', e.id, 'platform', p.platform, 'status', p.status)
      order by e.id, p.platform
    ), '[]')
    from public.collection_entries e
    cross join lateral (values ('xbox', e.xbox_status), ('playstation', e.playstation_status)) p(platform,status)
    where e.kind = 'game' and e.collection_context = 'manual'
      and lower(e.primary_provider) not in ('xbox','xbl','playstation','psn')
      and p.status is not null
  )) from base;
$$;

create function vault_private.backup_validate(payload jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  if payload->'version' is distinct from '2'::jsonb then
    perform vault_private.backup_validate_v1(payload);
    return;
  end if;
  if octet_length(payload::text) > 8388608 then
    raise exception 'Backup exceeds the 8 MiB limit.' using errcode = '22023';
  end if;
  perform vault_private.backup_validate_v1(jsonb_set(payload - 'console_platforms', '{version}', '1'));
  if jsonb_typeof(payload->'console_platforms') is distinct from 'array' then
    raise exception 'Invalid or missing console platform records.' using errcode = '22023';
  end if;
  perform vault_private.backup_shape(payload->'console_platforms',
    jsonb_build_object('type','array','max',20000,'items',jsonb_build_object(
      'entry_id', vault_private.backup_schema() #> '{entries,items,id}',
      'platform', '{"type":"enum","values":["xbox","playstation"]}'::jsonb,
      'status', '{"type":"enum","values":["Wishlist","Playing","Completed"]}'::jsonb
    )), 'backup.console_platforms');
  if exists (
    select 1 from jsonb_array_elements(payload->'console_platforms') a(p)
    group by p->'entry_id', p->'platform' having count(*) > 1
  ) or exists (
    select 1 from jsonb_array_elements(payload->'console_platforms') a(p)
    left join jsonb_populate_recordset(null::public.collection_entries,payload->'entries') e
      on e.id = (p->>'entry_id')::uuid
    where e.id is null or e.kind <> 'game' or e.collection_context <> 'manual'
  ) then
    raise exception 'Invalid or duplicate console platform relationship.' using errcode = '22023';
  end if;
end;
$$;

revoke all on function vault_private.backup_snapshot(jsonb), vault_private.backup_validate(jsonb)
  from public, anon, authenticated, service_role;
create or replace function vault_private.backup_plan(payload jsonb) returns jsonb
language plpgsql stable set search_path = '' set timezone = 'UTC' as $$
declare
  current_data jsonb := vault_private.backup_snapshot(payload->'igdb');
  id_map jsonb;
  bucket record;
  counts jsonb := '{}';
  mapped jsonb := '{}';
  candidate jsonb;
  stats jsonb;
  blocked bigint;
  missing jsonb;
begin
  with old as (
    select * from jsonb_populate_recordset(null::public.collection_entries,current_data->'entries')
  ), incoming as (
    select * from jsonb_populate_recordset(null::public.collection_entries,payload->'entries')
  ), pairs as (
    select n.id as source, coalesce(o.id,n.id) as target, o.id is null and occupied.id is not null as collision
    from incoming n left join old o using(kind,collection_context,primary_provider,primary_external_id)
    left join public.collection_entries occupied on occupied.id=n.id
  )
  select coalesce(jsonb_object_agg(source,target),'{}'), count(*) filter (where collision)
  into id_map, blocked from pairs;

  select coalesce(jsonb_agg(app order by app),'[]') into missing from (
    select (s->>'app_id')::bigint as app from jsonb_array_elements(payload->'steam_statuses') a(s)
    union
    select (s->>'platform_game_id')::bigint from jsonb_array_elements(payload->'ownership') a(s)
  ) requested where not exists (
    select 1 from public.steam_library l where l.app_id=requested.app and l.removed_at is null
  );

  for bucket in
    select * from vault_private.backup_keys()
    union all select 'console_platforms', array['entry_id','platform'] where payload->'version' = '2'
  loop
    select coalesce(jsonb_agg(
      case
        when bucket.bucket='entries' then jsonb_set(item,'{id}',id_map->(item->>'id'))
        when item ? 'entry_id' then jsonb_set(item,'{entry_id}',id_map->(item->>'entry_id'))
        else item
      end order by n
    ),'[]') into candidate from jsonb_array_elements(payload->bucket.bucket) with ordinality as a(item,n);
    mapped := mapped || jsonb_build_object(bucket.bucket,candidate);

    with existing as (
      select item, vault_private.backup_key(item,variadic bucket.fields) as identity
      from jsonb_array_elements(current_data->bucket.bucket) a(item)
    ), incoming as (
      select item, vault_private.backup_key(item,variadic bucket.fields) as identity
      from jsonb_array_elements(candidate) a(item)
    )
    select jsonb_build_object(
      'add', count(*) filter(where o.item is null and bucket.bucket <> 'steam_statuses'),
      'match', count(*) filter(where o.item=n.item),
      'keep', count(*) filter(where o.item is not null and o.item<>n.item),
      'update', count(*) filter(where o.item is null and bucket.bucket='steam_statuses'
        and not missing @> jsonb_build_array(n.item->'app_id'))
    ) into stats from incoming n left join existing o using(identity);
    counts := counts || jsonb_build_object(bucket.bucket,stats);
  end loop;

  -- Also check live aliases and links omitted from the export projection.
  blocked := blocked + (
    select count(*) from jsonb_populate_recordset(null::public.external_identifiers,mapped->'identifiers') n
    join public.external_identifiers o using(kind,collection_context,provider,external_id)
    where n.entry_id <> o.entry_id
  ) + (
    select count(*) from jsonb_populate_recordset(null::public.platform_ownership,mapped->'ownership') n
    join public.platform_ownership o using(platform,platform_game_id)
    where n.entry_id <> o.entry_id
  );

  return jsonb_build_object(
    'data',mapped,
    'preview',jsonb_build_object(
      'counts',counts,'blocked',blocked,'missingSteamAppIds',missing,
      'revision',encode(sha256(convert_to(jsonb_build_array(payload,current_data,missing,blocked)::text,'UTF8')),'hex')
    )
  );
end;
$$;

create or replace function public.export_vault_backup() returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  snapshot jsonb;
begin
  if public.is_vault_owner() is not true then
    raise exception 'Owner access required.' using errcode='42501';
  end if;
  perform set_config('response.headers', '[{"Cache-Control":"no-store"}]', true);
  snapshot := vault_private.backup_snapshot() || jsonb_build_object('exported_at',statement_timestamp());
  if snapshot->'console_platforms' = '[]' then
    snapshot := snapshot - 'console_platforms';
  else
    snapshot := jsonb_set(snapshot, '{version}', '2');
  end if;
  perform vault_private.backup_validate(snapshot);
  return snapshot;
end;
$$;

create or replace function public.preview_vault_restore(p_backup jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if public.is_vault_owner() is not true then
    raise exception 'Owner access required.' using errcode='42501';
  end if;
  perform set_config('response.headers', '[{"Cache-Control":"no-store"}]', true);
  perform vault_private.backup_validate(p_backup);
  return vault_private.backup_plan(p_backup)->'preview';
end;
$$;

create or replace function public.apply_vault_restore(p_backup jsonb, p_revision text) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $$
declare
  plan jsonb;
  payload jsonb;
  preview jsonb;
begin
  if public.is_vault_owner() is not true then
    raise exception 'Owner access required.' using errcode='42501';
  end if;
  perform set_config('response.headers', '[{"Cache-Control":"no-store"}]', true);
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Restore requires a fresh read-committed snapshot.' using errcode='40001';
  end if;
  perform vault_private.backup_validate(p_backup);
  -- Serialize against normal REST/RPC writers as well as against another restore.
  -- NOWAIT: do not wait on, cancel or change a Steam run. A later sync batch can
  -- proceed normally; sync updates never change the owner-selected status.
  lock table public.collection_entries, public.external_identifiers, public.season_progress,
    public.tmdb_metadata, public.tmdb_seasons, public.igdb_metadata, public.platform_ownership,
    public.steam_library in share row exclusive mode nowait;
  plan := vault_private.backup_plan(p_backup);
  preview := plan->'preview';
  if p_revision is distinct from preview->>'revision' then
    raise exception 'Restore preview is stale. Preview the file again.' using errcode='40001';
  end if;
  if preview->'blocked' <> '0' or preview->'missingSteamAppIds' <> '[]' then
    raise exception 'Resolve the restore blockers before applying.' using errcode='22023';
  end if;
  payload := plan->'data';

  insert into public.collection_entries(id,kind,collection_context,title,status,primary_provider,primary_external_id,added_at)
    select id,kind,collection_context,title,status,primary_provider,primary_external_id,added_at
    from jsonb_populate_recordset(null::public.collection_entries,payload->'entries')
    on conflict(id) do nothing;
  insert into public.external_identifiers(entry_id,kind,collection_context,provider,external_id)
    select entry_id,kind,collection_context,provider,external_id
    from jsonb_populate_recordset(null::public.external_identifiers,payload->'identifiers')
    on conflict(kind,collection_context,provider,external_id) do nothing;
  insert into public.season_progress(entry_id,season_number,watched)
    select entry_id,season_number,watched from jsonb_populate_recordset(null::public.season_progress,payload->'seasons')
    on conflict(entry_id,season_number) do nothing;
  insert into public.tmdb_metadata(entry_id,kind,external_id,original_title,release_date,overview,runtime,poster_path,backdrop_path,genres)
    select entry_id,kind,external_id,original_title,release_date,overview,runtime,poster_path,backdrop_path,genres
    from jsonb_populate_recordset(null::public.tmdb_metadata,payload->'tmdb')
    on conflict(entry_id) do nothing;
  insert into public.tmdb_seasons(entry_id,season_number,name,poster_path,episode_count)
    select entry_id,season_number,name,poster_path,episode_count from jsonb_populate_recordset(null::public.tmdb_seasons,payload->'tmdb_seasons')
    on conflict(entry_id,season_number) do nothing;
  insert into public.igdb_metadata(igdb_id,metadata,observed_at)
    select igdb_id,metadata,observed_at from jsonb_populate_recordset(null::public.igdb_metadata,payload->'igdb')
    on conflict(igdb_id) do nothing;
  insert into public.platform_ownership(entry_id,platform,platform_game_id,first_imported_at,last_synced_at)
    select entry_id,platform,platform_game_id,first_imported_at,last_synced_at
    from jsonb_populate_recordset(null::public.platform_ownership,payload->'ownership')
    on conflict(platform,platform_game_id) do nothing;
  update public.steam_library l set status=s.status
    from jsonb_to_recordset(payload->'steam_statuses') as s(app_id bigint,status text)
    where l.app_id=s.app_id and l.status='Unassigned' and l.removed_at is null;
  with platforms as (
    select entry_id,
      max(status) filter (where platform = 'xbox') as xbox_status,
      max(status) filter (where platform = 'playstation') as playstation_status
    from jsonb_to_recordset(payload->'console_platforms') as p(entry_id uuid, platform text, status text)
    group by entry_id
  )
  update public.collection_entries e
    set xbox_status = coalesce(e.xbox_status, p.xbox_status),
        playstation_status = coalesce(e.playstation_status, p.playstation_status)
    from platforms p where e.id = p.entry_id
      and ((e.xbox_status is null and p.xbox_status is not null)
        or (e.playstation_status is null and p.playstation_status is not null));
  return preview;
end;
$$;

commit;
