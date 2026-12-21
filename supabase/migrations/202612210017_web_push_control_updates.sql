begin;

-- Hosted safe-update checks require an explicit predicate, even for a singleton.

create or replace function public.vault_push_device(
  p_action text, p_endpoint text, p_p256dh text default null,
  p_auth text default null, p_vapid_key text default null,
  p_expires_at timestamptz default null, p_epoch uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  updated_rows bigint;
  device vault_private.push_devices%rowtype;
  observed timestamptz := clock_timestamp();
  delivery text;
  epoch uuid;
begin
  if p_action = 'registration_epoch' then
    return jsonb_build_object('epoch', (select registration_epoch from vault_private.push_control));
  end if;
  if p_action = 'status' then
    select * into device from vault_private.push_devices where endpoint = p_endpoint;
    if device.id is null or device.expires_at <= observed then
      return jsonb_build_object('state', 'inactive');
    end if;
    select case
      when state = 'queued' and created_at + interval '5 minutes' <= observed then 'failed'
      when state = 'claimed' and next_attempt <= observed then 'failed'
      when state = 'claimed' then 'queued'
      when state = 'sending' and next_attempt <= observed then 'unconfirmed'
      else state end into delivery
    from vault_private.push_test_deliveries where device_id = device.id
    order by created_at desc, id desc limit 1;
    return jsonb_build_object('state', 'active', 'id', device.id,
      'key', device.vapid_key, 'delivery', delivery);
  end if;

  select registration_epoch into strict epoch from vault_private.push_control for update;
  observed := clock_timestamp();
  if p_action = 'disable' then
    update vault_private.push_control set registration_epoch = gen_random_uuid()
    where singleton = true;
    get diagnostics updated_rows = row_count;
    if updated_rows <> 1 then
      raise exception 'Expected exactly one Web Push control row';
    end if;
    delete from vault_private.push_devices where endpoint = p_endpoint;
    return jsonb_build_object('state', 'inactive');
  end if;
  if p_epoch is distinct from epoch then
    return jsonb_build_object('state', 'stale');
  end if;
  if p_action is distinct from 'subscribe' or p_endpoint is null or p_p256dh is null
    or p_auth is null or p_vapid_key is null or p_expires_at <= observed then
    raise exception 'Invalid push subscription' using errcode = '22023';
  end if;

  delete from vault_private.push_devices where expires_at <= observed;
  select * into device from vault_private.push_devices where endpoint = p_endpoint;
  if device.id is not null and device.p256dh = p_p256dh
    and device.auth = p_auth and device.vapid_key = p_vapid_key then
    update vault_private.push_devices set expires_at = p_expires_at where id = device.id;
  else
    -- Replacing key material invalidates any queued work for the old device.
    delete from vault_private.push_devices where endpoint = p_endpoint;
    if (select count(*) from vault_private.push_devices) >= 8 then
      return jsonb_build_object('state', 'limit');
    end if;
    insert into vault_private.push_devices(endpoint, p256dh, auth, vapid_key, expires_at)
    values (p_endpoint, p_p256dh, p_auth, p_vapid_key, p_expires_at)
    returning * into device;
  end if;
  return jsonb_build_object('state', 'active', 'id', device.id, 'key', device.vapid_key);
end;
$$;

create or replace function public.vault_push_enqueue(p_device uuid, p_request uuid, p_key text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  updated_rows bigint;
  control vault_private.push_control%rowtype;
  existing vault_private.push_test_deliveries%rowtype;
  observed timestamptz := clock_timestamp();
begin
  select * into strict control from vault_private.push_control for update;
  observed := clock_timestamp();
  if not exists (
    select 1 from vault_private.push_devices
    where id = p_device and vapid_key = p_key and (expires_at is null or expires_at > observed)
  ) then return 'inactive'; end if;

  select * into existing from vault_private.push_test_deliveries where id = p_request;
  if existing.id is not null then
    if existing.device_id is distinct from p_device then return 'inactive'; end if;
    return case
      when existing.state = 'claimed' and existing.next_attempt <= observed then 'failed'
      when existing.state = 'claimed' then 'queued'
      when existing.state = 'sending' and existing.next_attempt <= observed then 'unconfirmed'
      when existing.state = 'queued' and existing.created_at + interval '5 minutes' <= observed then 'failed'
      else existing.state end;
  end if;

  if control.last_test_at + interval '30 seconds' > observed then return 'limited'; end if;
  delete from vault_private.push_test_deliveries where created_at < observed - interval '1 day';
  insert into vault_private.push_test_deliveries(id, device_id) values (p_request, p_device);
  update vault_private.push_control set last_test_at = observed
  where singleton = true;
  get diagnostics updated_rows = row_count;
  if updated_rows <> 1 then
    raise exception 'Expected exactly one Web Push control row';
  end if;
  return 'queued';
end;
$$;

create or replace function public.vault_push_claim(p_key text, p_request uuid default null, p_tick bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  updated_rows bigint;
  control vault_private.push_control%rowtype;
  delivery vault_private.push_test_deliveries%rowtype;
  observed timestamptz := clock_timestamp();
begin
  select * into strict control from vault_private.push_control for update;
  observed := clock_timestamp();
  if p_request is null then
    if p_tick is null or p_tick <= control.last_tick
      or abs(extract(epoch from observed) - p_tick) > 120 then return null; end if;
    update vault_private.push_control set last_tick = p_tick
    where singleton = true;
    get diagnostics updated_rows = row_count;
    if updated_rows <> 1 then
      raise exception 'Expected exactly one Web Push control row';
    end if;
  end if;
  if control.retry_until > observed then return null; end if;

  -- A claim does not authorize network I/O or release subscription material.
  select d.* into delivery
  from vault_private.push_test_deliveries d
  join vault_private.push_devices s on s.id = d.device_id
  where d.state = 'queued' and d.next_attempt <= observed
    and d.created_at + interval '5 minutes' > observed and d.attempts < 3
    and s.vapid_key = p_key and (s.expires_at is null or s.expires_at > observed)
    and (p_request is null or d.id = p_request)
  order by d.next_attempt, d.id limit 1;
  if delivery.id is null then return null; end if;
  update vault_private.push_test_deliveries set state = 'claimed',
    claim = gen_random_uuid(),
    next_attempt = observed + interval '30 seconds'
  where id = delivery.id returning * into delivery;
  return jsonb_build_object('id', delivery.id, 'claim', delivery.claim);
end;
$$;

create or replace function public.vault_push_finish(
  p_id uuid, p_claim uuid, p_result text, p_retry_seconds integer default 0
) returns text language plpgsql security definer set search_path = '' as $$
declare
  updated_rows bigint;
  delivery vault_private.push_test_deliveries%rowtype;
  observed timestamptz := clock_timestamp();
  retry_at timestamptz;
begin
  perform 1 from vault_private.push_control for update;
  observed := clock_timestamp();
  select * into delivery from vault_private.push_test_deliveries where id = p_id;
  if delivery.id is null then return 'inactive'; end if;
  if delivery.state <> 'sending' or p_claim is null or delivery.claim is distinct from p_claim then
    return delivery.state;
  end if;
  if p_result in ('retry', 'unconfirmed') and p_retry_seconds > 0 then
    retry_at := observed + make_interval(secs => greatest(1, p_retry_seconds));
    update vault_private.push_control set retry_until = greatest(retry_until, retry_at)
    where singleton = true;
    get diagnostics updated_rows = row_count;
    if updated_rows <> 1 then
      raise exception 'Expected exactly one Web Push control row';
    end if;
  end if;
  if delivery.device_id is null or p_result = 'gone' then
    delete from vault_private.push_devices where id = delivery.device_id;
    update vault_private.push_test_deliveries set state = 'failed', claim = null where id = p_id;
    return 'inactive';
  elsif p_result = 'retry' then
    if delivery.attempts < 3 and retry_at < delivery.created_at + interval '5 minutes' then
      update vault_private.push_test_deliveries
      set state = 'queued', next_attempt = retry_at, claim = null where id = p_id;
      return 'queued';
    end if;
    p_result := 'failed';
  elsif p_result is null or p_result not in ('accepted','failed','unconfirmed') then
    raise exception 'Invalid push outcome' using errcode = '22023';
  end if;
  update vault_private.push_test_deliveries set state = p_result, claim = null where id = p_id;
  return p_result;
end;
$$;

commit;
