-- Stop admission and invalidate unsent work. Keep facts, receipts and history.
begin;
select cron.unschedule(jobid) from cron.job where jobname in ('vault-release-check','vault-release-retry');
update vault_private.release_clock set ticket=null,until_at=null where singleton;
update vault_private.release_watch set enabled=false,generation=gen_random_uuid() where enabled;
update vault_private.push_test_deliveries set state='failed',claim=null
 where release_id is not null and state in ('queued','claimed');
commit;
