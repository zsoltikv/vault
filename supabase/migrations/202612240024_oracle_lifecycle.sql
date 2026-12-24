begin;
create role vault_oracle_operator nologin noinherit;
grant usage on schema vault_oracle to vault_oracle_operator;

-- One durable admission counter across runs AND standalone manifests.
-- Existing data is counted, never evicted, even on an oversized upgrade.
create table vault_oracle.capacity (
  singleton boolean primary key default true check(singleton),
  manifest_bytes bigint not null check(manifest_bytes>=0),
  manifest_limit bigint not null check(manifest_limit between 4194304 and 268435456),
  copy_bytes bigint not null default 0 check(copy_bytes>=0),
  copy_limit bigint not null default 134217728 check(copy_limit between 4194304 and 536870912)
);
lock table vault_oracle.batches in share row exclusive mode;
insert into vault_oracle.capacity(manifest_bytes,manifest_limit)
  select coalesce(sum(octet_length(items::text)),0),67108864 from vault_oracle.batches;

create function vault_oracle.charge_manifest() returns trigger
language plpgsql security definer set search_path='' as $$
declare n bigint:=octet_length(new.items::text);
begin
  update vault_oracle.capacity set manifest_bytes=manifest_bytes+n
    where singleton and manifest_bytes+n<=manifest_limit;
  if not found then raise exception 'manifest-capacity'; end if;
  return new;
end $$;
create trigger charge_manifest after insert on vault_oracle.batches
  for each row execute function vault_oracle.charge_manifest();

-- Invoker guard runs BEFORE coordinate_batch. The ordinary writer cannot
-- discharge a review, erase history or reopen a terminal run by UPDATE.
create function vault_oracle.protect_review() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if current_user<>pg_get_userbyid((select relowner from pg_class where oid=tg_relid)) then
    if old.state in ('failed','completed','review') and new.state<>old.state
       and new.state<>'review' then raise exception 'operator-required'; end if;
    if tg_table_name='batches' then
      if old.state='review' or not (new.history @> old.history)
        or exists(select from jsonb_array_elements(old.history) with ordinality h(v,n)
                  where new.history->(n::int-1) is distinct from v)
      then raise exception 'protected-history'; end if;
    end if;
  end if;
  return new;
end $$;
create trigger aa_review before update on vault_oracle.batches
  for each row execute function vault_oracle.protect_review();
create trigger aa_review before update on vault_oracle.runs
  for each row execute function vault_oracle.protect_review();

create table vault_oracle.operator_log (
  seq bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  request_id uuid, actor name not null, action text not null, target uuid,
  reason text, evidence uuid, plan_hash text, prior_state text, next_state text,
  result text not null
);
create unique index oracle_applied_once on vault_oracle.operator_log(request_id) where result='applied';
create index oracle_decisions on vault_oracle.operator_log(target,seq) where result='applied';

create table vault_oracle.archive_catalog (
  run_id uuid primary key, manifest jsonb not null
);
-- No FK to live data: a package can travel to an isolated, empty lab.
create table vault_oracle.archive_parts (
  run_id uuid references vault_oracle.archive_catalog, kind text not null,
  part bigint not null, body jsonb not null, primary key(run_id,kind,part)
);
create table vault_oracle.restored_parts (
  like vault_oracle.archive_parts including all,
  foreign key(run_id) references vault_oracle.archive_catalog
);
alter table vault_oracle.capacity enable row level security;
alter table vault_oracle.operator_log enable row level security;
alter table vault_oracle.archive_catalog enable row level security;
alter table vault_oracle.archive_parts enable row level security;
alter table vault_oracle.restored_parts enable row level security;
revoke all on vault_oracle.capacity,vault_oracle.operator_log,vault_oracle.archive_catalog,
  vault_oracle.archive_parts,vault_oracle.restored_parts
  from public,anon,authenticated,service_role,vault_oracle_writer,vault_oracle_operator;
grant select on vault_oracle.operator_log to vault_oracle_operator;
create policy read_decisions on vault_oracle.operator_log for select to vault_oracle_operator using(true);

