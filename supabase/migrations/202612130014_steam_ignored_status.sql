begin;

alter table public.steam_library
  drop constraint steam_library_status_check,
  add constraint steam_library_status_check
    check (status in ('Unassigned', 'Wishlist', 'Backlog', 'Playing', 'Completed', 'Ignored'));

-- Both backup versions use this shared Steam status rule. Leave all other
-- fields, the restore planner, and the RPC permissions unchanged.
alter function vault_private.backup_schema() rename to backup_schema_before_steam_ignored;

create function vault_private.backup_schema() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_insert(
    vault_private.backup_schema_before_steam_ignored(),
    '{steam_statuses,items,status,values,-1}',
    '"Ignored"'::jsonb,
    true
  );
$$;

revoke all on function vault_private.backup_schema()
  from public, anon, authenticated, service_role;

commit;
