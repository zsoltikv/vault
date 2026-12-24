import assert from "node:assert/strict";
import console from "node:console";
import { readFileSync } from "node:fs";
import { before, after, afterEach, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { performance } from "node:perf_hooks";
import { cluster, slot } from "./release-lab.mjs";
import {
  executeRelease,
  verifyReleaseCommit,
} from "../../supabase/functions/_shared/release-execution.ts";
import { syntheticProvider } from "../../supabase/functions/_shared/release-provider.ts";

const migration = (name) =>
  readFileSync("supabase/migrations/20261223" + name + ".sql", "utf8");
const writer = migration("0020_oracle_writer");
let lab;
before(() => {
  lab = cluster();
  lab.sql(
    [
      migration("0019_oracle_monitoring"),
      writer,
      migration("0021_oracle_receipts"),
    ].join("\n"),
  );
  checkAccess(lab);
  lab.login();
});
afterEach(async () => lab?.clean());
after(() => lab?.stop());

function sample(gameId, t, y = 2027) {
  return {
    source: "igdb",
    gameId,
    observedAt: 1700000000000 + t,
    status: "complete",
    references: [11],
    rows: [
      {
        game: gameId,
        id: 11,
        y,
        platform: 6,
        release_region: 8,
        date_format: { format: "YYYY" },
      },
    ],
  };
}
function execute(db, ...args) {
  const input = sample(...args);
  return executeRelease(db, syntheticProvider(input), input);
}
function committed(result, revision, reconciled = false) {
  assert.deepEqual(result, {
    status: "committed",
    revision: String(revision),
    reconciled,
  });
}
function checkAccess(db) {
  assert.equal(
    db.sql(`
    select not (rolcanlogin or rolsuper or rolinherit or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls)
      and not exists(select from pg_auth_members where roleid=r.oid or member=r.oid)
      from pg_roles r where rolname='vault_oracle_writer';
    select count(*)=9 and bool_and(c.relrowsecurity and not has_schema_privilege(r.oid,'vault_oracle','usage')
      and not has_table_privilege(r.oid,c.oid,'select,insert,update,delete,truncate')
      and not pg_has_role(r.oid,'vault_oracle_writer','member'))
      from pg_class c cross join pg_roles r where c.relnamespace='vault_oracle'::regnamespace
      and c.relkind='r' and r.rolname in ('anon','authenticated','service_role');
    select count(*) from pg_policies where schemaname='vault_oracle';
    select has_table_privilege('vault_oracle_writer','vault_oracle.events','insert')
      and not has_table_privilege('vault_oracle_writer','vault_oracle.events','select,update,delete,truncate')
      and not has_table_privilege('vault_oracle_writer','vault_oracle.receipts','update,delete,truncate')
      and not has_column_privilege('vault_oracle_writer','vault_oracle.baselines','game_id','update');
  `),
    "t\nt\n6\nt",
  );
}

test("SCRAM failure, refused TCP and stalled handshake never reach work", async () => {
  lab.shell("nc -l -p 5545 -e /bin/sleep 5 >/dev/null 2>&1 </dev/null &");
  for (const [options, code] of [
    [{ bad: true }, "28P01"],
    [{ port: 5544 }, "ECONNREFUSED"],
    [{ port: 5545 }, "ETIMEDOUT"],
  ]) {
    const client = slot(lab, options);
    const start = performance.now();
    await assert.rejects(
      client.transaction(() => assert.fail()),
      { code },
    );
    if (code === "ETIMEDOUT") assert.ok(performance.now() - start >= 1800);
    assert.equal(client.metrics[0].state, "discarded");
  }
});

test("reused session resets role and scope, and failed work discards it", async () => {
  const db = slot(lab);
  committed(await execute(db, 1, 1), 1);
  await db.assertIdle();
  await db.transaction(async (tx) => {
    assert.deepEqual(
      (await tx.query("select revision from vault_oracle.baselines")).rows,
      [],
    );
    await tx.query("reset role");
    assert.deepEqual((await tx.query("select current_user='fixture'")).rows, [
      { revision: "t" },
    ]);
  });
  assert.equal(db.opens, 1);
  await assert.rejects(
    db.transaction((tx) => tx.query("select * from vault_oracle.events")),
    { code: "42501" },
  );
  committed(await execute(db, 1, 1), 1);
  assert.equal(db.opens, 2);
  assert.deepEqual(
    db.metrics.map((m) => m.state),
    ["returned", "returned", "discarded", "returned"],
  );
  for (const m of db.metrics)
    assert.deepEqual(Object.keys(m).sort(), [
      "durationMs",
      "expired",
      "stage",
      "state",
    ]);
});

test("idle expiry and server restart invalidate previously returned slots", async () => {
  for (const restart of [false, true]) {
    const db = slot(lab, { idle: restart ? 0 : 300 });
    committed(await execute(db, 2, 1), 1);
    if (restart) lab.restart();
    else await delay(650);
    committed(await execute(db, 2, 1), 1);
    assert.equal(db.opens, 2);
    assert.equal(db.metrics[1].state, "discarded");
    await db.close();
  }
});

test("transport deadline destroys the socket; statement and transaction limits end work", async () => {
  for (const [setting, deadline, code] of [
    ["", 300, "08006"],
    ["statement_timeout", 10000, "57014"],
    ["transaction_timeout", 10000, "08006"],
  ]) {
    const db = slot(lab, { deadline });
    await assert.rejects(
      db.transaction(async (tx) => {
        if (setting) await tx.query("set local " + setting + "='200ms'");
        await tx.query("select pg_advisory_xact_lock(55)");
        await tx.query("select pg_sleep(1)");
      }),
      { code },
    );
    assert.equal(db.metrics[0].expired, !setting);
    assert.equal(db.metrics[0].state, "discarded");
    await delay(1050);
    assert.equal(
      lab.sql("select count(*) from pg_locks where locktype='advisory'"),
      "0",
    );
  }
});

test("TCP client crash after head write retries the full transaction once", async () => {
  const db = slot(lab);
  committed(await execute(db, 3, 1), 1);
  let interrupted = false;
  const fault = {
    transaction: (work) =>
      db.transaction((tx) =>
        work({
          async query(sql, params) {
            const result = await tx.query(sql, params);
            if (!interrupted && sql.startsWith("update vault_oracle")) {
              interrupted = true;
              db.signal("KILL");
            }
            return result;
          },
        }),
      ),
  };
  committed(await execute(fault, 3, 2, 2028), 2);
  assert.equal(db.opens, 2);
  assert.equal(
    lab.sql("select count(*) from vault_oracle.events where game_id=3"),
    "1",
  );
});

test("disconnect before COMMIT rolls back and probes absence", async () => {
  const db = slot(lab);
  let cut = true;
  const fault = {
    transaction: (work) =>
      db.transaction(async (tx) => {
        const result = await work(tx);
        if (cut) {
          cut = false;
          db.signal("KILL");
        }
        return result;
      }),
  };
  assert.deepEqual(await execute(fault, 4, 1), {
    status: "not-applied",
    reason: "commit-absent",
    retryable: true,
  });
  committed(await execute(db, 4, 1), 1);
});

for (const lost of [false, true])
  test(
    lost
      ? "committed, TCP client killed before reading reply"
      : "backend terminated inside deferred COMMIT",
    async () => {
      const db = slot(lab);
      const game = lost ? 6 : 5;
      committed(await execute(db, game, 1), 1);
      lab.sql(`create function pause_commit() returns trigger language plpgsql as $$
    begin perform pg_sleep(1.6); return new; end $$;
    create constraint trigger pause_commit after insert on vault_oracle.events
    deferrable initially deferred for each row execute function pause_commit();`);
      const pending = execute(db, game, 2, 2028);
      try {
        const waiting = `from pg_stat_activity where application_name='${db.name}' and wait_event='PgSleep' and lower(query) like 'commit%'`;
        for (let i = 0; ; i++) {
          if (lab.sql("select count(*) " + waiting) === "1") break;
          assert.ok(i < 20);
          await delay(35);
        }
        if (lost) {
          db.signal("STOP");
          for (let i = 0; ; i++) {
            if (
              lab.sql(
                "select revision from vault_oracle.baselines where game_id=" +
                  game,
              ) === "2"
            )
              break;
            assert.ok(i < 25);
            await delay(60);
          }
        } else
          assert.equal(
            lab.sql("select pg_terminate_backend(pid,5000) " + waiting),
            "t",
          );
      } finally {
        if (lost) db.signal("KILL");
        lab.sql("drop function pause_commit() cascade;");
      }
      const outcome = await pending;
      if (lost) committed(outcome, 2, true);
      else assert.equal(outcome.reason, "commit-absent");
      assert.equal(db.opens, 2);
      assert.equal(
        lab.sql(
          "select count(*) from vault_oracle.receipts where game_id=" + game,
        ),
        lost ? "2" : "1",
      );
    },
  );

test("four writers serialize the same game and run independent streams concurrently", async () => {
  const workers = Array.from({ length: 4 }, () => slot(lab));
  await Promise.all(workers.map((db, i) => execute(db, 10 + i, 1)));
  const start = performance.now();
  await Promise.all(
    workers.map(async (db, i) => {
      for (let n = 2; n <= 51; n++)
        committed(await execute(db, 10 + i, n, 2027 + (n % 2)), n);
    }),
  );
  console.log(
    "200 parallel-stream transactions ms",
    Math.round(performance.now() - start),
  );
  const [holder, ...others] = workers;
  const entered = Promise.withResolvers(),
    release = Promise.withResolvers();
  const first = execute(
    {
      transaction: (work) =>
        holder.transaction(async (tx) => {
          const value = await work(tx);
          entered.resolve();
          await release.promise;
          return value;
        }),
    },
    10,
    52,
    2029,
  );
  await Promise.race([entered.promise, first]);
  const waits = [];
  const competitors = others.map((db) =>
    execute(
      {
        transaction: (work) =>
          db.transaction((tx) =>
            work({
              async query(sql, args) {
                const start = performance.now();
                const result = await tx.query(sql, args);
                if (sql.includes("pg_advisory_xact_lock"))
                  waits.push(Math.round(performance.now() - start));
                return result;
              },
            }),
          ),
      },
      10,
      52,
      2029,
    ),
  );
  try {
    await delay(180);
    assert.equal(
      lab.sql(
        "select count(*) from pg_locks where locktype='advisory' and not granted",
      ),
      "3",
    );
  } finally {
    release.resolve();
  }
  for (const result of await Promise.all([first, ...competitors]))
    committed(result, 52);
  assert.equal(waits.length, 3);
  console.log("blocked lock calls ms", waits);
  assert.equal(
    lab.sql("select count(*) from vault_oracle.receipts where game_id=10"),
    "52",
  );
});

function fingerprint(db) {
  return ["baselines", "events", "receipts"].map((table) =>
    db.shell(
      `set -o pipefail; psql -XqAt -h /tmp -U postgres -v ON_ERROR_STOP=1 -c "copy (select * from vault_oracle.${table} order by 1,2,3,4) to stdout" | sha256sum`,
    ),
  );
}
const schema = (db) =>
  db
    .shell("pg_dump -h /tmp -U postgres -n vault_oracle --schema-only postgres")
    .split("\n")
    .filter((line) => !line.includes("restrict "))
    .join("\n");

function load(db, lo, hi) {
  // One synthetic year per game. Each update advances a receipt and one event.
  db.sql(`insert into vault_oracle.baselines
    select 'igdb',g,1,1700000000001,'[{"sourceId":11,"platformId":6,"regionId":8,"precision":"year","value":"2027"}]'
    from generate_series(${lo},${hi}) g;`);
  for (const revision of [2, 3]) {
    const next = 2026 + revision;
    const start = performance.now();
    const count = db.sql(`begin;
      update vault_oracle.baselines set revision=${revision},observed_ms=1700000000000+${revision},
        records=jsonb_set(records,'{0,value}','"${next}"') where game_id between ${lo} and ${hi};
      with added as (
        insert into vault_oracle.events
        select source,game_id,revision,1,observed_ms,
          'igdb:'||game_id||':'||observed_ms||':delayed:11:11','delayed',
          jsonb_set(records->0,'{value}','"${next - 1}"'),records->0
        from vault_oracle.baselines where game_id between ${lo} and ${hi} returning 1
      ) select count(*) from added;
      commit;`);
    assert.equal(Number(count), hi - lo + 1);
    console.log(
      "head + receipt + event batch",
      count,
      "ms",
      Math.round(performance.now() - start),
    );
  }
  db.sql(
    "analyze vault_oracle.baselines; analyze vault_oracle.events; analyze vault_oracle.receipts;",
  );
  const plan = JSON.parse(
    db.sql(`explain (analyze,buffers,format json)
    select revision,records from vault_oracle.baselines where source='igdb' and game_id=${hi};`),
  )[0];
  assert.equal(plan.Plan["Actual Rows"], 1);
  const eventPlan = JSON.parse(
    db.sql(`begin;
    explain (analyze,format json) insert into vault_oracle.events
    select source,game_id,4,1,1700000000004,'igdb:'||game_id||':1700000000004:delayed:11:11','delayed',
      records->0,jsonb_set(records->0,'{value}','"2030"') from vault_oracle.baselines where game_id=${hi} and source='igdb';
    rollback;`),
  )[0];
  const sizes =
    db.sql(`select (select count(*) from vault_oracle.baselines),(select count(*) from vault_oracle.events),
    (select count(*) from vault_oracle.receipts),sum(pg_indexes_size(oid)),pg_database_size(current_database()),
    pg_total_relation_size('vault_oracle.receipts') from pg_class where relnamespace='vault_oracle'::regnamespace and relkind='r';`);
  assert.equal(
    sizes.split("|").slice(0, 3).join("|"),
    [hi, 2 * hi - 1, 3 * hi].join("|"),
  );
  // Separate allocated table and index bytes; pg_database_size already
  // includes both. Use the same populated database as the restore rehearsal.
  if (hi === 50000) {
    const breakdown = JSON.parse(
      db.sql(`select json_object_agg(relname, json_build_array(
        pg_table_size(oid),pg_indexes_size(oid))) from pg_class
        where relnamespace='vault_oracle'::regnamespace and relkind='r'`),
    );
    const [, , , indexes, database, receipts] = sizes.split("|").map(Number);
    const parts = Object.values(breakdown);
    assert.deepEqual(Object.keys(breakdown).sort(), [
      "baselines",
      "events",
      "receipts",
    ]);
    assert.equal(
      parts.reduce((sum, [, index]) => sum + index, 0),
      indexes,
    );
    assert.equal(breakdown.receipts[0] + breakdown.receipts[1], receipts);
    const other =
      database - parts.reduce((sum, [heap, index]) => sum + heap + index, 0);
    assert.ok(other >= 0);
    console.log(
      "50k table/index bytes",
      breakdown,
      "other database bytes",
      other,
    );
  }
  console.log(
    "games|events|receipts|index|database|receipt total",
    sizes,
    "lookup/insert ms",
    plan["Execution Time"],
    eventPlan["Execution Time"],
  );
}

test("fresh cluster restores 50k heads, ACLs, receipts and ordered changes", async () => {
  const source = cluster();
  let target;
  try {
    source.sql(
      [
        migration("0019_oracle_monitoring"),
        writer,
        migration("0021_oracle_receipts"),
      ].join("\n"),
    );
    source.login();
    const original = slot(source);
    committed(await execute(original, 1, 1), 1);
    committed(await execute(original, 1, 2), 2);
    committed(await execute(original, 1, 4, 2028), 3);
    await source.clean();
    source.sql("drop role fixture;");
    checkAccess(source);
    let lo = 2;
    for (const hi of [1000, 10000, 50000]) {
      load(source, lo, hi);
      lo = hi + 1;
    }
    const before = fingerprint(source);
    const dump = source.shell(
      "pg_dump -h /tmp -U postgres -n vault_oracle postgres",
    );
    target = cluster();
    assert.equal(
      target.sql(
        "select count(*) from pg_roles where rolname='vault_oracle_writer'",
      ),
      "0",
    );
    // A schema archive includes grants and policies, not the cluster principal.
    target.sql(writer.match(/create role vault_oracle_writer[^;]+;/)[0]);
    const start = performance.now();
    target.shell(
      "psql -Xq -1 -h /tmp -U postgres -v ON_ERROR_STOP=1",
      dump + "\n",
    );
    console.log("restore ms", Math.round(performance.now() - start));
    checkAccess(target);
    assert.equal(schema(target), schema(source));
    assert.deepEqual(fingerprint(target), before);
    target.login();
    const restored = slot(target);
    committed(await execute(restored, 1, 4, 2028), 3);
    committed(await verifyReleaseCommit(restored, sample(1, 2)), 2, true);
    assert.equal(
      (await verifyReleaseCommit(restored, sample(1, 3))).status,
      "review",
    );
    assert.equal(
      (await verifyReleaseCommit(restored, sample(1, 5))).status,
      "review",
    );
    assert.equal((await execute(restored, 1, 2)).reason, "stale");
    await restored.transaction(async (tx) => {
      assert.equal(
        (await tx.query("select revision from vault_oracle.receipts")).rows
          .length,
        0,
      );
      await tx.query("set local vault_oracle.game_id='1'");
      assert.equal(
        (await tx.query("select revision from vault_oracle.receipts")).rows
          .length,
        3,
      );
    });
    committed(await execute(restored, 1, 5, 2029), 4);
    committed(await execute(restored, 1, 5, 2029), 4);
    assert.equal(
      target.sql(
        "select string_agg(revision::text,',' order by revision) from vault_oracle.events where game_id=1; select count(*) from vault_oracle.receipts where game_id=1;",
      ),
      "3,4\n4",
    );
    await target.clean();
    target.sql("drop role fixture;");
    checkAccess(target);
  } finally {
    target?.stop();
    source.stop();
  }
});
