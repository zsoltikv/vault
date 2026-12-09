begin;
update vault_private.steam_schedule set enabled = false where singleton;
select cron.unschedule(jobid) from cron.job where jobname = 'vault-steam-scheduler';
commit;
