-- Run as postgres only after both Edge deployments and hosted manual acceptance.
-- Pre-create vault_steam_scheduler_url and vault_steam_scheduler_secret in Vault.
begin;

do $$
begin
  if (select count(*) from vault.decrypted_secrets where name = 'vault_steam_scheduler_url'
      and decrypted_secret ~ '^https://[a-z0-9]+[.]supabase[.]co$') <> 1
    or (select count(*) from vault.decrypted_secrets where name = 'vault_steam_scheduler_secret'
      and decrypted_secret ~ '^[0-9a-f]{64}$') <> 1 then
    raise exception 'Missing or invalid Steam scheduler Vault configuration';
  end if;
end;
$$;

select cron.schedule('vault-steam-scheduler', '*/5 * * * *', $cron$
  with tick as (select floor(extract(epoch from clock_timestamp()))::bigint::text as stamp),
  dispatch as materialized (select net.http_post(
    url := url.decrypted_secret || '/functions/v1/steam-scheduler',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Steam-Scheduler-Time', tick.stamp,
      'X-Steam-Scheduler-Signature', encode(extensions.hmac(
        'vault-steam-scheduler:' || tick.stamp, secret.decrypted_secret, 'sha256'
      ), 'hex')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 80000
  ) as id
  from tick
  join vault.decrypted_secrets url on url.name = 'vault_steam_scheduler_url'
  join vault.decrypted_secrets secret on secret.name = 'vault_steam_scheduler_secret'
  where exists (select 1 from vault_private.steam_schedule where singleton and enabled))
  update vault_private.steam_schedule as config
    set last_request_id = dispatch.id, last_enqueued_at = clock_timestamp()
    from dispatch where config.singleton;
$cron$);

update vault_private.steam_schedule set enabled = true where singleton;
commit;
