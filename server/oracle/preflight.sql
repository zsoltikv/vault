-- Fixed offline inspection, executed by the isolated lab administrator.
-- No calls to application routines: inspect even a drifted schema as data.
begin isolation level repeatable read read only;
set local search_path=pg_catalog;
set local timezone='UTC';
set local datestyle='ISO, YMD';
set local bytea_output='hex';
set local lock_timeout='750ms';
set local statement_timeout='45s';
set local transaction_timeout='60s';
with ns as (select * from pg_namespace where nspname='vault_oracle'),
rels as (select c.* from pg_class c join ns on ns.oid=c.relnamespace where relkind in ('r','v','S')),
funcs as (select p.* from pg_proc p join ns on ns.oid=p.pronamespace),
-- OID-independent contract for the PG17 local migration chain through 0024.
-- Sort grants by role name, not creation order or role OID.
grants as (
  select 'schema' obj,coalesce(nspacl,acldefault('n',nspowner)) acl from ns
  union all select relname,coalesce(relacl,acldefault(case when relkind='S' then 'S'::"char" else 'r'::"char" end,relowner)) from rels
  union all select relname||'.'||attname,attacl from rels join pg_attribute on attrelid=rels.oid where attnum>0
  union all select oid::regprocedure::text,coalesce(proacl,acldefault('f',proowner)) from funcs
), contract(v) as (
  select jsonb_build_array('rel',relname,relkind,relrowsecurity,relforcerowsecurity,reloptions,
      pg_get_userbyid(relowner),case when relkind='v' then pg_get_viewdef(oid) end) from rels
  union all select jsonb_build_array('column',relname,attnum,attname,format_type(atttypid,atttypmod),
    attnotnull,attidentity,attgenerated,pg_get_expr(adbin,adrelid))
    from rels join pg_attribute on attrelid=rels.oid
    left join pg_attrdef on adrelid=attrelid and adnum=attnum where attnum>0 and not attisdropped
  union all select jsonb_build_array('constraint',relname,conname,convalidated,pg_get_constraintdef(k.oid))
    from rels join pg_constraint k on conrelid=rels.oid
  union all select jsonb_build_array('index',pg_get_indexdef(indexrelid),indisvalid,indisready)
    from rels join pg_index on indrelid=rels.oid
  union all select jsonb_build_array('trigger',pg_get_triggerdef(t.oid),tgenabled)
    from rels join pg_trigger t on tgrelid=rels.oid where not tgisinternal
  union all select jsonb_build_array('policy',tablename,policyname,roles,permissive,cmd,qual,with_check)
    from pg_policies where schemaname='vault_oracle'
  union all select jsonb_build_array('routine',pg_get_functiondef(oid),pg_get_userbyid(proowner)) from funcs
  union all select jsonb_build_array('acl',obj,case when grantee=0 then 'PUBLIC' else pg_get_userbyid(grantee) end,
    privilege_type,is_grantable) from grants cross join lateral aclexplode(acl)
), evidence(kind,digest) as (
  -- Bounded per-row hashes. Include checkpoints, operator audit, leases,
  -- capacity and archived bodies, not just row counts or the last revision.
  /*EVIDENCE*/
), login_settings as (
  -- Admin inspection does not inherit the writer login's ALTER ROLE defaults.
  select split_part(guc,'=',1) as key,lower(split_part(guc,'=',2)) as value
  from pg_db_role_setting s cross join lateral unnest(s.setconfig) guc
  where s.setrole='oracle_runtime'::regrole
    and s.setdatabase in (0,(select oid from pg_database where datname=current_database()))
), cap as (select * from vault_oracle.capacity where singleton),
limits as (
  select current_setting('max_connections')::int as maximum,
    current_setting('max_connections')::int-current_setting('superuser_reserved_connections')::int-
    current_setting('reserved_connections')::int as usable,
    (select count(*) from pg_stat_activity where backend_type='client backend') as clients
)
select jsonb_build_object(
 'version',current_setting('server_version_num')::int,
 'pin',/*INCARNATION*/,
 'schema', (select encode(sha256(convert_to(string_agg(v::text,E'\n' order by v::text collate "C"),'UTF8')),'hex') from contract),
 'snapshot',(select encode(sha256(convert_to(string_agg(kind||digest,'' order by kind collate "C",digest collate "C"),'UTF8')),'hex') from evidence),
 'writable',not pg_is_in_recovery() and not current_setting('default_transaction_read_only')::boolean
    and not exists(select from login_settings where key='default_transaction_read_only'
      and value not in ('off','false','no','0')),
 'transaction',current_setting('transaction_read_only')::boolean and current_setting('transaction_isolation')='repeatable read'
    and current_setting('default_transaction_isolation')='read committed'
    and current_setting('fsync')::boolean and current_setting('full_page_writes')::boolean
    and current_setting('synchronous_commit') in ('on','remote_apply','remote_write')
    and not exists(select from login_settings where
      (key='synchronous_commit' and value not in ('on','remote_apply','remote_write'))
      or (key='default_transaction_isolation' and value<>'read committed')
      or key in ('role','session_replication_role','vault_oracle.game_id','vault_oracle.batch_id'))
    and pg_try_advisory_xact_lock(hashtextextended('oracle:preflight',0)),
 'roles',(select count(*)=3 and bool_and(not (rolsuper or rolinherit or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls)
    and (rolcanlogin=(rolname='oracle_runtime'))
    and case when rolname='oracle_runtime' then rolconnlimit between 1 and 2
      and not has_schema_privilege(oid,'vault_oracle','usage')
      and (select count(*)=1 and bool_and(roleid='vault_oracle_writer'::regrole and set_option and not inherit_option and not admin_option)
        from pg_auth_members where member=r.oid)
      else not exists(select from pg_auth_members where member=r.oid) end)
    from pg_roles r where rolname in ('oracle_runtime','vault_oracle_writer','vault_oracle_operator')),
 'acl',(select count(*)=12 and bool_and(relrowsecurity) from rels where relkind='r')
    and not exists(select from pg_roles r cross join rels t where r.rolname in ('anon','authenticated','service_role','oracle_runtime')
       and (has_schema_privilege(r.oid,'vault_oracle','usage') or has_table_privilege(r.oid,t.oid,'select,insert,update,delete,truncate')
       or has_any_column_privilege(r.oid,t.oid,'select,insert,update')))
    -- NOINHERIT does not prevent SET ROLE via an intermediate membership.
    and not exists(select from pg_roles r where not rolsuper and (
      (pg_has_role(r.oid,'vault_oracle_operator','member') and pg_has_role(r.oid,'vault_oracle_writer','member'))
      or (rolname in ('anon','authenticated','service_role') and
       (pg_has_role(r.oid,'vault_oracle_operator','member') or pg_has_role(r.oid,'vault_oracle_writer','member')))))
    and not exists(select from pg_auth_members x where x.roleid in ('vault_oracle_operator'::regrole,'vault_oracle_writer'::regrole)
       and (x.admin_option or x.member in ('anon'::regrole,'authenticated'::regrole,'service_role'::regrole)
        or (pg_has_role(x.member,'vault_oracle_operator','member') and pg_has_role(x.member,'vault_oracle_writer','member')))),
 'capacity',(select manifest_bytes=(select coalesce(sum(octet_length(items::text)),0) from vault_oracle.batches)
     and copy_bytes=(select coalesce(sum(n),0) from (
       select octet_length(body::text) n from vault_oracle.archive_parts union all
       select octet_length(body::text) from vault_oracle.restored_parts) z)
     and manifest_bytes<manifest_limit and copy_bytes<copy_limit from cap),
 'manifestBytes',(select manifest_bytes from cap),'manifestLimit',(select manifest_limit from cap),
 'copyBytes',(select copy_bytes from cap),'copyLimit',(select copy_limit from cap),
 'maxConnections',maximum,'available',usable-clients,
 'loginLimit',(select rolconnlimit from pg_roles where rolname='oracle_runtime'),
 'review',(select count(*) from vault_oracle.batches where state='review')+
   (select count(*) from vault_oracle.runs where state='review'),
 'expired',(select count(*) from vault_oracle.batches where state='running' and lease_until<=statement_timestamp()),
 'invariants',(select last_value - (not is_called)::int >=coalesce((select max(seq) from vault_oracle.run_history),0) from vault_oracle.run_history_seq_seq)
   and (select last_value - (not is_called)::int >=coalesce((select max(seq) from vault_oracle.operator_log),0) from vault_oracle.operator_log_seq_seq)
   and not exists(select from vault_oracle.runs r where
   exists(select from vault_oracle.run_history h where h.run_id=r.id and
     (h.executions>r.executions or h.retries>r.retries or h.processed>r.processed))
   or r.batch_count<>(select count(*) from vault_oracle.run_slots where run_id=r.id)
   or exists(select from generate_series(0,r.batch_count-1) i
     left join vault_oracle.run_slots s on s.run_id=r.id and s.position=i
     left join vault_oracle.batches b on b.id=s.expected_id
     where s.expected_id is null or (s.linked_id is null and (b.id is not null or r.state<>'planning'))
       or (s.linked_id is not null and (b.id is null or b.processed<>greatest(0,least(100,r.processed-i*100))
         or jsonb_array_length(b.items)<>least(100,r.total-i*100)))))
   and not exists(select from vault_oracle.baselines h where not exists(
      select from vault_oracle.receipts p where (p.source,p.game_id,p.revision,p.observed_ms)=(h.source,h.game_id,h.revision,h.observed_ms)
       and p.snapshot_hash=sha256(convert_to(h.records::text,'UTF8'))))
   and not exists(select from vault_oracle.receipts p join vault_oracle.baselines h using(source,game_id)
      where p.revision>h.revision or p.observed_ms>h.observed_ms)
   and not exists(select from vault_oracle.receipts group by source,game_id,revision having count(*)>1)
   and not exists(select from vault_oracle.events group by source,game_id,revision having count(*)<>max(event_position))
   and not exists(select from vault_oracle.events e where not exists(
      select from vault_oracle.receipts p where (p.source,p.game_id,p.revision,p.observed_ms)=(e.source,e.game_id,e.revision,e.observed_ms)))
   and (select count(*)<=1 from vault_oracle.batches where state='running')
) from limits;
rollback;
