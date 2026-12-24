-- Operator only. Never run as a migration. Requires separate activation approval.
-- The Edge environment must independently enable both Push and release reads.
begin;
do $$
begin
 if current_setting('vault.approve_release_schedule',true) is distinct from 'yes' then
   raise exception 'Release scheduling is not approved';
 end if;
 if (select count(*) from vault.decrypted_secrets where name='vault_release_url'
     and decrypted_secret ~ '^https://[a-z0-9]+[.]supabase[.]co$')<>1
 or (select count(distinct decrypted_secret) from vault.decrypted_secrets
     where name in ('vault_release_secret','vault_push_retry_secret')
     and decrypted_secret ~ '^[0-9a-f]{64}$')<>2 then
   raise exception 'Invalid release configuration';
 end if;
end $$;

select cron.schedule('vault-release-check','* * * * *',$job$
 with tick as (select floor(extract(epoch from clock_timestamp()))::bigint::text as stamp)
 select net.http_post(
   url:=u.decrypted_secret||'/functions/v1/vault-push?release',
   headers:=jsonb_build_object('Content-Type','application/json','X-Vault-Push-Time',stamp,
    'X-Vault-Push-Signature',encode(extensions.hmac('vault-release:'||stamp,s.decrypted_secret,'sha256'),'hex')),
   body:='{}'::jsonb,timeout_milliseconds:=100000)
 from tick join vault.decrypted_secrets u on u.name='vault_release_url'
 join vault.decrypted_secrets s on s.name='vault_release_secret'
 where exists(select from vault_private.release_watch where enabled and due<=now())
 or exists(select from vault_private.push_test_deliveries where state='claimed' and release_id is not null
   and next_attempt<=now() and created_at+interval '5 minutes'>now())
$job$);

select cron.schedule('vault-release-retry','* * * * *',$job$
 with tick as (select floor(extract(epoch from clock_timestamp()))::bigint::text as stamp)
 select net.http_post(
   url:=u.decrypted_secret||'/functions/v1/vault-push?retry',
   headers:=jsonb_build_object('Content-Type','application/json','X-Vault-Push-Time',stamp,
    'X-Vault-Push-Signature',encode(extensions.hmac('vault-push-retry:'||stamp,s.decrypted_secret,'sha256'),'hex')),
   body:='{}'::jsonb,timeout_milliseconds:=20000)
 from tick join vault.decrypted_secrets u on u.name='vault_release_url'
 join vault.decrypted_secrets s on s.name='vault_push_retry_secret'
 where exists(select from vault_private.push_test_deliveries where state='queued' and release_id is not null
   and next_attempt<=now() and created_at+interval '5 minutes'>now())
$job$);
commit;
