begin;

alter table vault_private.steam_schedule add column last_signed_tick bigint;

-- Consume the signed tick and claim work in the same transaction. The old RPC
-- remains available to manual sync and to the previous Edge deployment.
create function public.steam_scheduler_claim_tick(p_steam_id text, p_signed_at bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  -- Evaluate freshness after waiting, even if the previous holder did not
  -- change the row (or rolled back).
  perform 1 from vault_private.steam_schedule where singleton for update;
  update vault_private.steam_schedule set last_signed_tick = p_signed_at
    where singleton
      and abs(extract(epoch from clock_timestamp()) - p_signed_at) <= 120
      and (last_signed_tick is null or last_signed_tick < p_signed_at);
  if not found then return '{"state":"replay"}'; end if;
  return public.steam_sync_gate_claim('automatic', p_steam_id);
end;
$$;

revoke all on function public.steam_scheduler_claim_tick(text, bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.steam_scheduler_claim_tick(text, bigint)
  to service_role;

commit;
