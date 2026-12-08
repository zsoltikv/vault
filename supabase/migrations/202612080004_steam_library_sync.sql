begin;

alter table public.steam_library add column icon_url text
  constraint steam_library_icon_for_app check (icon_url ~
    ('^https://cdn[.]cloudflare[.]steamstatic[.]com/steamcommunity/public/images/apps/'
      || app_id || '/[a-fA-F0-9]{40}[.]jpg$'));
grant insert (icon_url), update (icon_url) on public.steam_library to service_role;

create function public.steam_library_sync(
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
    or jsonb_typeof(p_batch) is distinct from 'array' or octet_length(p_batch::text) > 1600000 then
    raise exception 'Invalid sync batch' using errcode = '22023';
  end if;
  if next_checkpoint ? 'snapshot' and
      (next_checkpoint->>'snapshot' <> p_snapshot or (next_checkpoint->>'total')::integer <> p_total) then
    update public.steam_sync_runs set checkpoint = next_checkpoint,
      state = 'partial', updated_at = observed, finished_at = observed, result_code = 'snapshot_changed'
      where id = run.id;
    return '{"state":"snapshot_changed"}';
  end if;

  processed := (next_checkpoint->>'processed')::integer + jsonb_array_length(p_batch);
  if jsonb_array_length(p_batch) not between 1 and 10 or processed > p_total then
    raise exception 'Invalid sync progress' using errcode = '22023';
  end if;
  cursor_id := p_cursor;
  for item in select * from jsonb_to_recordset(p_batch) as batch(
    app_id bigint, title text, icon_url text, igdb_id bigint, mapping text, metadata jsonb
  ) order by app_id loop
    if item.app_id is null or item.app_id <= cursor_id or item.app_id > 4294967295
      or item.mapping is null or item.mapping not in ('matched','missing','ambiguous')
      or ((item.mapping = 'matched') <> (item.igdb_id is not null))
      or ((item.mapping = 'matched') <> (item.metadata is not null))
      or (item.igdb_id is not null and (item.metadata->'id' = to_jsonb(item.igdb_id)) is not true)
      or length(item.title) > 4096 then
      raise exception 'Invalid sync entry' using errcode = '22023';
    end if;
    cursor_id := item.app_id;
    if item.igdb_id is not null and not exists (
      select 1 from public.igdb_metadata where igdb_id = item.igdb_id
    ) then
      perform public.save_igdb_metadata(item.igdb_id, item.metadata,
        (run.checkpoint->>'leaseUntil')::timestamptz - interval '90 seconds');
    end if;
    insert into public.steam_library as existing
      (app_id, steam_id, title, icon_url, igdb_id, igdb_mapping, first_seen_at, last_seen_at)
      values (item.app_id, p_steam_id, item.title, item.icon_url, item.igdb_id,
        item.mapping, observed, observed)
    on conflict (app_id) do update set
      title = coalesce(excluded.title, existing.title),
      icon_url = coalesce(excluded.icon_url, existing.icon_url),
      igdb_id = coalesce(excluded.igdb_id, existing.igdb_id),
      igdb_mapping = case when excluded.igdb_id is null and existing.igdb_id is not null
        then existing.igdb_mapping else excluded.igdb_mapping end,
      last_seen_at = excluded.last_seen_at,
      removed_at = null
    where existing.steam_id = p_steam_id and existing.last_seen_at <= observed;
    if not found then
      raise exception 'Stale library observation' using errcode = '40001';
    end if;
  end loop;

  finished := processed = p_total;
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
revoke all on function public.steam_library_sync(text,text,uuid,uuid,bigint,text,integer,jsonb)
  from public, anon, authenticated;
grant execute on function public.steam_library_sync(text,text,uuid,uuid,bigint,text,integer,jsonb)
  to service_role;

commit;
