begin;

-- Deliberately fail on a pre-existing, unverified schema. No PostgREST RPC,
-- grants to runtime roles, archive dependency, schedule or delivery trigger.
create schema vault_oracle;
revoke all on schema vault_oracle from public, anon, authenticated, service_role;

-- Storage invariants only. The Phase 4 transition owns provider normalization
-- and change semantics. Require the exact canonical shape, even on restore.
create function vault_oracle.valid_records(items jsonb) returns boolean
language plpgsql immutable strict set search_path = '' as $$
declare
  item jsonb;
  field text;
  previous_id bigint := 0;
  v text;
begin
  if jsonb_typeof(items) <> 'array' then return false; end if;
  for item in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(item) <> 'object'
      or not (item ?& array['sourceId','platformId','regionId','precision','value'])
      or item - array['sourceId','platformId','regionId','precision','value'] <> '{}'
      then return false; end if;
    foreach field in array array['sourceId','platformId','regionId'] loop
      if field <> 'sourceId' and item->field = 'null' then continue; end if;
      if jsonb_typeof(item->field) <> 'number' or item->>field !~ '^[1-9][0-9]{0,15}$'
        or (item->>field)::numeric > 9007199254740991 then return false; end if;
    end loop;
    if (item->>'sourceId')::bigint <= previous_id then return false; end if;
    previous_id := (item->>'sourceId')::bigint;
    v := item->>'value';
    if item->>'precision' = 'tbd' and item->'value' = 'null' then continue; end if;
    if jsonb_typeof(item->'value') <> 'string' or v like '0000%' then return false; end if;
    case item->>'precision'
      when 'year' then if v !~ '^[0-9]{4}$' then return false; end if;
      when 'quarter' then if v !~ '^[0-9]{4}-Q[1-4]$' then return false; end if;
      when 'month' then if v !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then return false; end if;
      when 'day' then
        if v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return false; end if;
        perform make_date(left(v,4)::int, substring(v,6,2)::int, right(v,2)::int);
      else return false;
    end case;
  end loop;
  return true;
exception when data_exception then return false;
end;
$$;
revoke all on function vault_oracle.valid_records(jsonb) from public, anon, authenticated, service_role;

create table vault_oracle.baselines (
  source text not null check (source = 'igdb'),
  game_id bigint not null check (game_id between 1 and 9007199254740991),
  revision bigint not null check (revision > 0),
  observed_ms bigint not null check (observed_ms between -8640000000000000 and 8640000000000000),
  records jsonb not null check (vault_oracle.valid_records(records)),
  primary key (source, game_id)
);

create table vault_oracle.events (
  source text not null,
  game_id bigint not null,
  revision bigint not null check (revision > 1),
  event_position integer not null check (event_position > 0),
  observed_ms bigint not null check (observed_ms between -8640000000000000 and 8640000000000000),
  event_id text not null unique,
  kind text not null check (kind in ('added','removed','announced','withdrawn',
    'refined','broadened','advanced','delayed')),
  prior jsonb,
  current_record jsonb,
  primary key (source, game_id, revision, event_position),
  foreign key (source, game_id) references vault_oracle.baselines(source, game_id),
  check ((prior is null) = (kind = 'added')),
  check ((current_record is null) = (kind = 'removed')),
  check (prior is null or vault_oracle.valid_records(jsonb_build_array(prior))),
  check (current_record is null or vault_oracle.valid_records(jsonb_build_array(current_record))),
  check (prior is null or current_record is null or (
    prior - array['precision','value'] = current_record - array['precision','value']
    and prior <> current_record)),
  check (event_id = source || ':' || game_id || ':' || observed_ms || ':' || kind || ':' ||
    coalesce(prior->>'sourceId','') || ':' || coalesce(current_record->>'sourceId',''))
);

alter table vault_oracle.baselines enable row level security;
alter table vault_oracle.events enable row level security;
revoke all on vault_oracle.baselines, vault_oracle.events from public, anon, authenticated, service_role;
commit;
