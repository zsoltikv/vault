begin;
-- One owner. A watch is an explicit opt-in, not inferred from ownership.
create table if not exists vault_private.release_watch (
  target text primary key,
  entry_id uuid references public.collection_entries(id) on delete cascade,
  app_id bigint references public.steam_library(app_id) on delete cascade,
  game bigint not null check(game between 1 and 999999999999999),
  platform integer not null check(platform in (6,48,49,167,169)),
  enabled boolean not null default true,
  generation uuid not null default gen_random_uuid(),
  fact jsonb, region text, verified_ms bigint, checked timestamptz, reason text not null default 'pending',
  due timestamptz not null default now(), failures integer not null default 0,
  check ((entry_id is null) <> (app_id is null)),
  check (target=coalesce('steam/'||app_id,'game/'||entry_id)),
  check ((platform=6)=(app_id is not null))
);
create index if not exists release_due on vault_private.release_watch(due,target) where enabled;
create table if not exists vault_private.release_clock (
  singleton boolean primary key default true check(singleton),
  ticket uuid, target text, generation uuid, until_at timestamptz, last_tick bigint,
  resume_at timestamptz, continuation uuid, taken integer not null default 0
);
insert into vault_private.release_clock default values on conflict do nothing;
create table if not exists vault_private.release_log (
  ticket uuid primary key, target text not null, checked timestamptz not null default now(),
  outcome text not null, event_id text unique references vault_oracle.events(event_id)
);
alter table vault_private.push_test_deliveries add column if not exists release_id uuid references vault_private.release_log(ticket);
alter table vault_private.push_test_deliveries add column if not exists release_generation uuid;
create unique index if not exists release_once on vault_private.push_test_deliveries(release_id,device_id) where release_id is not null;
alter table vault_private.release_watch enable row level security;
alter table vault_private.release_clock enable row level security;
alter table vault_private.release_log enable row level security;
revoke all on vault_private.release_watch,vault_private.release_clock,vault_private.release_log from public,anon,authenticated,service_role;

create or replace view vault_private.release_targets as
 select 'game/'||c.id as target,c.id entry_id,null::bigint app_id,c.title,
 c.primary_external_id::bigint game,p.platform
 from public.collection_entries c cross join (values(48),(167),(49),(169)) p(platform)
 where c.kind='game' and c.collection_context='manual' and c.primary_provider='igdb'
 and c.primary_external_id ~ '^[1-9][0-9]{0,14}$'
 and case when p.platform in (48,167) then c.playstation_status is not null else c.xbox_status is not null end
 union all
 select 'steam/'||s.app_id,null,s.app_id,s.title,s.igdb_id,6
 from public.steam_library s where s.removed_at is null and s.igdb_mapping='matched'
 and s.title is not null and not exists(select from public.steam_library x
 where x.igdb_id=s.igdb_id and x.app_id<>s.app_id and x.removed_at is null);
revoke all on vault_private.release_targets from public,anon,authenticated,service_role;

