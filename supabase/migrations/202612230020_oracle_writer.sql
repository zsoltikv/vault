begin;

-- Refuse an existing role rather than inheriting unknown members or grants.
-- No login, membership, public RPC or privileges on the archive.
create role vault_oracle_writer nologin noinherit nosuperuser nocreatedb
  nocreaterole noreplication nobypassrls;
grant usage on schema vault_oracle to vault_oracle_writer;
grant execute on function vault_oracle.valid_records(jsonb) to vault_oracle_writer;
grant select, insert, update (revision, observed_ms, records)
  on vault_oracle.baselines to vault_oracle_writer;
grant insert on vault_oracle.events to vault_oracle_writer;

-- Transaction-local scope is an additional cross-stream fence. The role,
-- not the setting, is the authorization boundary. Missing scope denies.
create policy oracle_read_head on vault_oracle.baselines
  for select to vault_oracle_writer using (
    source = 'igdb' and game_id::text = current_setting('vault_oracle.game_id', true)
  );
create policy oracle_create_head on vault_oracle.baselines
  for insert to vault_oracle_writer with check (
    source = 'igdb' and game_id::text = current_setting('vault_oracle.game_id', true)
    and revision = 1
  );
create policy oracle_advance_head on vault_oracle.baselines
  for update to vault_oracle_writer using (
    source = 'igdb' and game_id::text = current_setting('vault_oracle.game_id', true)
  ) with check (
    source = 'igdb' and game_id::text = current_setting('vault_oracle.game_id', true)
    and revision > 1
  );
create policy oracle_append_change on vault_oracle.events
  for insert to vault_oracle_writer with check (
    source = 'igdb' and game_id::text = current_setting('vault_oracle.game_id', true)
    and exists (
      select from vault_oracle.baselines b
       where b.source = events.source and b.game_id = events.game_id
         and b.revision = events.revision and b.observed_ms = events.observed_ms
    )
  );

commit;
