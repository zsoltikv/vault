begin;

-- A silent revision disappears from both the head and the change log.
-- No retroactive receipts: an older missing observation is not proof of abort.
create table vault_oracle.receipts (
  source text not null,
  game_id bigint not null,
  observed_ms bigint not null,
  revision bigint not null check (revision > 0),
  snapshot_hash bytea not null check (octet_length(snapshot_hash) = 32),
  primary key (source, game_id, observed_ms),
  foreign key (source, game_id) references vault_oracle.baselines(source, game_id)
);
alter table vault_oracle.receipts enable row level security;
revoke all on vault_oracle.receipts from public, anon, authenticated, service_role;
grant select, insert on vault_oracle.receipts to vault_oracle_writer;
create policy oracle_read_receipt on vault_oracle.receipts
  for select to vault_oracle_writer using (
    source = 'igdb' and game_id::text = current_setting('vault_oracle.game_id', true)
  );
create policy oracle_record_head on vault_oracle.receipts
  for insert to vault_oracle_writer with check (
    source = 'igdb' and game_id::text = current_setting('vault_oracle.game_id', true)
    and exists (
      select from vault_oracle.baselines b
      where b.source = receipts.source and b.game_id = receipts.game_id
        and b.revision = receipts.revision and b.observed_ms = receipts.observed_ms
        and sha256(convert_to(b.records::text, 'UTF8')) = receipts.snapshot_hash
    )
  );

create function vault_oracle.record_head() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  insert into vault_oracle.receipts(source,game_id,observed_ms,revision,snapshot_hash)
    values (new.source,new.game_id,new.observed_ms,new.revision,
            sha256(convert_to(new.records::text, 'UTF8')));
  return new;
end;
$$;
revoke all on function vault_oracle.record_head() from public, anon, authenticated, service_role;
create trigger record_head after insert or update on vault_oracle.baselines
  for each row execute function vault_oracle.record_head();

commit;
