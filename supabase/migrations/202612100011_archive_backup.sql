begin;

-- Keep the import format independent of additions to live table row types.
create function vault_private.backup_schema() returns jsonb
language sql immutable set search_path = '' as $$
  select '{
    "format": {"type":"enum","values":["vault-archive"]},
    "version": {"type":"enum","values":[1]},
    "exported_at": {"type":"string","max":40,"pattern":"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$","format":"timestamp"},
    "entries": {"type":"array","max":20000,"items":{"id":{"type":"string","max":36,"pattern":"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$"},"kind":{"type":"enum","values":["movie","tv","game"]},"collection_context":{"type":"enum","values":["manual","steam"]},"title":{"type":"string","max":4096,"pattern":"[^[:space:]]"},"status":{"type":"enum","values":["Wishlist","Backlog","Playing","Completed","Watchlist","Watched","Watching"]},"primary_provider":{"type":"string","max":64,"pattern":"^[a-z0-9][a-z0-9_-]*$"},"primary_external_id":{"type":"string","max":256,"pattern":"[^[:space:]]"},"added_at":{"type":"string","max":40,"pattern":"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$","format":"timestamp"}}},
    "identifiers": {"type":"array","max":20000,"items":{"entry_id":{"type":"string","max":36,"pattern":"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$"},"kind":{"type":"enum","values":["movie","tv","game"]},"collection_context":{"type":"enum","values":["manual","steam"]},"provider":{"type":"string","max":64,"pattern":"^[a-z0-9][a-z0-9_-]*$"},"external_id":{"type":"string","max":256,"pattern":"[^[:space:]]"}}},
    "seasons": {"type":"array","max":20000,"items":{"entry_id":{"type":"string","max":36,"pattern":"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$"},"season_number":{"type":"number","min":0,"max":2147483647},"watched":{"type":"boolean"}}},
    "tmdb": {"type":"array","max":20000,"items":{"entry_id":{"type":"string","max":36,"pattern":"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$"},"kind":{"type":"enum","values":["movie","tv"]},"external_id":{"type":"string","max":9,"pattern":"^[1-9][0-9]{0,8}$"},"original_title":{"type":"string","max":4096,"nullable":true},"release_date":{"type":"string","max":10,"pattern":"^[0-9]{4}-[0-9]{2}-[0-9]{2}$","format":"date","nullable":true},"overview":{"type":"string","max":16000,"nullable":true},"runtime":{"type":"number","min":1,"max":2147483647,"nullable":true},"poster_path":{"type":"string","max":256,"pattern":"^/[A-Za-z0-9_.-]+$","nullable":true},"backdrop_path":{"type":"string","max":256,"pattern":"^/[A-Za-z0-9_.-]+$","nullable":true},"genres":{"type":"array","max":128,"items":{"id":{"type":"number","min":1,"max":2147483647},"name":{"type":"string","max":256,"pattern":"[^[:space:]]"}}}}},
    "tmdb_seasons": {"type":"array","max":20000,"items":{"entry_id":{"type":"string","max":36,"pattern":"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$"},"season_number":{"type":"number","min":0,"max":2147483647},"name":{"type":"string","max":4096,"nullable":true},"poster_path":{"type":"string","max":256,"pattern":"^/[A-Za-z0-9_.-]+$","nullable":true},"episode_count":{"type":"number","min":0,"max":2147483647,"nullable":true}}},
    "igdb": {"type":"array","max":20000,"items":{"igdb_id":{"type":"number","min":1,"max":999999999999999},"observed_at":{"type":"string","max":40,"pattern":"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$","format":"timestamp"},"metadata":{"id":{"type":"number","min":1,"max":999999999999999},"title":{"type":"string","max":300,"pattern":"[^[:space:]]"},"releasedAt":{"type":"string","max":10,"pattern":"^[0-9]{4}-[0-9]{2}-[0-9]{2}$","format":"date","nullable":true},"cover":{"type":"string","max":64,"pattern":"^[A-Za-z0-9_]+$","nullable":true},"artwork":{"type":"string","max":64,"pattern":"^[A-Za-z0-9_]+$","nullable":true},"overview":{"type":"string","max":8000,"nullable":true},"genres":{"type":"array","max":64,"items":{"type":"string","max":120,"pattern":"[^[:space:]]"}},"platforms":{"type":"array","max":64,"items":{"type":"string","max":120,"pattern":"[^[:space:]]"}},"externalGames":{"type":"array","max":256,"items":{"sourceId":{"type":"number","min":1,"max":9007199254740991},"uid":{"type":"string","max":160,"pattern":"[^[:space:]]"}}}}}},
    "ownership": {"type":"array","max":20000,"items":{"entry_id":{"type":"string","max":36,"pattern":"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$"},"platform":{"type":"enum","values":["steam"]},"platform_game_id":{"type":"string","max":10,"pattern":"^[1-9][0-9]{0,9}$"},"first_imported_at":{"type":"string","max":40,"pattern":"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$","format":"timestamp"},"last_synced_at":{"type":"string","max":40,"pattern":"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$","format":"timestamp"}}},
    "steam_statuses": {"type":"array","max":20000,"items":{"app_id":{"type":"number","min":1,"max":4294967295},"status":{"type":"enum","values":["Wishlist","Backlog","Playing","Completed"]}}}
  }'::jsonb;
