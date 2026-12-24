begin;

-- Forward convergence after Web Push 0016/0017. Do not replay historical 0015.
-- Refuse to replace an unknown implementation. Fingerprints are SHA-256 over
-- the LF-normalized pg_proc.prosrc bodies below, in order, joined with LF:
-- 0013 (no v3 helper) or the reviewed staging M1 definitions (with helper).
do $preflight$
declare
  fingerprint text;
begin
  select encode(sha256(convert_to(string_agg(replace(p.prosrc, E'\r\n', E'\n'), E'\n' order by f.n), 'UTF8')), 'hex')
    into fingerprint
    from unnest(array[
      'vault_private.backup_validate(jsonb)'::regprocedure,
      'vault_private.backup_plan(jsonb)'::regprocedure,
      'public.export_vault_backup()'::regprocedure,
      to_regprocedure('vault_private.backup_snapshot_v3(jsonb)')
    ]) with ordinality as f(oid, n)
    join pg_proc p on p.oid = f.oid;
  if fingerprint is distinct from (case
    when to_regprocedure('vault_private.backup_snapshot_v3(jsonb)') is null
      then 'fa5aa5d7dcb27273e3c2103d8f4af030b3e0c649ae45697619ba6e0b68d5efbc'
    else 'f04a5ff960113a6df7fee7ab18fe41bcfd3cff202e42529a3275c75eba8c5b2c'
  end) then
    raise exception 'Unexpected backup definitions; review schema before upgrading';
  end if;
end;
$preflight$;

-- V3 adds only structured IGDB release metadata. Historical contracts remain strict.

create or replace function vault_private.backup_validate(payload jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  item jsonb;
  release jsonb;
  value text;
  stripped jsonb;
begin
  if payload->'version' = '3'::jsonb then
    if octet_length(payload::text) > 8388608 then
      raise exception 'Backup exceeds the 8 MiB limit.' using errcode = '22023';
    end if;
    if jsonb_typeof(payload->'igdb') is distinct from 'array'
       or jsonb_array_length(payload->'igdb') > 20000 then
      raise exception 'Invalid IGDB backup records.' using errcode = '22023';
    end if;
    for item in select row from jsonb_array_elements(payload->'igdb') as a(row) loop
      release := item #> '{metadata,release}';
      if release is distinct from 'null'::jsonb then
        perform vault_private.backup_shape(release, '{
          "sourceId":{"type":"number","min":1,"max":9007199254740991},
          "platformId":{"type":"number","min":1,"max":9007199254740991,"nullable":true},
          "regionId":{"type":"number","min":1,"max":9007199254740991,"nullable":true},
          "precision":{"type":"enum","values":["year","quarter","month","day","tbd"]},
          "value":{"type":"string","max":10,"nullable":true}
        }', 'backup.igdb.metadata.release');
        value := release->>'value';
        if (case release->>'precision'
          when 'tbd' then value is null and item #> '{metadata,releasedAt}' = 'null'::jsonb
          when 'day' then value is not null and release->'value' = item #> '{metadata,releasedAt}'
          else item #> '{metadata,releasedAt}' = 'null'::jsonb and
            case release->>'precision'
              when 'year' then value ~ '^[0-9]{4}$'
              when 'quarter' then value ~ '^[0-9]{4}-Q[1-4]$'
              when 'month' then value ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
              else false
            end
        end) is not true or coalesce(value like '0000%', false) then
          raise exception 'Invalid IGDB release precision.' using errcode = '22023';
        end if;
      end if;
    end loop;
    select coalesce(jsonb_agg(row #- '{metadata,release}' order by n), '[]')
      into stripped from jsonb_array_elements(payload->'igdb') with ordinality as a(row,n);
    perform vault_private.backup_validate(
      payload || jsonb_build_object('version', 2, 'igdb', stripped)
    );
    return;
  end if;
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

create or replace function vault_private.backup_snapshot_v3(extra_igdb jsonb default '[]') returns jsonb
language sql stable set search_path = '' set timezone = 'UTC' as $$
  with base as (select vault_private.backup_snapshot(extra_igdb) as data)
  select data || jsonb_build_object('version', 3, 'igdb', (
    select coalesce(jsonb_agg(
      jsonb_set(item, '{metadata,release}', case
        when jsonb_typeof(m.metadata->'release') = 'object' then jsonb_build_object(
          'precision', m.metadata #> '{release,precision}',
          'value', m.metadata #> '{release,value}',
          'sourceId', m.metadata #> '{release,sourceId}',
          'platformId', m.metadata #> '{release,platformId}',
          'regionId', m.metadata #> '{release,regionId}'
        )
        else coalesce(m.metadata->'release', 'null')
      end)
      order by n
    ), '[]')
    from jsonb_array_elements(data->'igdb') with ordinality as a(item,n)
    join public.igdb_metadata m on m.igdb_id = (item->>'igdb_id')::bigint
  )) from base;
$$;

create or replace function vault_private.backup_plan(payload jsonb) returns jsonb
language plpgsql stable set search_path = '' set timezone = 'UTC' as $$
declare
  current_data jsonb := case when payload->'version' = '3'
    then vault_private.backup_snapshot_v3(payload->'igdb')
    else vault_private.backup_snapshot(payload->'igdb') end;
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
    union all select 'console_platforms', array['entry_id','platform'] where payload->'version' in ('2', '3')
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
  -- Select the version and project the data in the same MVCC snapshot.
  with base as materialized (select vault_private.backup_snapshot() as data)
  select (case
    when exists (
      select 1 from jsonb_array_elements(data->'igdb') as a(item)
      join public.igdb_metadata m on m.igdb_id = (item->>'igdb_id')::bigint
      where m.metadata ? 'release'
    ) then vault_private.backup_snapshot_v3()
    when data->'console_platforms' = '[]' then data - 'console_platforms'
    else jsonb_set(data, '{version}', '2')
  end) || jsonb_build_object('exported_at', statement_timestamp())
  into snapshot from base;
  perform vault_private.backup_validate(snapshot);
  return snapshot;
end;
$$;

-- CREATE OR REPLACE preserves existing ACLs: enforce the same boundary
-- for both starting schemas, including Supabase default grants.
revoke all on function vault_private.backup_snapshot_v3(jsonb),
  vault_private.backup_validate(jsonb), vault_private.backup_plan(jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.export_vault_backup() from public, anon, service_role;
grant execute on function public.export_vault_backup() to authenticated;

commit;
