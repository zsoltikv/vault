begin;

-- One connected Steam account for the existing single-owner vault.
create table public.steam_profile (
  steam_id text primary key check (steam_id ~ '^[1-9][0-9]{16}$'),
  singleton boolean not null default true unique check (singleton),
  display_name text,
  avatar_url text,
  profile_url text,
  observed_at timestamptz not null
);

-- GetOwnedGames membership includes eligible free games; it is not purchase evidence.
-- Never use an IGDB ID as the library key or attach a collection entry to this row.
create table public.steam_library (
  app_id bigint primary key check (app_id between 1 and 4294967295),
  steam_id text not null references public.steam_profile (steam_id),
  title text check (btrim(title) <> ''),
  igdb_id bigint references public.igdb_metadata (igdb_id),
  igdb_mapping text not null default 'unresolved'
    check (igdb_mapping in ('unresolved', 'missing', 'ambiguous', 'matched')),
  check ((igdb_mapping = 'matched') = (igdb_id is not null)),
  status text not null default 'Unassigned'
    check (status in ('Unassigned', 'Wishlist', 'Backlog', 'Playing', 'Completed')),
  total_minutes integer check (total_minutes >= 0),
  recent_minutes integer check (recent_minutes >= 0),
  windows_minutes integer check (windows_minutes >= 0),
  linux_minutes integer check (linux_minutes >= 0),
  macos_minutes integer check (macos_minutes >= 0),
  deck_minutes integer check (deck_minutes >= 0),
  last_played_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  removed_at timestamptz,
  check (first_seen_at <= last_seen_at),
  check (removed_at >= last_seen_at)
);
create index steam_library_profile on public.steam_library (steam_id);
create index steam_library_igdb on public.steam_library (igdb_id) where igdb_id is not null;

-- A definition key may be known before descriptive metadata or rarity is available.
create table public.steam_achievement_definitions (
  app_id bigint not null references public.steam_library (app_id),
  achievement_key text not null check (length(btrim(achievement_key)) between 1 and 255),
  name text,
  description text,
  icon_url text,
  locked_icon_url text,
  definition_observed_at timestamptz,
  global_percent numeric check (global_percent between 0 and 100),
  rarity_observed_at timestamptz,
  primary key (app_id, achievement_key)
);

-- No row means unobserved, not locked. An unlock may omit its timestamp.
create table public.steam_achievement_progress (
  app_id bigint not null,
  achievement_key text not null,
  unlocked boolean not null,
  unlocked_at timestamptz check (unlocked_at is null or unlocked),
  observed_at timestamptz not null,
  primary key (app_id, achievement_key),
  foreign key (app_id, achievement_key)
    references public.steam_achievement_definitions (app_id, achievement_key)
);

-- Only observed numeric values get rows, including explicit zeroes.
create table public.steam_player_stats (
  app_id bigint not null references public.steam_library (app_id),
  stat_key text not null check (length(btrim(stat_key)) between 1 and 255),
  value numeric not null check (value > '-Infinity'::numeric and value < 'Infinity'::numeric),
  observed_at timestamptz not null,
  primary key (app_id, stat_key)
);

create table public.steam_sync_runs (
  id uuid primary key default gen_random_uuid(),
  steam_id text not null references public.steam_profile (steam_id),
  state text not null default 'running' check (state in ('running', 'succeeded', 'partial', 'failed')),
  checkpoint jsonb check (jsonb_typeof(checkpoint) = 'object' and octet_length(checkpoint::text) <= 8192),
  result_code text check (result_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  check (updated_at >= started_at),
  check ((state = 'running') = (finished_at is null)),
  check (finished_at >= updated_at)
);
create unique index steam_one_running_sync on public.steam_sync_runs (steam_id)
  where state = 'running';
create index steam_sync_history on public.steam_sync_runs (steam_id, started_at desc, id);

do $$
declare rel text;
begin
  foreach rel in array array['steam_profile', 'steam_library', 'steam_achievement_definitions',
    'steam_achievement_progress', 'steam_player_stats', 'steam_sync_runs'] loop
    execute format('alter table public.%I enable row level security', rel);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', rel);
    execute format('grant select on public.%I to authenticated, service_role', rel);
    execute format('create policy owner_read on public.%I for select to authenticated using ((select public.is_vault_owner()))', rel);
  end loop;
end $$;

-- Only the owner can change status. Even service-role upserts cannot write it.
grant update (status) on public.steam_library to authenticated;
create policy owner_status on public.steam_library for update to authenticated
  using ((select public.is_vault_owner())) with check ((select public.is_vault_owner()));

-- Sync can write observations, but cannot delete rows or rewrite stable keys.
grant insert on public.steam_profile, public.steam_achievement_definitions,
  public.steam_achievement_progress, public.steam_player_stats, public.steam_sync_runs to service_role;
grant update (display_name, avatar_url, profile_url, observed_at)
  on public.steam_profile to service_role;
grant insert (app_id, steam_id, title, igdb_id, igdb_mapping, total_minutes, recent_minutes,
  windows_minutes, linux_minutes, macos_minutes, deck_minutes, last_played_at,
  first_seen_at, last_seen_at, removed_at),
  update (title, igdb_id, igdb_mapping, total_minutes, recent_minutes, windows_minutes,
  linux_minutes, macos_minutes, deck_minutes, last_played_at, last_seen_at, removed_at)
  on public.steam_library to service_role;
grant update (name, description, icon_url, locked_icon_url, definition_observed_at,
  global_percent, rarity_observed_at) on public.steam_achievement_definitions to service_role;
grant update (unlocked, unlocked_at, observed_at) on public.steam_achievement_progress to service_role;
grant update (value, observed_at) on public.steam_player_stats to service_role;
grant update (state, checkpoint, result_code, updated_at, finished_at)
  on public.steam_sync_runs to service_role;

commit;