$$;

create function vault_private.backup_shape(value jsonb, rule jsonb, location text)
returns void language plpgsql set search_path = '' as $$
declare
  item record;
  kind text := rule->>'type';
  content text;
begin
  if value = 'null' and rule->'nullable' = 'true' then return; end if;
  if kind is null and jsonb_typeof(value) = 'object'
    and not exists (select 1 from jsonb_object_keys(value) as key where not rule ? key)
    and value ?& array(select jsonb_object_keys(rule)) then
    for item in select key, val from jsonb_each(rule) as f(key,val) loop
      perform vault_private.backup_shape(value->item.key, item.val, location || '.' || item.key);
    end loop;
    return;
  elsif kind = 'array' and jsonb_typeof(value) = 'array' then
    if jsonb_array_length(value) <= (rule->>'max')::int then
      for item in select val, n from jsonb_array_elements(value) with ordinality as a(val,n) loop
        perform vault_private.backup_shape(item.val, rule->'items', location || '[' || item.n || ']');
      end loop;
      return;
    end if;
  elsif kind = 'enum' and rule->'values' @> jsonb_build_array(value) then
    return;
  elsif kind = 'string' and jsonb_typeof(value) = 'string' then
    content := value #>> '{}';
    if length(content) <= (rule->>'max')::int and (not rule ? 'pattern' or content ~ (rule->>'pattern')) then
      begin
        if rule->>'format' = 'date' then perform content::date; end if;
        if rule->>'format' = 'timestamp' then perform content::timestamptz; end if;
        return;
      exception when data_exception then null;
      end;
    end if;
  elsif kind = 'number' and jsonb_typeof(value) = 'number' then
    content := value #>> '{}';
    if content::numeric = trunc(content::numeric)
      and content::numeric between (rule->>'min')::numeric and (rule->>'max')::numeric then return; end if;
  elsif kind = 'boolean' and jsonb_typeof(value) = 'boolean' then
    return;
  end if;
  raise exception 'Invalid backup field: %', location using errcode = '22023';
end;
$$;

