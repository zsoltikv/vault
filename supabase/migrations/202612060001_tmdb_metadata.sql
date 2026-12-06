begin;
create table public.tmdb_metadata (
  entry_id uuid primary key,
  kind public.media_kind not null check (kind in ('movie','tv')),
  provider text generated always as ('tmdb'::text) stored,
  external_id text not null check (external_id ~ '^[1-9][0-9]{0,8}$'),
  original_title text, release_date date, overview text, runtime integer check (runtime > 0),
  poster_path text, backdrop_path text,
  genres jsonb not null default '[]' check(jsonb_typeof(genres)='array'),
  unique(entry_id,kind),
  foreign key(entry_id,kind,provider,external_id) references public.external_identifiers(entry_id,kind,provider,external_id) on delete cascade
);
create table public.tmdb_seasons (
  entry_id uuid not null,
  kind public.media_kind generated always as ('tv'::public.media_kind) stored,
  season_number integer not null check(season_number>=0),
  name text, poster_path text, episode_count integer check(episode_count>=0),
  primary key(entry_id,season_number),
  foreign key(entry_id,kind) references public.tmdb_metadata(entry_id,kind) on delete cascade
);
alter table public.tmdb_metadata enable row level security;
alter table public.tmdb_seasons enable row level security;
revoke all on public.tmdb_metadata,public.tmdb_seasons from public,anon,authenticated;
grant select,insert,update,delete on public.tmdb_metadata,public.tmdb_seasons to authenticated;
create policy owner_only on public.tmdb_metadata to authenticated using ((select public.is_vault_owner())) with check ((select public.is_vault_owner()));
create policy owner_only on public.tmdb_seasons to authenticated using ((select public.is_vault_owner())) with check ((select public.is_vault_owner()));

-- NULL status requests a refresh of an existing mapping, never a status change.
create function public.save_tmdb_details(p_details jsonb,p_status text) returns uuid
language plpgsql security invoker set search_path='' as $$
declare
  media public.media_kind := (p_details->>'kind')::public.media_kind;
  external text := p_details->>'id';
  entry uuid;
begin
  if p_status is not null then
    entry := public.add_collection_entry(media,p_details->>'title',p_status,'tmdb',external);
  else
    select entry_id into strict entry from public.external_identifiers
      where kind=media and provider='tmdb' and external_id=external;
    update public.collection_entries set title=p_details->>'title' where id=entry;
  end if;
  insert into public.tmdb_metadata(entry_id,kind,external_id,original_title,release_date,overview,runtime,poster_path,backdrop_path,genres)
    values(entry,media,external,p_details->>'originalTitle',(p_details->>'date')::date,p_details->>'overview',(p_details->>'runtime')::integer,
      p_details->>'poster',p_details->>'backdrop',coalesce(p_details->'genres','[]'))
    on conflict(entry_id) do update set original_title=excluded.original_title,release_date=excluded.release_date,
      overview=excluded.overview,runtime=excluded.runtime,poster_path=excluded.poster_path,backdrop_path=excluded.backdrop_path,genres=excluded.genres;
  delete from public.tmdb_seasons where entry_id=entry;
  insert into public.tmdb_seasons(entry_id,season_number,name,poster_path,episode_count)
    select entry,s.number,s.name,s.poster,s."episodeCount" from jsonb_to_recordset(coalesce(p_details->'seasons','[]'))
      as s(number integer,name text,poster text,"episodeCount" integer);
  return entry;
end $$;
revoke all on function public.save_tmdb_details(jsonb,text) from public,anon,authenticated;
grant execute on function public.save_tmdb_details(jsonb,text) to authenticated;
commit;