create function vault_oracle.immutable_log() returns trigger
language plpgsql set search_path='' as $$
begin raise exception 'append-only'; end $$;
create trigger immutable_log before update or delete or truncate on vault_oracle.operator_log
  for each statement execute function vault_oracle.immutable_log();
create trigger immutable_run_log before update or delete or truncate on vault_oracle.run_history
  for each statement execute function vault_oracle.immutable_log();

create function vault_oracle.fingerprint(value jsonb) returns text
language sql immutable strict set search_path='' as $$
  select encode(sha256(convert_to(value::text,'UTF8')),'hex')
$$;

-- Operational evidence only. No live lease token or provider envelope.
create view vault_oracle.lifecycle_source as
  select id run_id,'run'::text kind,0::bigint part,to_jsonb(r) body from vault_oracle.runs r
  union all select run_id,'slot',position,to_jsonb(s) from vault_oracle.run_slots s
  union all select s.run_id,'batch',s.position,to_jsonb(b)-'holder'-'lease_until'
    from vault_oracle.run_slots s join vault_oracle.batches b on b.id=s.linked_id
  union all select run_id,'history',seq,to_jsonb(h) from vault_oracle.run_history h;
revoke all on vault_oracle.lifecycle_source from public,anon,authenticated,service_role,vault_oracle_writer,vault_oracle_operator;

-- Root commits to all keys, values, category counts, version and identity.
-- Aggregate fixed-size leaf digests, not the payloads themselves.
create function vault_oracle.package_manifest(target uuid, location text) returns jsonb
language sql stable set search_path='' set timezone='UTC' set datestyle='ISO, YMD' as $$
  with parts as (
    select * from vault_oracle.lifecycle_source where location='live' and run_id=target
    union all select * from vault_oracle.archive_parts where location='archive' and run_id=target
    union all select * from vault_oracle.restored_parts where location='restore' and run_id=target
  ), summary as (
    select jsonb_build_object('format','oracle-archive-v1','run',target,
      'records',count(*),'runs',count(*) filter(where kind='run'),
      'slots',count(*) filter(where kind='slot'),'batches',count(*) filter(where kind='batch'),
      'history',count(*) filter(where kind='history'),
      'bytes',coalesce(sum(octet_length(body::text)),0),
      'leaves',encode(sha256(convert_to(coalesce(string_agg(
        vault_oracle.fingerprint(jsonb_build_array(kind,part,body)),'' order by kind collate "C",part),''),'UTF8')),'hex')
    ) manifest from parts
  ) select manifest||jsonb_build_object('sha256',vault_oracle.fingerprint(manifest)) from summary
$$;

