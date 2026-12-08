begin;

-- Catalog metadata is not ownership, a collection entry, or a status.
create table public.igdb_metadata (
  igdb_id bigint primary key check (igdb_id between 1 and 999999999999999),
  metadata jsonb not null check (
    jsonb_typeof(metadata) = 'object'
    and (metadata->'id' = to_jsonb(igdb_id)) is true
    and jsonb_typeof(metadata->'title') is not distinct from 'string'
    and length(btrim(metadata->>'title')) between 1 and 300
    and octet_length(metadata::text) <= 160000
  ),
  observed_at timestamptz not null
);
alter table public.igdb_metadata enable row level security;
revoke all on public.igdb_metadata from public, anon, authenticated, service_role;
grant select on public.igdb_metadata to authenticated;
grant select, insert, update on public.igdb_metadata to service_role;
create policy owner_read on public.igdb_metadata for select to authenticated
  using ((select public.is_vault_owner()));

-- Only the owner-verified Edge Function writes provider-sourced metadata.
-- A slow older refresh cannot overwrite a newer successful observation.
create function public.save_igdb_metadata(p_id bigint, p_metadata jsonb, p_observed_at timestamptz)
returns void language sql security invoker set search_path = '' as $$
  insert into public.igdb_metadata as current (igdb_id, metadata, observed_at)
  values (p_id, p_metadata, p_observed_at)
  on conflict (igdb_id) do update
    set metadata = excluded.metadata, observed_at = excluded.observed_at
    where current.observed_at < excluded.observed_at;
$$;
revoke all on function public.save_igdb_metadata(bigint,jsonb,timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.save_igdb_metadata(bigint,jsonb,timestamptz) to service_role;

commit;
