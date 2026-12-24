begin;

create table vault_oracle.runs (
  id uuid primary key,
  fingerprint text unique not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  total integer not null check (total between 1 and 50000),
  batch_count integer generated always as ((total+99)/100) stored,
  processed integer not null default 0 check (processed between 0 and total),
  remaining integer generated always as (total-processed) stored,
  state text not null default 'planning' check (state in
    ('planning','ready','running','interrupted','finalizing','completed','failed','review')),
  reason text check (reason ~ '^[a-z-]{1,40}$'),
  review_count integer not null default 0 check (review_count between 0 and total-processed),
  executions integer not null default 0 check (executions between processed and execution_limit),
  retries integer not null default 0 check (retries between 0 and retry_limit),
  execution_limit integer not null check (execution_limit between 1 and total+10),
  retry_limit integer not null check (retry_limit between 1 and 10),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check (state not in ('finalizing','completed') or processed=total)
);

-- A reservation is not ownership. Only a fresh insert in the linking
-- transaction may fill linked_id. A pre-existing UUID is never adopted.
create table vault_oracle.run_slots (
  run_id uuid not null references vault_oracle.runs,
  position integer not null check (position between 0 and 499),
  expected_id uuid unique not null,
  linked_id uuid unique references vault_oracle.batches,
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  primary key (run_id,position),
  check (linked_id=expected_id)
);

create table vault_oracle.run_history (
  seq bigint generated always as identity primary key,
  run_id uuid not null references vault_oracle.runs,
  at timestamptz not null default clock_timestamp(),
  state text not null,
  reason text,
  processed integer not null,
  executions integer not null,
  retries integer not null
);
create index oracle_run_history on vault_oracle.run_history(run_id,seq);
alter table vault_oracle.runs enable row level security;
alter table vault_oracle.run_slots enable row level security;
alter table vault_oracle.run_history enable row level security;
revoke all on vault_oracle.runs,vault_oracle.run_slots,vault_oracle.run_history
  from public,anon,authenticated,service_role;
grant select,insert(id,fingerprint,total,execution_limit,retry_limit),
  update(state,reason,review_count,updated_at) on vault_oracle.runs to vault_oracle_writer;
grant select,insert(run_id,position,expected_id,digest),update(linked_id)
  on vault_oracle.run_slots to vault_oracle_writer;
grant select on vault_oracle.run_history to vault_oracle_writer;
create policy run_catalog on vault_oracle.runs to vault_oracle_writer using (true);
create policy run_plan on vault_oracle.run_slots for select to vault_oracle_writer using (true);
create policy reserve_slot on vault_oracle.run_slots for insert to vault_oracle_writer
  with check (linked_id is null);
create policy fill_slot on vault_oracle.run_slots for update to vault_oracle_writer
  using (linked_id is null) with check (linked_id is not null);
create policy run_log on vault_oracle.run_history for select to vault_oracle_writer using (true);

-- Owner view deliberately exposes metadata, not manifests, holders or history.
create view vault_oracle.batch_catalog with (security_barrier=true) as
  select id,state,processed,attempts,reason,lease_until,jsonb_array_length(items) as size
  from vault_oracle.batches;
revoke all on vault_oracle.batch_catalog from public,anon,authenticated,service_role;
grant select on vault_oracle.batch_catalog to vault_oracle_writer;

create function vault_oracle.audit_run() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' or (old.state,old.reason,old.retries) is distinct from
      (new.state,new.reason,new.retries) then
    insert into vault_oracle.run_history(run_id,state,reason,processed,executions,retries)
      values(new.id,new.state,new.reason,new.processed,new.executions,new.retries);
  end if;
  return new;
end $$;
create trigger audit_run after insert or update on vault_oracle.runs
  for each row execute function vault_oracle.audit_run();

-- The Phase 10 claim, reservation, data checkpoint and operator clearance
-- all pass through this fence, including direct calls by batch ID.
create function vault_oracle.coordinate_batch() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  s vault_oracle.run_slots;
  r vault_oracle.runs;
  delta integer := new.processed-old.processed;
  charge integer := (new.attempts>old.attempts)::integer;
  retry integer := (charge=1 and old.attempts=1)::integer;
  exhausted text;
begin
  select * into s from vault_oracle.run_slots where expected_id=new.id;
  if not found then
    -- A new standalone UUID must not replay the blocked frontier of a run.
    -- Compare only the current slot, not every historical manifest.
    if new.state='running' and new.holder is distinct from old.holder and exists (
      select from vault_oracle.runs x
      join vault_oracle.run_slots p on p.run_id=x.id and p.position=x.processed/100
      join vault_oracle.batches b on b.id=p.linked_id
      where x.state not in ('planning','completed') and b.items=new.items
    ) then raise exception 'run-owned-manifest'; end if;
    return new;
  end if;
  select * into strict r from vault_oracle.runs where id=s.run_id for update;
  if s.linked_id is null or r.processed<>100*s.position+old.processed
    or delta not between 0 and 1 or old.state='completed'
    or r.state in ('planning','failed','completed','finalizing')
    or (r.state='review' and not (old.state='review' and new.state='interrupted'
       and new.reason='rollback-confirmed' and r.reason='commit-unknown')) then
    raise exception 'run-fenced';
  end if;
  if old.state='running' and new.holder is distinct from old.holder and new.state='running' then
    insert into vault_oracle.run_history(run_id,state,reason,processed,executions,retries)
      values(r.id,'interrupted','lease-expired',r.processed,r.executions,r.retries);
  end if;
  if r.executions+charge=r.execution_limit then exhausted:='execution-limit';
  elsif r.retries+retry=r.retry_limit then exhausted:='retry-limit'; end if;

  -- Let the last paid attempt settle (including reconciliation), never
  -- admit another. An uncertain outcome takes priority over exhaustion.
  if exhausted is not null and charge=0 and new.state not in ('review','completed','failed')
     and (delta=1 or new.reason is not null) then
    new.state:='failed';
    new.reason:=exhausted;
    new.holder:=null;
    new.lease_until:=null;
    new.history:=new.history || jsonb_build_array(jsonb_build_object(
      'event','failed','reason',exhausted,'at',clock_timestamp(),'processed',new.processed));
  end if;
  update vault_oracle.runs set
    processed=processed+delta, executions=executions+charge,retries=retries+retry,
    updated_at=clock_timestamp(),review_count=(new.state='review')::integer,
    state=case when new.state<>'completed' then new.state
      when processed+delta=total then 'finalizing'
      when exhausted is not null then 'failed' else 'interrupted' end,
    reason=case when new.state='completed' and processed+delta<total
      then coalesce(exhausted,'batch-boundary') else new.reason end
    where id=r.id;
  return new;
end $$;
create trigger coordinate_batch before update on vault_oracle.batches
  for each row execute function vault_oracle.coordinate_batch();
revoke all on function vault_oracle.audit_run(),vault_oracle.coordinate_batch()
  from public,anon,authenticated,service_role,vault_oracle_writer;
commit;
