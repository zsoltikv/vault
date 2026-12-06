begin;
create schema vault_private;
revoke all on schema vault_private from public, anon, authenticated;
create table vault_private.owner_identity (
  singleton boolean primary key default true check (singleton),
  github_id text not null unique check (github_id ~ '^[1-9][0-9]*$')
);
alter table vault_private.owner_identity enable row level security;
revoke all on vault_private.owner_identity from public, anon, authenticated;

-- Auth writes the user and provider-authenticated identity in one transaction.
-- Defer until both exist; no identity (including an anonymous signup) fails.
create function vault_private.guard_registration() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select from auth.identities i join vault_private.owner_identity o on o.github_id = i.provider_id
    where i.provider = 'github' and i.user_id = new.id
  ) then raise exception 'Registration is closed' using errcode = '42501'; end if;
  return new;
end $$;
revoke all on function vault_private.guard_registration() from public, anon, authenticated;
create constraint trigger vault_owner_registration after insert on auth.users
deferrable initially deferred for each row execute function vault_private.guard_registration();

create function public.is_vault_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from auth.identities i join vault_private.owner_identity o on o.github_id = i.provider_id
    where i.provider = 'github' and i.user_id = (select auth.uid())
  );
$$;
revoke all on function public.is_vault_owner() from public, anon, authenticated;
grant execute on function public.is_vault_owner() to authenticated;

-- One archive belongs to the single provisioned owner. No user-supplied owner ID.
create type public.media_kind as enum ('movie','tv','game');
create table public.collection_entries (
  id uuid primary key default gen_random_uuid(),
  kind public.media_kind not null,
  title text not null check (btrim(title) <> ''),
  status text not null,
  primary_provider text not null,
  primary_external_id text not null,
  added_at timestamptz not null default now(),
  unique (id,kind),
  check ((kind='movie' and status in ('Watchlist','Watched'))
      or (kind='tv' and status in ('Watchlist','Watching','Completed'))
      or (kind='game' and status in ('Wishlist','Backlog','Playing','Completed')))
);
create index collection_recent on public.collection_entries(added_at desc,id);
create table public.external_identifiers (
  kind public.media_kind not null,
  provider text not null check (btrim(provider) <> ''),
  external_id text not null check (btrim(external_id) <> ''),
  entry_id uuid not null,
  primary key (kind,provider,external_id),
  unique (entry_id,kind,provider,external_id),
  foreign key (entry_id,kind) references public.collection_entries(id,kind) on delete cascade
);
-- A title cannot be committed without its canonical ID; aliases share the same namespace.
alter table public.collection_entries add foreign key (id,kind,primary_provider,primary_external_id)
references public.external_identifiers(entry_id,kind,provider,external_id) deferrable initially deferred;

create table public.season_progress (
  entry_id uuid not null,
  kind public.media_kind generated always as ('tv'::public.media_kind) stored,
  season_number integer not null check (season_number >= 0),
  watched boolean not null default false,
  primary key (entry_id,season_number),
  foreign key (entry_id,kind) references public.collection_entries(id,kind) on delete cascade
);
create table public.platform_ownership (
  entry_id uuid not null,
  kind public.media_kind generated always as ('game'::public.media_kind) stored,
  platform text not null,
  platform_game_id text not null,
  first_imported_at timestamptz not null default now(),
  last_synced_at timestamptz not null default now(),
  primary key (platform,platform_game_id),
  foreign key (entry_id,kind,platform,platform_game_id)
    references public.external_identifiers(entry_id,kind,provider,external_id) on delete cascade
);
create index ownership_entry on public.platform_ownership(entry_id);
-- Ownership refreshes cannot accidentally overwrite a manually selected collection status.
do $$
declare rel text;
begin
  foreach rel in array array['collection_entries','external_identifiers','season_progress','platform_ownership'] loop
    execute format('alter table public.%I enable row level security', rel);
    execute format('revoke all on public.%I from public, anon, authenticated', rel);
    execute format('grant select,insert,update,delete on public.%I to authenticated', rel);
    execute format('create policy owner_only on public.%I for all to authenticated using ((select public.is_vault_owner())) with check ((select public.is_vault_owner()))', rel);
  end loop;
end $$;

-- Atomic insertion satisfies the deferred canonical-identity FK through PostgREST.
create function public.add_collection_entry(p_kind public.media_kind, p_title text, p_status text, p_provider text, p_external_id text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare entry uuid;
begin
  insert into public.collection_entries(kind,title,status,primary_provider,primary_external_id)
    values(p_kind,p_title,p_status,p_provider,p_external_id) returning id into entry;
  insert into public.external_identifiers(kind,provider,external_id,entry_id) values(p_kind,p_provider,p_external_id,entry);
  return entry;
end $$;
revoke all on function public.add_collection_entry(public.media_kind,text,text,text,text) from public, anon, authenticated;
grant execute on function public.add_collection_entry(public.media_kind,text,text,text,text) to authenticated;
commit;
