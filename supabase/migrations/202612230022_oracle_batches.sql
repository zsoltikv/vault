begin;

-- One bounded, ordered manifest. A cursor represents a contiguous prefix:
-- an unsuccessful observation never lets a later one overtake it.
create table vault_oracle.batches (
  id uuid primary key,
  items jsonb not null check (jsonb_typeof(items)='array'
    and jsonb_array_length(items) between 1 and 100
    and octet_length(items::text) <= 4194304),
  processed integer not null default 0 check (processed between 0 and jsonb_array_length(items)),
  state text not null default 'pending'
    check (state in ('pending','running','interrupted','completed','failed','review')),
  attempts integer not null default 0 check (attempts between 0 and 2),
  holder uuid,
  lease_until timestamptz,
  reason text check (reason ~ '^[a-z-]{1,40}$'),
  history jsonb not null default '[]' check (jsonb_typeof(history)='array'),
  created_at timestamptz not null default clock_timestamp(),
  check ((state='running') = (holder is not null)),
  check ((state='running') = (lease_until is not null)),
  check ((state='completed') = (processed=jsonb_array_length(items))),
  check (state <> 'completed' or (attempts=0 and reason is null)),
  check (state not in ('failed','review') or reason is not null)
);

-- Across batches as well as within a batch. An orphan is recovered by its
-- own id, never silently replaced by another run.
create unique index oracle_one_running_batch on vault_oracle.batches ((true))
  where state='running';

alter table vault_oracle.batches enable row level security;
revoke all on vault_oracle.batches from public, anon, authenticated, service_role;
grant select, insert (id,items),
  update (processed,state,attempts,holder,lease_until,reason,history)
  on vault_oracle.batches to vault_oracle_writer;
create policy oracle_batch_scope on vault_oracle.batches
  for all to vault_oracle_writer
  using (id::text=current_setting('vault_oracle.batch_id',true))
  with check (id::text=current_setting('vault_oracle.batch_id',true));

commit;
