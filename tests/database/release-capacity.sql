-- Storage experiment only; the transaction suites exercise the TypeScript writer.
-- Run exclusively in the disposable, schema-only sizing DB.
create function pg_temp.sample_release(i int, y int) returns jsonb language sql as $$
  select jsonb_build_object('sourceId',i,'platformId',i+5,'regionId',8,
    'precision','day','value',y::text || '-03-18');
$$;
insert into vault_oracle.baselines
select 'igdb',g,11,1700000000010,
       (select jsonb_agg(pg_temp.sample_release(i,2027) order by i) from generate_series(1,5) i)
  from generate_series(1,1000) g;

create function pg_temp.batch(lo int, hi int) returns void language sql as $$
  insert into vault_oracle.events
  select 'igdb',g,n+1,1,1700000000000+n,
    'igdb:' || g || ':' || (1700000000000+n) || ':' || k || ':1:1',k,
    pg_temp.sample_release(1,2028-n%2),pg_temp.sample_release(1,2027+n%2)
  from generate_series(1,1000) g cross join generate_series(lo,hi) n
    cross join lateral (select case when n%2=1 then 'delayed' else 'advanced' end as k) kind;
$$;
create temp view sizes as
  select relname,pg_table_size(oid) as table_bytes,pg_indexes_size(oid) as index_bytes,
         pg_total_relation_size(oid) as total_bytes
    from pg_class where relnamespace='vault_oracle'::regnamespace and relkind='r';
select pg_temp.batch(1,5);
select '5k',* from sizes order by relname;
select pg_temp.batch(6,10);
analyze vault_oracle.baselines;
analyze vault_oracle.events;
select '10k',* from sizes order by relname;
select 'baseline', count(*), round(avg(pg_column_size(b))),round(avg(pg_column_size(records)))
  from vault_oracle.baselines b;
select 'event',count(*),round(avg(pg_column_size(e))) from vault_oracle.events e;