create or replace function public.release_setting(p_target text,p_platform integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare w vault_private.release_watch%rowtype; t record; choices integer[];
begin
 if public.is_vault_owner() is not true then raise insufficient_privilege; end if;
 select array_agg(platform order by platform) into choices from vault_private.release_targets where target=p_target;
 if p_platform=0 then
   update vault_private.release_watch set enabled=false,generation=gen_random_uuid() where target=p_target and enabled;
 elsif p_platform is not null then
   select * into strict t from vault_private.release_targets where target=p_target and platform=p_platform;
   insert into vault_private.release_watch as old(target,entry_id,app_id,game,platform)
   values(p_target,t.entry_id,t.app_id,t.game,p_platform)
   on conflict(target) do update set enabled=true,platform=p_platform,game=t.game,generation=gen_random_uuid(),
     fact=null,region=null,verified_ms=null,checked=null,reason='pending',due=now(),failures=0
   where not old.enabled or old.platform<>p_platform or old.game<>t.game;
 end if;
 select * into w from vault_private.release_watch where target=p_target;
 return jsonb_build_object('choices',coalesce(choices,'{}'),'enabled',coalesce(w.enabled,false),
 'platform',w.platform,'date',w.fact->>'value','region',w.region,'checked',w.checked,
 'reason',case when not exists(select from vault_private.release_targets where target=p_target
 and (not coalesce(w.enabled,false) or (platform=w.platform and game=w.game))) then 'identity' else w.reason end,
 'devices',(select count(*) from vault_private.push_devices where expires_at is null or expires_at>now()));
end $$;
revoke all on function public.release_setting(text,integer) from public,anon;
grant execute on function public.release_setting(text,integer) to authenticated;

create or replace function public.release_take(p_tick bigint,p_after uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c vault_private.release_clock%rowtype; w vault_private.release_watch%rowtype; t record; nonce uuid:=gen_random_uuid();
begin
 select * into strict c from vault_private.release_clock for update;
 if p_tick is null or abs(extract(epoch from clock_timestamp())-p_tick)>120 or c.until_at>now() then return null; end if;
 if p_after is null then
   if p_tick<=c.last_tick or c.resume_at>now() then return null; end if;
 elsif c.last_tick is distinct from p_tick or c.continuation is distinct from p_after
       or c.taken>=3 or c.resume_at<=now() then return null;
 end if;
 -- Recover only reservations that never acquired send authorization.
 perform 1 from vault_private.push_control for update;
 update vault_private.push_test_deliveries set state='queued',claim=null
 where release_id is not null and state='claimed' and next_attempt<=now() and created_at+interval '5 minutes'>now();
 if c.ticket is not null then
   insert into vault_private.release_log(ticket,target,outcome) values(c.ticket,c.target,'interrupted') on conflict do nothing;
   update vault_private.release_watch set reason='interrupted',due=now()+interval '10 minutes' where target=c.target and generation=c.generation;
 end if;
 update vault_private.release_clock set last_tick=p_tick,ticket=null,continuation=null,
   taken=case when p_after is null then 1 else c.taken+1 end,
   resume_at=case when p_after is null then now()+interval '55 seconds' else c.resume_at end where singleton;
 select * into w from vault_private.release_watch where enabled and due<=now() order by due,target limit 1 for update;
 if not found then return null; end if;
 select * into t from vault_private.release_targets where target=w.target and game=w.game and platform=w.platform;
 update vault_private.release_clock set ticket=nonce,target=w.target,generation=w.generation,until_at=now()+interval '50 seconds' where singleton;
 return jsonb_build_object('ticket',nonce,'game',w.game,'app',w.app_id,'platform',w.platform,'title',t.title,
 'fact',w.fact,'previousAt',w.verified_ms,'at',floor(extract(epoch from now())*1000));
end $$;

create or replace function public.release_apply(p_ticket uuid,p_result jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c vault_private.release_clock%rowtype; w vault_private.release_watch%rowtype; t record;
 f jsonb:=p_result->'fact'; e jsonb:=p_result->'event'; why text:=p_result->>'reason';
 h vault_oracle.baselines%rowtype; stamp bigint; rev bigint; eid text; kind text; prior_fact jsonb;
 ids jsonb:='[]'; next_records jsonb;
begin
 select * into strict c from vault_private.release_clock for update;
 if c.ticket is null or c.ticket is distinct from p_ticket or c.until_at<=clock_timestamp() then return jsonb_build_object('state','stale','ids','[]'::jsonb); end if;
 select * into w from vault_private.release_watch where target=c.target and enabled and generation=c.generation for update;
 update vault_private.release_clock set ticket=null,until_at=null where singleton;
 if w.target is null then return jsonb_build_object('state','stale','ids','[]'::jsonb); end if;
 select * into t from vault_private.release_targets where target=w.target and game=w.game and platform=w.platform;
 if t.title is null or (why is null and (t.title is distinct from p_result->>'title' or w.app_id is distinct from (p_result->>'app')::bigint)) then why:='identity'; end if;
 stamp:=(p_result->>'at')::bigint;
 if why is null then
   if (vault_oracle.valid_records(jsonb_build_array(f)) and f->>'precision'='day'
       and (f->>'platformId')::int=w.platform and f->>'regionId' is not null and p_result->>'region' in ('europe','worldwide') and (w.region is null or w.region=p_result->>'region')
       and stamp=floor(extract(epoch from (c.until_at-interval '50 seconds'))*1000)
       and (w.fact is null or w.fact-'value'=f-'value')) is not true then why:='incomplete'; end if;
 end if;
 if why is null then
   perform pg_advisory_xact_lock(hashtextextended('vault_oracle:igdb:'||w.game,0));
   select * into h from vault_oracle.baselines where source='igdb' and game_id=w.game for update;
   select value into prior_fact from jsonb_array_elements(h.records) where value->'sourceId'=f->'sourceId';
   if h.observed_ms>=stamp or (w.fact is not null and prior_fact is distinct from w.fact)
      or (prior_fact is not null and prior_fact-'value'<>f-'value') then why:='conflict'; end if;
 end if;
 if why is not null then
   if why not in ('identity','incomplete','conflict','provider','limited','store','edition') then why:='provider'; end if;
   update vault_private.release_watch set checked=now(),reason=why,failures=least(6,failures+1),
     due=now()+interval '10 minutes'*(1<<least(5,failures)) where target=w.target;
   if why='limited' then update vault_private.release_clock set resume_at=now()+make_interval(secs=>greatest(600,(p_result->>'delay')::int)) where singleton; end if;
 else
   select jsonb_agg(value order by (value->>'sourceId')::bigint) into next_records
   from (select value from jsonb_array_elements(h.records) where value->'sourceId'<>f->'sourceId' union all select f) r;
   rev:=coalesce(h.revision,0)+1;
   if h.revision is null then
     insert into vault_oracle.baselines values('igdb',w.game,rev,stamp,next_records);
   else
     update vault_oracle.baselines set revision=rev,observed_ms=stamp,records=next_records where source='igdb' and game_id=w.game;
   end if;
   if w.fact is not null and f<>w.fact then
     kind:=case when f->>'value'>w.fact->>'value' then 'delayed' else 'advanced' end;
     eid:=concat_ws(':','igdb',w.game,stamp,kind,f->>'sourceId',f->>'sourceId');
     if e is distinct from jsonb_build_object('id',eid,'source','igdb','gameId',w.game,'observedAt',stamp,
       'kind',kind,'before',w.fact,'after',f) then raise exception 'invalid oracle event'; end if;
     insert into vault_oracle.events values('igdb',w.game,rev,1,stamp,eid,kind,w.fact,f);
   elsif e is not null then raise exception 'unexpected event'; end if;
   update vault_private.release_clock set continuation=p_ticket where singleton;
   update vault_private.release_watch set fact=f,region=p_result->>'region',verified_ms=stamp,checked=now(),reason='verified',failures=0,due=now()+interval '6 hours' where target=w.target;
 end if;
 insert into vault_private.release_log(ticket,target,outcome,event_id) values(p_ticket,w.target,coalesce(why,'verified'),eid);
 if eid is not null then
   with queued as (
     insert into vault_private.push_test_deliveries(id,device_id,release_id,release_generation)
     select gen_random_uuid(),id,p_ticket,w.generation from vault_private.push_devices
     where (expires_at is null or expires_at>now()) and vapid_key=p_result->>'key' returning id
   ) select coalesce(jsonb_agg(id),'[]') into ids from queued;
 end if;
 return jsonb_build_object('state',case when why is null then 'processed' else 'deferred' end,'ids',ids);
end $$;

-- Preserve the existing start fence, including its revocation and TTL checks.
do $$ begin
 if to_regprocedure('vault_private.start_delivery(uuid,uuid,text)') is null then
   alter function public.vault_push_start(uuid,uuid,text) set schema vault_private;
   alter function vault_private.vault_push_start(uuid,uuid,text) rename to start_delivery;
 end if;
end $$;
revoke all on function vault_private.start_delivery(uuid,uuid,text) from public,anon,authenticated,service_role;
create or replace function public.vault_push_start(p_id uuid,p_claim uuid,p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare started jsonb; msg jsonb;
begin
 started:=vault_private.start_delivery(p_id,p_claim,p_key);
 if jsonb_typeof(started) is distinct from 'object' then return started; end if;
 if not exists(select from vault_private.push_test_deliveries where id=p_id and release_id is not null) then return started; end if;
 select jsonb_build_object('type','vault-release','id',d.id,'target',w.target,'title',left(t.title,100),
 'kind',e.kind,'before',e.prior->>'value','after',e.current_record->>'value') into msg
 from vault_private.push_test_deliveries d join vault_private.release_log l on l.ticket=d.release_id
 join vault_oracle.events e on e.event_id=l.event_id
 join vault_private.release_watch w on w.target=l.target and w.generation=d.release_generation
 join vault_private.release_targets t on t.target=w.target and t.game=w.game and t.platform=w.platform
 where d.id=p_id and w.enabled and w.reason='verified' and w.game=e.game_id and w.fact=e.current_record and w.verified_ms=e.observed_ms
 and e.kind in ('advanced','delayed');
 if msg is null then
   update vault_private.push_test_deliveries set state='failed',claim=null where id=p_id;
   return to_jsonb('inactive'::text);
 end if;
 return started||jsonb_build_object('payload',msg);
end $$;
revoke all on function public.release_take(bigint,uuid),public.release_apply(uuid,jsonb),public.vault_push_start(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.release_take(bigint,uuid),public.release_apply(uuid,jsonb),public.vault_push_start(uuid,uuid,text) to service_role;
commit;
