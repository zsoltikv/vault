-- After disabling scheduling and draining in-flight Edge requests, restore
-- the original test-only sender. Do not remove any observation or audit data.
begin;
revoke execute on function public.release_setting(text,integer) from authenticated;
revoke execute on function public.release_take(bigint,uuid),public.release_apply(uuid,jsonb) from service_role;
update vault_private.release_clock set ticket=null,until_at=null,continuation=null where singleton;
update vault_private.release_watch set enabled=false,generation=gen_random_uuid() where enabled;
update vault_private.push_test_deliveries set state='failed',claim=null
 where release_id is not null and state in ('queued','claimed');
do $$ begin
 if exists(select from vault_private.push_test_deliveries where state='sending' and next_attempt>now()) then
   raise exception 'Drain active sends before rollback';
 end if;
 if to_regprocedure('vault_private.start_delivery(uuid,uuid,text)') is not null then
   drop function public.vault_push_start(uuid,uuid,text);
   alter function vault_private.start_delivery(uuid,uuid,text) rename to vault_push_start;
   alter function vault_private.vault_push_start(uuid,uuid,text) set schema public;
   grant execute on function public.vault_push_start(uuid,uuid,text) to service_role;
 end if;
end $$;
commit;