-- Explicit projections, ordered within each array, in one MVCC snapshot.
create function vault_private.backup_snapshot(extra_igdb jsonb default '[]') returns jsonb
language sql stable set search_path = '' set timezone = 'UTC' as $$
with entries as (
  select id,kind,collection_context,title,status,primary_provider,primary_external_id,added_at
  from public.collection_entries
  where collection_context in ('manual','steam')
    and lower(primary_provider) not in ('xbox','xbl','playstation','psn')
), identifiers as (
  select x.entry_id,x.kind,x.collection_context,x.provider,x.external_id
  from public.external_identifiers x join entries e on x.entry_id=e.id
  where lower(x.provider) not in ('xbox','xbl','playstation','psn')
), seasons as (
  select s.entry_id,s.season_number,s.watched from public.season_progress s join entries e on s.entry_id=e.id
), tmdb as (
  select m.entry_id,m.kind,m.external_id,m.original_title,m.release_date,m.overview,m.runtime,m.poster_path,m.backdrop_path,
    (select coalesce(jsonb_agg(jsonb_build_object('id',g->'id','name',g->'name') order by n),'[]')
       from jsonb_array_elements(m.genres) with ordinality as j(g,n)) as genres
  from public.tmdb_metadata m join entries e on m.entry_id=e.id
), tmdb_seasons as (
  select s.entry_id,s.season_number,s.name,s.poster_path,s.episode_count
  from public.tmdb_seasons s join tmdb m on s.entry_id=m.entry_id
), igdb as (
  select m.igdb_id,m.observed_at,jsonb_build_object(
    'id',m.metadata->'id','title',m.metadata->'title','releasedAt',m.metadata->'releasedAt',
    'cover',m.metadata->'cover','artwork',m.metadata->'artwork','overview',m.metadata->'overview',
    'genres',m.metadata->'genres','platforms',m.metadata->'platforms','externalGames',(
      select coalesce(jsonb_agg(jsonb_build_object('sourceId',g->'sourceId','uid',g->'uid') order by n),'[]')
      from jsonb_array_elements(m.metadata->'externalGames') with ordinality as j(g,n)
    )
  ) as metadata
  from public.igdb_metadata m
  where exists (select 1 from identifiers x where x.kind='game' and x.provider='igdb' and x.external_id=m.igdb_id::text)
     or m.igdb_id in (select (i->>'igdb_id')::bigint from jsonb_array_elements(extra_igdb) a(i))
), ownership as (
  select o.entry_id,o.platform,o.platform_game_id,o.first_imported_at,o.last_synced_at
  from public.platform_ownership o join entries e on o.entry_id=e.id where o.platform='steam'
), steam_statuses as (
  select app_id,status from public.steam_library where status <> 'Unassigned'
)
select jsonb_build_object(
  'format','vault-archive','version',1,
  'entries', (select coalesce(jsonb_agg(e order by id),'[]') from entries e),
  'identifiers',(select coalesce(jsonb_agg(x order by kind,collection_context,provider,external_id),'[]') from identifiers x),
  'seasons',(select coalesce(jsonb_agg(s order by entry_id,season_number),'[]') from seasons s),
  'tmdb',(select coalesce(jsonb_agg(m order by entry_id),'[]') from tmdb m),
  'tmdb_seasons',(select coalesce(jsonb_agg(s order by entry_id,season_number),'[]') from tmdb_seasons s),
  'igdb',(select coalesce(jsonb_agg(m order by igdb_id),'[]') from igdb m),
  'ownership',(select coalesce(jsonb_agg(o order by platform,platform_game_id),'[]') from ownership o),
  'steam_statuses',(select coalesce(jsonb_agg(s order by app_id),'[]') from steam_statuses s)
);
$$;

create function vault_private.backup_key(item jsonb, variadic fields text[]) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_agg(item->field order by n) from unnest(fields) with ordinality as f(field,n);
$$;

create function vault_private.backup_keys() returns table(bucket text, fields text[])
language sql immutable set search_path = '' as $$
  values ('entries',array['kind','collection_context','primary_provider','primary_external_id']),
    ('identifiers',array['kind','collection_context','provider','external_id']),
    ('seasons',array['entry_id','season_number']), ('tmdb',array['entry_id']),
    ('tmdb_seasons',array['entry_id','season_number']), ('igdb',array['igdb_id']),
    ('ownership',array['platform','platform_game_id']), ('steam_statuses',array['app_id']);
$$;

