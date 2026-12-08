begin;

-- Keep the existing default for film/TV and manual inserts through the current RPC.
alter table public.collection_entries
  add column collection_context text not null default 'manual';
alter table public.external_identifiers
  add column collection_context text not null default 'manual';

-- Never guess how to split a legacy entry whose status was shared by providers.
do $$
begin
  if exists (
    select entry_id from public.external_identifiers
    where kind = 'game' and provider in ('steam', 'xbox')
    group by entry_id having count(distinct provider) > 1
  ) then
    raise exception 'Mixed Steam/Xbox entries require owner-approved reconciliation before migration';
  end if;
end $$;

update public.collection_entries e
set collection_context = x.provider
from (
  select distinct entry_id, provider from public.external_identifiers
  where kind = 'game' and provider in ('steam', 'xbox')
) x
where e.id = x.entry_id;

update public.external_identifiers x
set collection_context = e.collection_context
from public.collection_entries e
where x.entry_id = e.id and e.collection_context <> 'manual';
set constraints all immediate;

alter table public.collection_entries
  add constraint collection_context_by_kind check (
    collection_context = 'manual'
    or (kind = 'game' and collection_context in ('steam', 'xbox'))
  ),
  add unique (id, kind, collection_context);

-- Preserve the existing entry-qualified keys used by canonical identity and
-- TMDB metadata. Scope only the duplicate-prevention key to the context.
alter table public.external_identifiers
  drop constraint external_identifiers_pkey,
  add primary key (kind, collection_context, provider, external_id),
  add foreign key (entry_id, kind, collection_context)
    references public.collection_entries (id, kind, collection_context) on delete cascade,
  add constraint game_identifier_platform_context check (
    kind <> 'game' or provider not in ('steam', 'xbox') or provider = collection_context
  );

alter table public.platform_ownership
  add foreign key (entry_id, kind, platform)
    references public.collection_entries (id, kind, collection_context) on delete cascade,
  add constraint supported_ownership_platform check (platform in ('steam', 'xbox'));

commit;