-- Reject any extension of the frozen dialect instead of archiving arbitrary
-- keys or string values from malformed legacy/imported JSON.
create function vault_oracle.safe_payload(items jsonb, history jsonb) returns boolean
language sql immutable set search_path='' as $$
  select not exists (
    select from jsonb_array_elements(items) i where
      i-array['gameId','observedAt','source','status','references','rows']<>'{}'::jsonb
      or i->>'source' is distinct from 'igdb' or i->>'status' is distinct from 'complete'
      or jsonb_typeof(i->'gameId') is distinct from 'number'
      or jsonb_typeof(i->'observedAt') is distinct from 'number'
      or jsonb_typeof(i->'references') is distinct from 'array'
      or jsonb_typeof(i->'rows') is distinct from 'array'
      or exists(select from jsonb_array_elements(i->'references') n where jsonb_typeof(n)<>'number')
      or exists(select from jsonb_array_elements(i->'rows') x where
        x-array['game','id','platform','release_region','y','m','d','date','date_format']<>'{}'::jsonb
        or exists(select from jsonb_each(x-'date_format') f where jsonb_typeof(f.value)<>'number')
        or (x->'date_format')-'format'<>'{}'::jsonb
        or coalesce(upper(regexp_replace(x#>>'{date_format,format}','[[:space:]-]','','g')),'')
           !~ '^(TBD|YYYY(Q[1-4]|(MM|MMMM)(DD)?)?)$')
  ) and not exists (
    select from jsonb_array_elements(history) h where
      h-array['event','at','processed','reason']<>'{}'::jsonb
      or coalesce(h->>'event','') not in ('started','resumed','retryable','retry','completed','interrupted','review','rollback-confirmed','failed')
      or coalesce(h->>'at','') !~ '^[0-9T.:+Z-]+$'
      or coalesce(h->>'reason','') !~ '^[a-z-]{0,40}$'
      or jsonb_typeof(h->'processed') is distinct from 'number')
$$;

-- Reconstruct the frozen Phase 10 key order (JSONB reorders object keys).
-- Do not treat matching IDs and lengths alone as input identity.
create function vault_oracle.frozen_digest(items jsonb) returns text
language sql immutable set search_path='' as $$
  select encode(sha256(convert_to('['||string_agg(
    '{"source":"igdb","gameId":'||(i->>'gameId')||',"observedAt":'||(i->>'observedAt')||
    ',"status":"complete","references":'||replace((i->'references')::text,', ',',')||
    ',"rows":['||coalesce((
      select string_agg('{"date_format":{"format":'||(x#>'{date_format,format}')::text||'}'||
        coalesce((select string_agg(',"'||k||'":'||(x->>k),'' order by idx)
          from unnest(array['game','id','platform','release_region','y','m','d','date'])
            with ordinality fields(k,idx) where x?k), '')||'}',',' order by j)
      from jsonb_array_elements(i->'rows') with ordinality rows(x,j)
    ),'')||']}',',' order by n)||']','UTF8')),'hex')
    from jsonb_array_elements(items) with ordinality observations(i,n)
$$;

create function vault_oracle.stream_report() returns jsonb
language sql stable set search_path='' set bytea_output='hex' as $$
  select jsonb_build_object(
    'content', (select encode(sha256(convert_to(coalesce(string_agg(d,'' order by d collate "C"),''),'UTF8')),'hex')
      from (select vault_oracle.fingerprint(to_jsonb(h)) d from vault_oracle.baselines h
        union all select vault_oracle.fingerprint(to_jsonb(p)) from vault_oracle.receipts p
        union all select vault_oracle.fingerprint(to_jsonb(e)) from vault_oracle.events e) hashes),
    'heads',(select count(*) from vault_oracle.baselines),
    'receipts',(select count(*) from vault_oracle.receipts),
    'events',(select count(*) from vault_oracle.events),
    'badHead',exists(select from vault_oracle.baselines b where not exists(
      select from vault_oracle.receipts p where (p.source,p.game_id,p.revision,p.observed_ms)=
        (b.source,b.game_id,b.revision,b.observed_ms) and p.snapshot_hash=sha256(convert_to(b.records::text,'UTF8')))),
    'badReceipt',exists(select from vault_oracle.receipts p join vault_oracle.baselines b using(source,game_id)
      where p.revision>b.revision or p.observed_ms>b.observed_ms)
      or exists(select from vault_oracle.receipts group by source,game_id,revision having count(*)>1),
    'badEvent',exists(select from vault_oracle.events e where not exists(
      select from vault_oracle.receipts p where (p.source,p.game_id,p.revision,p.observed_ms)=
        (e.source,e.game_id,e.revision,e.observed_ms)))
      or exists(select from vault_oracle.events group by source,game_id,revision having count(*)<>max(event_position)))
$$;

-- Exact, deliberately manual scan. Only the time of observation is excluded
-- from the token. Neither planning nor checking an archive takes a write lock.
create function vault_oracle.retention_plan(target uuid, proposed_limit bigint default null) returns jsonb
language plpgsql stable security definer set search_path='' set timezone='UTC'
set datestyle='ISO, YMD' set bytea_output='hex' as $$
declare
  r vault_oracle.runs;
  b vault_oracle.batches;
  root uuid;
  issue text;
  streams jsonb:=vault_oracle.stream_report();
  pack jsonb;
  plan jsonb;
  is_batch boolean;
  archive_ok boolean;
  missing boolean;
  clean boolean;
  item jsonb;
  last_item jsonb;
  evidence jsonb;
begin
  select * into b from vault_oracle.batches where id=target;
  is_batch:=found;
  if is_batch then
    select run_id into root from vault_oracle.run_slots where expected_id=target;
    if exists(select from vault_oracle.runs where id=target) then raise exception 'ambiguous-id'; end if;
  else root:=target; end if;
  select * into r from vault_oracle.runs where id=root;
  if not found and not is_batch then raise exception 'unknown-object'; end if;
  if not is_batch then
    select t.* into b from vault_oracle.run_slots s join vault_oracle.batches t on t.id=s.linked_id
      where s.run_id=root and s.position=least(r.processed/100,r.batch_count-1);
  end if;
  pack:=vault_oracle.package_manifest(root,'live');
  item:=b.items->b.processed;
  if b.processed>0 then last_item:=b.items->(b.processed-1); end if;
  evidence:=jsonb_build_object(
    'nextReceipt',exists(select from vault_oracle.receipts p where p.source=item->>'source'
      and p.game_id=(item->>'gameId')::bigint and p.observed_ms=(item->>'observedAt')::bigint),
    'newerHead',exists(select from vault_oracle.baselines h where h.source=item->>'source'
      and h.game_id=(item->>'gameId')::bigint and h.observed_ms>=(item->>'observedAt')::bigint),
    'prefixReceipt',exists(select from vault_oracle.receipts p where p.source=last_item->>'source'
      and p.game_id=(last_item->>'gameId')::bigint and p.observed_ms=(last_item->>'observedAt')::bigint));
  select exists(select from generate_series(0,r.batch_count-1) n
    left join vault_oracle.run_slots s on s.run_id=root and s.position=n
    left join vault_oracle.batches t on t.id=s.expected_id
    where s.expected_id is null or replace(s.expected_id::text,'-','')<>
        left(encode(sha256(convert_to(root::text||':'||n::text||':'||s.digest,'UTF8')),'hex'),32)
      or (s.linked_id is null and t.id is not null)
      or (s.linked_id is not null and (t.id is null
        or jsonb_array_length(t.items)<>least(100,r.total-n*100)
        or t.processed<>greatest(0,least(100,r.processed-n*100)))))
    or (r.id is not null and ((pack->>'slots')::int<>r.batch_count or r.fingerprint<>(
      select encode(sha256(convert_to('oracle:v1:'||string_agg(s.digest,'' order by position),'UTF8')),'hex')
      from vault_oracle.run_slots s where s.run_id=root))) into missing;
  clean:=not (streams @> '{"badHead":true}' or streams @> '{"badReceipt":true}' or streams @> '{"badEvent":true}');
  issue:=case
    when not clean then 'inconsistent-stream'
    when root is null and b.state<>'review' then 'unassigned'
    when missing then 'broken-link'
    when r.state='planning' or (pack->>'batches')::int<r.batch_count then 'incomplete-plan'
    when b.state='review' and b.reason='commit-unknown' then 'uncertain'
    when r.state='review' or b.state='review' then 'review'
    when r.state='failed' or b.state='failed' then
      case when r.executions>=r.execution_limit or r.retries>=r.retry_limit or b.attempts>=2 then 'budget-exhausted' else 'failed' end
    when b.state='running' and b.lease_until<=statement_timestamp() then 'expired-lease'
    when r.state='interrupted' or b.state='interrupted' then 'interrupted'
    when r.state<>'completed' then 'active'
    when r.review_count<>0 or r.processed<>r.total or (pack->>'history')::int=0
      or not exists(select from vault_oracle.run_history h where h.run_id=root and h.state='completed'
        and (h.processed,h.executions,h.retries)=(r.processed,r.executions,r.retries))
      or exists(select from vault_oracle.run_slots s join vault_oracle.batches t on s.linked_id=t.id
        where s.run_id=root and (t.state<>'completed' or not vault_oracle.safe_payload(t.items,t.history)
          or s.digest is distinct from vault_oracle.frozen_digest(t.items)))
      then 'inconsistent-package'
    when exists(select from vault_oracle.run_slots s join vault_oracle.batches t on t.id=s.linked_id
      cross join lateral jsonb_array_elements(t.items) i where s.run_id=root and not exists(
        select from vault_oracle.receipts p where p.source=i->>'source'
          and p.game_id=(i->>'gameId')::bigint and p.observed_ms=(i->>'observedAt')::bigint))
      then 'missing-receipt'
    else 'completed' end;
  archive_ok:=not is_batch and issue='completed';
  plan:=jsonb_build_object('policy','retain-v1','target',target,'run',root,'batch',b.id,
    'scope',case when is_batch then 'batch' else 'run' end,
    'state',case when is_batch then b.state else r.state end,'issue',issue,
    'cursor',b.processed,'attempts',b.attempts,'batchReason',b.reason,
    'leaseUntil',b.lease_until,'batchHash',vault_oracle.fingerprint(to_jsonb(b)),
    'executions',r.executions,'retries',r.retries,'executionLimit',r.execution_limit,'retryLimit',r.retry_limit,
    'evidence',evidence,'streams',streams,'manifest',pack,
    'dependencies',jsonb_build_array('run_slots','batches','run_history','baselines','receipts','events'),
    'retainAll',true,'reclaimableBytes',0,
    'eligible',archive_ok,'archiveRecords',case when archive_ok then (pack->>'records')::bigint else 0 end,
    'archiveBytes',case when archive_ok then (pack->>'bytes')::bigint else 0 end,
    'excludedRecords',case when archive_ok then 0 when root is null then 1 else (pack->>'records')::bigint end,
    'retainedRecords',case when root is null then 1 else (pack->>'records')::bigint end,
    'capacity',(select to_jsonb(c) from vault_oracle.capacity c),'proposedLimit',proposed_limit,
    'decisionVersion',(select coalesce(max(seq),0) from vault_oracle.operator_log l where result='applied'
      and (l.target=$1 or l.target=root or l.target=b.id)));
  return plan||jsonb_build_object('inspectedAt',statement_timestamp(),'fingerprint',vault_oracle.fingerprint(plan));
end $$;

create function vault_oracle.verify_package(target uuid, trusted text, restored boolean default false)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from vault_oracle.archive_catalog c where c.run_id=target
    and c.manifest->>'sha256'=trusted and c.manifest->>'format'='oracle-archive-v1'
    and c.manifest=vault_oracle.package_manifest(target,case when restored then 'restore' else 'archive' end))
$$;

create function vault_oracle.restore_plan(target uuid, trusted text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare plan jsonb;
begin
  plan:=jsonb_build_object('policy','quarantine-v1','target',target,'trusted',trusted,
    'verified',vault_oracle.verify_package(target,trusted),
    'state',case when exists(select from vault_oracle.restored_parts where run_id=target) then 'occupied' else 'empty' end,
    'capacity',(select to_jsonb(c) from vault_oracle.capacity c));
  return plan||jsonb_build_object('fingerprint',vault_oracle.fingerprint(plan),'inspectedAt',statement_timestamp());
end $$;

create function vault_oracle.storage_report() returns jsonb
language sql stable security definer set search_path='' as $$
  with sizes as (
    select relname,pg_total_relation_size(oid) bytes,
      case when relkind='r' then pg_indexes_size(oid) else 0 end indexes
    from pg_class where relnamespace='vault_oracle'::regnamespace and relkind in ('r','S')
  )
  select jsonb_build_object(
    'physicalBytes',(select sum(bytes) from sizes),
    'relations',(select jsonb_object_agg(relname,jsonb_build_object('bytes',bytes,'indexes',indexes)) from sizes),
    'rows',jsonb_build_object(
      'runs',(select count(*) from vault_oracle.runs),'slots',(select count(*) from vault_oracle.run_slots),
      'batches',(select count(*) from vault_oracle.batches),'history',(select count(*) from vault_oracle.run_history),
      'heads',(select count(*) from vault_oracle.baselines),'events',(select count(*) from vault_oracle.events),
      'receipts',(select count(*) from vault_oracle.receipts),'audit',(select count(*) from vault_oracle.operator_log),
      'archives',(select count(*) from vault_oracle.archive_catalog),'parts',(select count(*) from vault_oracle.archive_parts),
      'restored',(select count(*) from vault_oracle.restored_parts),'capacity',(select count(*) from vault_oracle.capacity)),
    'openRuns',(select count(*) from vault_oracle.runs where state not in ('completed','failed','review')),
    'completedRuns',(select count(*) from vault_oracle.runs where state='completed'),
    'reviewRuns',(select count(*) from vault_oracle.runs where state='review'),
    'reviewBatches',(select count(*) from vault_oracle.batches where state='review'),
    'manifestBytes',(select coalesce(sum(octet_length(items::text)),0) from vault_oracle.batches),
    'planRowBytes',(select coalesce(sum(pg_column_size(s)),0) from vault_oracle.run_slots s),
    'batchHistoryBytes',(select coalesce(sum(octet_length(history::text)),0) from vault_oracle.batches),
    'archiveCandidateUpperBytes',(select coalesce(sum(octet_length(p.body::text)),0)
       from vault_oracle.lifecycle_source p join vault_oracle.runs r on p.run_id=r.id
       where r.state='completed' and not exists(select from vault_oracle.archive_catalog a where a.run_id=r.id)),
    'capacity',(select to_jsonb(c) from vault_oracle.capacity c))
$$;

-- Discovery includes completely missing slots; never join by similarity.
create view vault_oracle.operation_queue with (security_barrier=true) as
  select r.id as run_id,n as position,s.expected_id as batch_id,r.state as run_state,
    b.state as batch_state,b.processed,b.attempts,b.reason,
    case when s.expected_id is null then 'missing-slot'
      when s.linked_id is null and b.id is not null then 'unproven-link'
      when s.linked_id is null then 'partial-plan'
      when b.lease_until<=clock_timestamp() then 'expired-lease'
      else r.state end as issue
    from vault_oracle.runs r cross join lateral generate_series(0,r.batch_count-1) n
    left join vault_oracle.run_slots s on s.run_id=r.id and s.position=n
    left join vault_oracle.batches b on b.id=s.expected_id
    where s.linked_id is null or n=least(r.processed/100,r.batch_count-1)
  union all select null,null,id,null,state,processed,attempts,reason,'unassigned'
    from vault_oracle.batches b where not exists(
      select from vault_oracle.run_slots where expected_id=b.id);
revoke all on vault_oracle.operation_queue from public,anon,authenticated,service_role,vault_oracle_writer;
grant select on vault_oracle.operation_queue to vault_oracle_operator;

-- No general SQL, free-form actor, untrusted comment or credential field.
-- Authorisation is the authenticated, non-privileged database session.
-- Rejections return normally so their audit survives COMMIT.
create function vault_oracle.operate(request uuid, action_name text, target_id uuid,
  expected text, rationale text, proof uuid, trusted text default null,
  proposed_limit bigint default null) returns text
language plpgsql security definer set search_path='' set timezone='UTC' set datestyle='ISO, YMD' as $$
declare
  p jsonb;
  m jsonb;
  existing vault_oracle.operator_log;
  prior text;
  following text;
  outcome text:='rejected';
  item jsonb;
  amount bigint;
  allowed boolean;
  reason_code text;
  command text;
begin
  command:=case when action_name in ('archive','restore','hold','rollback','record-commit','resume-ready','set-limit','set-copy-limit')
    then action_name else 'invalid' end;
  reason_code:=case when rationale in ('preserve-completed','isolated-verification','insufficient-evidence',
      'fenced-primary-rollback','checkpoint-proven','continuity-verified','capacity-reviewed')
    then rationale else 'invalid' end;
  select rolcanlogin and not (rolsuper or rolcreaterole or rolbypassrls or rolreplication or rolcreatedb)
    and pg_has_role(session_user,'vault_oracle_operator','member')
    and not pg_has_role(session_user,'vault_oracle_writer','member')
    into allowed from pg_roles where rolname=session_user;
  <<decision>>
  begin
    if allowed is not true then outcome:='denied'; exit decision; end if;
    if request is null or target_id is null or proof is null or proof='00000000-0000-0000-0000-000000000000'
      or expected is null or expected !~ '^[a-f0-9]{64}$'
      or (command in ('set-limit','set-copy-limit'))<>(proposed_limit is not null)
      or (command='restore')<>(trusted is not null)
      or not ((command,reason_code) in (
        ('archive','preserve-completed'),('restore','isolated-verification'),
        ('hold','insufficient-evidence'),('rollback','fenced-primary-rollback'),
        ('record-commit','checkpoint-proven'),('resume-ready','continuity-verified'),
        ('set-limit','capacity-reviewed'),('set-copy-limit','capacity-reviewed'))) then exit decision; end if;

    -- Manual maintenance window, fail fast rather than waiting on a worker.
    if current_setting('transaction_isolation')<>'read committed' then outcome:='isolation'; exit decision; end if;
    lock table vault_oracle.batches,vault_oracle.runs,vault_oracle.run_slots,
      vault_oracle.run_history,vault_oracle.baselines,vault_oracle.receipts,vault_oracle.events,
      vault_oracle.capacity,vault_oracle.archive_catalog,vault_oracle.archive_parts,
      vault_oracle.restored_parts in share row exclusive mode nowait;
    select * into existing from vault_oracle.operator_log where request_id=request and result='applied';
    if found then
      if (existing.actor,existing.action,existing.target,existing.plan_hash,existing.reason,existing.evidence)
        is not distinct from (session_user,command,target_id,expected,reason_code,proof) then
        return 'already-applied';
      end if;
      outcome:='request-conflict'; exit decision;
    end if;
    if command='restore' then
      p:=vault_oracle.restore_plan(target_id,trusted);
    else
      p:=vault_oracle.retention_plan(target_id,proposed_limit);
    end if;
    prior:=p->>'state';
    following:=prior;
    if expected is distinct from p->>'fingerprint' then outcome:='stale-plan'; exit decision; end if;

    if command in ('archive','restore') then
      if command='archive' then
        if not (p->>'eligible')::boolean then outcome:='protected'; exit decision; end if;
        m:=p->'manifest';
        if exists(select from vault_oracle.archive_catalog where run_id=target_id) then
          outcome:=case when vault_oracle.verify_package(target_id,m->>'sha256') then 'already-archived' else 'corrupt' end;
          exit decision;
        end if;
      else
        if not (p->>'verified')::boolean or prior<>'empty' then outcome:='invalid-restore'; exit decision; end if;
        select manifest into strict m from vault_oracle.archive_catalog where run_id=target_id;
      end if;
      amount:=(m->>'bytes')::bigint;
      update vault_oracle.capacity set copy_bytes=copy_bytes+amount
        where singleton and copy_bytes+amount<=copy_limit;
      if not found then outcome:='copy-capacity'; exit decision; end if;
      if command='archive' then
        insert into vault_oracle.archive_catalog values(target_id,m);
        insert into vault_oracle.archive_parts select * from vault_oracle.lifecycle_source where run_id=target_id;
        following:='archived-copy';
      else
        insert into vault_oracle.restored_parts select * from vault_oracle.archive_parts where run_id=target_id;
        following:='quarantined-copy';
      end if;
      if not vault_oracle.verify_package(target_id,m->>'sha256',command='restore') then
        raise exception 'verification-failed';
      end if;
    elsif command='set-limit' then
      update vault_oracle.capacity set manifest_limit=proposed_limit
        where proposed_limit between greatest(4194304,manifest_bytes) and 268435456;
      if not found then outcome:='unsafe-limit'; exit decision; end if;
      prior:=p#>>'{capacity,manifest_limit}';
      following:=proposed_limit::text;
    elsif command='set-copy-limit' then
      update vault_oracle.capacity set copy_limit=proposed_limit
        where proposed_limit between greatest(4194304,copy_bytes) and 536870912;
      if not found then outcome:='unsafe-limit'; exit decision; end if;
      prior:=p#>>'{capacity,copy_limit}';
      following:=proposed_limit::text;
    elsif command='rollback' then
      if p->>'scope'<>'batch' or p->>'issue'<>'uncertain' or p->>'attempts'<>'1'
        or p#>>'{evidence,nextReceipt}'<>'false' or p#>>'{evidence,newerHead}'<>'false'
        then outcome:='not-proven'; exit decision; end if;
      select items->processed into strict item from vault_oracle.batches where id=target_id for update;
      if not pg_try_advisory_xact_lock(hashtextextended('vault_oracle:'||(item->>'source')||':'||(item->>'gameId'),0))
        then outcome:='busy'; exit decision; end if;
      update vault_oracle.batches set state='interrupted',reason='rollback-confirmed',
        history=history||jsonb_build_array(jsonb_build_object('event','rollback-confirmed',
           'at',clock_timestamp(),'processed',processed,'reason',null))
        where id=target_id and processed=(p->>'cursor')::int and state='review'
          and reason='commit-unknown' and attempts=1
          and not exists(select from vault_oracle.baselines where source=item->>'source'
            and game_id=(item->>'gameId')::bigint and observed_ms>=(item->>'observedAt')::bigint)
          and not exists(select from vault_oracle.receipts where source=item->>'source'
            and game_id=(item->>'gameId')::bigint and observed_ms=(item->>'observedAt')::bigint)
        returning state into following;
      if not found then outcome:='not-proven'; exit decision; end if;
    elsif command='record-commit' then
      -- A positive checkpoint and receipt are evidence for the prefix only.
      -- Never infer that the next, uncertain item was also committed.
      if p#>>'{evidence,prefixReceipt}'<>'true' or p->>'issue' not in ('completed','interrupted','expired-lease')
         or p->>'attempts'<>'0' then outcome:='not-proven'; exit decision; end if;
    elsif command='resume-ready' then
      if p->>'issue'<>'interrupted' or (p->>'attempts'<>'0' and p->>'batchReason' is distinct from 'rollback-confirmed')
        then outcome:='protected'; exit decision; end if;
    elsif command<>'hold' then exit decision;
    end if;
    outcome:='applied';
  exception when lock_not_available then outcome:='busy';
    when others then outcome:='refused-'||sqlstate;
  end decision;
  insert into vault_oracle.operator_log(request_id,actor,action,target,reason,evidence,plan_hash,prior_state,next_state,result)
    values(request,session_user,command,target_id,reason_code,proof,
      case when expected ~ '^[0-9a-f]{64}$' then expected end,prior,
      case when outcome='applied' then following else prior end,outcome);
  return outcome;
end $$;

revoke all on function vault_oracle.charge_manifest(),vault_oracle.protect_review(),
  vault_oracle.immutable_log(),vault_oracle.fingerprint(jsonb),vault_oracle.safe_payload(jsonb,jsonb),
  vault_oracle.package_manifest(uuid,text),vault_oracle.stream_report(),vault_oracle.frozen_digest(jsonb),
  vault_oracle.retention_plan(uuid,bigint),vault_oracle.restore_plan(uuid,text),
  vault_oracle.verify_package(uuid,text,boolean),vault_oracle.storage_report(),
  vault_oracle.operate(uuid,text,uuid,text,text,uuid,text,bigint)
  from public,anon,authenticated,service_role,vault_oracle_writer,vault_oracle_operator;
grant execute on function vault_oracle.retention_plan(uuid,bigint),vault_oracle.restore_plan(uuid,text),
  vault_oracle.verify_package(uuid,text,boolean),vault_oracle.storage_report()
  to vault_oracle_operator;
-- A writer can submit only to the deny-and-audit gate, never impersonate a reviewer.
grant execute on function vault_oracle.operate(uuid,text,uuid,text,text,uuid,text,bigint)
  to vault_oracle_operator,vault_oracle_writer;
commit;