create function vault_private.backup_validate(payload jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  if payload is null or octet_length(payload::text) > 8388608 then
    raise exception 'Backup exceeds the 8 MiB limit or is missing.' using errcode='22023';
  end if;
  perform vault_private.backup_shape(payload, vault_private.backup_schema(), 'backup');
  if exists (
    select 1 from vault_private.backup_keys() k
    cross join lateral jsonb_array_elements(payload->k.bucket) a(item)
    group by k.bucket,vault_private.backup_key(item,variadic k.fields) having count(*) > 1
  ) or exists (
    select 1 from jsonb_array_elements(payload->'entries') a(e) group by e->'id' having count(*) > 1
  ) then raise exception 'Duplicate backup identity.' using errcode='22023'; end if;

  if exists (
    with e as (select * from jsonb_populate_recordset(null::public.collection_entries,payload->'entries')),
    x as (select * from jsonb_populate_recordset(null::public.external_identifiers,payload->'identifiers')),
    m as (select * from jsonb_populate_recordset(null::public.tmdb_metadata,payload->'tmdb'))
    select 1 from e where
      not ((kind='movie' and status in ('Watchlist','Watched'))
        or (kind='tv' and status in ('Watchlist','Watching','Completed'))
        or (kind='game' and status in ('Wishlist','Backlog','Playing','Completed')))
      or (kind <> 'game' and collection_context <> 'manual')
      or not exists (select 1 from x where (x.entry_id,x.kind,x.collection_context,x.provider,x.external_id)=
          (e.id,e.kind,e.collection_context,e.primary_provider,e.primary_external_id))
    union all
    select 1 from x where
      (provider in ('xbox','xbl','playstation','psn'))
      or (provider='steam' and (collection_context<>'steam' or kind<>'game'
          or case when external_id ~ '^[1-9][0-9]{0,9}$' then external_id::bigint > 4294967295 else true end))
      or (provider='igdb' and (kind<>'game' or external_id !~ '^[1-9][0-9]{0,14}$'))
      or (provider='tmdb' and (kind='game' or external_id !~ '^[1-9][0-9]{0,8}$'))
      or not exists (select 1 from e where (e.id,e.kind,e.collection_context)=(x.entry_id,x.kind,x.collection_context))
    union all
    select 1 from m where not exists (select 1 from x where (x.entry_id,x.kind,x.provider,x.external_id)=
      (m.entry_id,m.kind,'tmdb',m.external_id))
    union all
    select 1 from jsonb_populate_recordset(null::public.season_progress,payload->'seasons') s
      where not exists (select 1 from e where e.id=s.entry_id and e.kind='tv')
    union all
    select 1 from jsonb_populate_recordset(null::public.tmdb_seasons,payload->'tmdb_seasons') s
      where not exists (select 1 from m where m.entry_id=s.entry_id and m.kind='tv')
    union all
    select 1 from jsonb_populate_recordset(null::public.platform_ownership,payload->'ownership') o
      where o.last_synced_at < o.first_imported_at or not exists (
        select 1 from x where (x.entry_id,x.kind,x.collection_context,x.provider,x.external_id)=
          (o.entry_id,'game',o.platform,o.platform,o.platform_game_id))
    union all
    select 1 from jsonb_populate_recordset(null::public.igdb_metadata,payload->'igdb') i
      where i.metadata->'id' <> to_jsonb(i.igdb_id)
        or not exists (select 1 from x where x.kind='game' and x.provider='igdb' and x.external_id=i.igdb_id::text)
  ) then raise exception 'Invalid backup status, context or relationship.' using errcode='22023'; end if;
end;
$$;

-- Match only canonical identities within the same collection context.
create function vault_private.backup_plan(payload jsonb) returns jsonb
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

  for bucket in select * from vault_private.backup_keys() loop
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

create function public.export_vault_backup() returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  snapshot jsonb;
begin
  if public.is_vault_owner() is not true then
    raise exception 'Owner access required.' using errcode='42501';
  end if;
  perform set_config('response.headers', '[{"Cache-Control":"no-store"}]', true);
  snapshot := vault_private.backup_snapshot() || jsonb_build_object('exported_at',statement_timestamp());
  perform vault_private.backup_validate(snapshot);
  return snapshot;
end;
$$;

create function public.preview_vault_restore(p_backup jsonb) returns jsonb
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

create function public.apply_vault_restore(p_backup jsonb, p_revision text) returns jsonb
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
  return preview;
end;
$$;

revoke all on function vault_private.backup_schema(), vault_private.backup_shape(jsonb,jsonb,text),
  vault_private.backup_snapshot(jsonb), vault_private.backup_key(jsonb,text[]), vault_private.backup_keys(),
  vault_private.backup_validate(jsonb), vault_private.backup_plan(jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.export_vault_backup(), public.preview_vault_restore(jsonb),
  public.apply_vault_restore(jsonb,text) from public, anon, authenticated, service_role;
grant execute on function public.export_vault_backup(), public.preview_vault_restore(jsonb),
  public.apply_vault_restore(jsonb,text) to authenticated;
commit;
