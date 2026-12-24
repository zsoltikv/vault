// Explicit, offline-only suite. No host files, existing DB or network endpoints.
import { executeRelease } from "../../supabase/functions/_shared/release-execution.ts";
import { syntheticProvider } from "../../supabase/functions/_shared/release-provider.ts";
import console from "node:console";
import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { persistObservation } from "../../supabase/functions/_shared/release-store.ts";

const local = ["--host", "unix:///var/run/docker.sock"];
const image = "public.ecr.aws/supabase/postgres:17.12.0.009";
const docker = (args, input) =>
  execFileSync("docker", [...local, ...args], {
    encoding: "utf8",
    input,
    timeout: 60000,
  });
let id;
const psql = ["psql", "-X", "-qAt", "-h", "/tmp", "-U", "postgres"];
function sql(input, database = "postgres") {
  return docker(
    ["exec", "-i", id, ...psql, "-d", database, "-v", "ON_ERROR_STOP=1"],
    input,
  ).trim();
}

before(() => {
  id = docker([
    "run",
    "--rm",
    "--pull=never",
    "-d",
    "--network",
    "none",
    "--user",
    "postgres",
    "--entrypoint",
    "/bin/sh",
    image,
    "-ec",
    'export PATH="$(dirname "$(readlink -f "$(command -v psql)")"):$PATH"; ' +
      "initdb -D /tmp/cluster --auth=trust --no-locale -E UTF8 >/dev/null; " +
      "exec postgres -D /tmp/cluster -k /tmp -c listen_addresses= -c statement_timeout=20000",
  ]).trim();
  docker([
    "exec",
    id,
    "/bin/sh",
    "-ec",
    "for i in $(seq 1 200); do pg_isready -h /tmp -U postgres >/dev/null && exit 0; sleep 0.1; done; exit 1",
  ]);
  const dir = "supabase/migrations";
  const chain = readdirSync(dir)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => readFileSync(dir + "/" + file, "utf8"))
    .join("\n");
  sql(
    "create role anon; create role authenticated; create role service_role bypassrls; " +
      "create schema auth; create table auth.users(id uuid primary key); " +
      "create table auth.identities(user_id uuid references auth.users, provider text, provider_id text); " +
      "create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;\n" +
      chain,
  );
  console.log("PostgreSQL", sql("show server_version;"));
});
after(() => {
  if (id) docker(["stop", "-t", "5", id]);
});

// psql 17 extended-protocol binding; this test transport accepts only the
// single-column results and synthetic values used by the store.
function connection(onCommit = async () => {}, database = "postgres") {
  return {
    async transaction(work) {
      const client = spawn(
        "docker",
        [...local, "exec", "-i", id, ...psql, "-d", database],
        { stdio: ["pipe", "pipe", "pipe"] },
      );
      let errors = "";
      client.stderr.on("data", (chunk) => {
        errors += chunk;
      });
      const lines = createInterface({ input: client.stdout })[
        Symbol.asyncIterator
      ]();
      async function query(statement, params = []) {
        const args = params.map((value) => {
          assert.doesNotMatch(String(value), /['\\\r\n]/);
          return "'" + value + "'";
        });
        client.stdin.write(
          statement +
            "\n" +
            (args.length ? "\\bind " + args.join(" ") + "\n" : "") +
            "\\g\n\\echo END :SQLSTATE\n",
        );
        const rows = [];
        for (;;) {
          const line = await lines.next();
          if (line.done) throw new Error("session closed: " + errors);
          if (line.value.startsWith("END ")) {
            if (line.value !== "END 00000")
              throw Object.assign(new Error(line.value + " " + errors), {
                code: line.value.slice(4),
              });
            return { rows };
          }
          if (line.value.startsWith("{"))
            rows.push({ head: JSON.parse(line.value) });
          else if (line.value) rows.push({ revision: line.value });
        }
      }
      try {
        await query("begin");
        const result = await work({ query });
        await onCommit();
        await query("commit");
        return result;
      } catch (error) {
        if (client.exitCode === null && !client.stdout.readableEnded)
          await query("rollback");
        throw error;
      } finally {
        client.stdin.end();
      }
    },
  };
}

function sample(gameId, t, y) {
  return {
    gameId,
    source: "igdb",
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
function history(game, database) {
  return JSON.parse(
    sql(
      "select json_build_array(b.revision,b.records->0->>'value'," +
        "coalesce((select json_agg(kind order by revision,event_position) from vault_oracle.events where game_id=b.game_id),'[]')) " +
        "from vault_oracle.baselines b where b.game_id=" +
        game +
        ";",
      database,
    ),
  );
}
const db = connection();

// Pause after both writes. Require a real ungranted transaction lock on
// the second backend, not a timing assumption or just Promise.all().
async function race(first, second, expectedError) {
  const entered = Promise.withResolvers();
  const gate = Promise.withResolvers();
  const writer = persistObservation(
    connection(async () => {
      entered.resolve();
      await gate.promise;
    }),
    first,
  );
  await Promise.race([entered.promise, writer]);
  const other = persistObservation(db, second);
  const outcome = expectedError
    ? assert.rejects(other, new RegExp(expectedError))
    : other;
  try {
    for (let i = 0; i < 60; i++) {
      if (
        sql(
          "select count(*) from pg_locks where locktype='advisory' and not granted and cardinality(pg_blocking_pids(pid))>0;",
        ) === "1"
      )
        return;
      await delay(30);
    }
    assert.fail("contender did not block");
  } finally {
    gate.resolve();
    await Promise.all([writer, outcome]);
  }
}

test("simultaneous initial and repeated identical writers commit once", async () => {
  for (const t of [1, 2]) {
    const input = sample(1, t, 2026 + t);
    await race(input, input);
  }
  assert.deepEqual(history(1), [2, "2028", ["delayed"]]);
});
test("different inputs compare against the committed predecessor", async () => {
  await persistObservation(db, sample(2, 1, 2027));
  await race(sample(2, 2, 2028), sample(2, 3, 2027));
  await persistObservation(db, sample(2, 4, 2028));
  assert.deepEqual(history(2), [4, "2028", ["delayed", "advanced", "delayed"]]);
});
test("a newer winner fences stale and same-time conflicting writers", async () => {
  await race(sample(3, 3, 2029), sample(3, 2, 2028), "stale");
  await race(sample(3, 4, 2030), sample(3, 4, 2027), "time-conflict");
  assert.deepEqual(history(3), [2, "2030", ["delayed"]]);
});
test("another game can commit independently while the first is uncommitted", async () => {
  await persistObservation(
    connection(async () => {
      await persistObservation(db, sample(5, 1, 2028));
      assert.deepEqual(history(5), [1, "2028", []]);
      assert.equal(
        sql("select count(*) from vault_oracle.baselines where game_id=4;"),
        "0",
      );
    }),
    sample(4, 1, 2027),
  );
});
test("terminating a backend after both writes rolls back; identical retry succeeds", async () => {
  await persistObservation(db, sample(6, 1, 2027));
  const next = sample(6, 2, 2028);
  const killed = connection(async () => {
    assert.deepEqual(history(6), [1, "2027", []]);
    assert.equal(
      sql(
        "select pg_terminate_backend(pid,5000) from pg_locks where locktype='advisory' and granted;",
      ),
      "t",
    );
  });
  await assert.rejects(persistObservation(killed, next), /session closed/);
  assert.deepEqual(history(6), [1, "2027", []]);
  await persistObservation(db, next);
  await persistObservation(db, next);
  assert.deepEqual(history(6), [2, "2028", ["delayed"]]);
});
for (const [table, action, game] of [
  ["baselines", "update", 7],
  ["events", "insert", 8],
]) {
  test(
    "database " + action + " failure aborts all writes and allows retry",
    async () => {
      await persistObservation(db, sample(game, 1, 2027));
      sql(
        "create function fail_write() returns trigger language plpgsql as $$ begin raise exception 'fault'; end $$; " +
          "create trigger fault after " +
          action +
          " on vault_oracle." +
          table +
          " for each row execute function fail_write();",
      );
      try {
        await assert.rejects(
          persistObservation(db, sample(game, 2, 2028)),
          /P0001/,
        );
        assert.deepEqual(history(game), [1, "2027", []]);
      } finally {
        sql("drop function fail_write() cascade;");
      }
      await persistObservation(db, sample(game, 2, 2028));
      assert.deepEqual(history(game), [2, "2028", ["delayed"]]);
    },
  );
}
test("a duplicate event ID at a different position is rejected by PostgreSQL", () => {
  sql(
    "do $$ begin insert into vault_oracle.events select source,game_id,revision+5,event_position,observed_ms,event_id,kind,prior,current_record " +
      "from vault_oracle.events where game_id=1; raise exception 'duplicate accepted'; exception when unique_violation then null; end $$;",
  );
  assert.deepEqual(history(1), [2, "2028", ["delayed"]]);
});

test("a deferred constraint failure at COMMIT is not reported as success", async () => {
  await persistObservation(db, sample(9, 1, 2027));
  sql(
    "create function fail_commit() returns trigger language plpgsql as $$ begin raise exception 'commit fault'; end $$; " +
      "create constraint trigger fault after insert on vault_oracle.events deferrable initially deferred for each row execute function fail_commit();",
  );
  try {
    await assert.rejects(persistObservation(db, sample(9, 2, 2028)), /P0001/);
    assert.deepEqual(history(9), [1, "2027", []]);
  } finally {
    sql("drop function fail_commit() cascade;");
  }
  await persistObservation(db, sample(9, 2, 2028));
  assert.deepEqual(history(9), [2, "2028", ["delayed"]]);
});

function assertPrivate(database) {
  const check = `select bool_and(c.relrowsecurity and not has_schema_privilege(r.rolname,'vault_oracle','usage')
      and not has_table_privilege(r.rolname,c.oid,'select,insert,update,delete,truncate')
      and not has_function_privilege(r.rolname,'vault_oracle.valid_records(jsonb)','execute'))
      and count(*)=36
    from pg_class c cross join pg_roles r
    where c.relnamespace='vault_oracle'::regnamespace and c.relkind='r'
      and r.rolname in ('anon','authenticated','service_role');`;
  assert.equal(sql(check, database), "t");
}
test("browser roles and BYPASSRLS service role have no ACL access", () =>
  assertPrivate("postgres"));

test("single-snapshot schema dump restores to a fresh DB and resumes", async () => {
  const dump = docker([
    "exec",
    id,
    "/bin/sh",
    "-ec",
    '"$(dirname "$(readlink -f "$(command -v psql)")")/pg_dump" -h /tmp -U postgres -n vault_oracle postgres',
  ]);
  sql("create database recovered;");
  sql("begin;\n" + dump + "\ncommit;", "recovered");
  assertPrivate("recovered");
  const allRows =
    "select jsonb_agg(b order by source,game_id) from vault_oracle.baselines b; " +
    "select jsonb_agg(e order by source,game_id,revision,event_position) from vault_oracle.events e;";
  assert.equal(sql(allRows, "recovered"), sql(allRows));
  const restored = connection(undefined, "recovered");
  assert.deepEqual(
    (await persistObservation(restored, sample(2, 4, 2028))).changes,
    [],
  );
  await persistObservation(restored, sample(2, 5, 2027));
  assert.deepEqual(history(2, "recovered"), [
    5,
    "2027",
    ["delayed", "advanced", "delayed", "advanced"],
  ]);
});

// Phase 6: only the isolated test harness can assume the NOLOGIN role.
function restricted(session = connection()) {
  return {
    transaction: (work) =>
      session.transaction(async (tx) => {
        await tx.query("set local role vault_oracle_writer");
        return work(tx);
      }),
  };
}
function execute(session, game, t, year) {
  const { source, gameId, observedAt, ...payload } = sample(game, t, year);
  return executeRelease(
    session,
    syntheticProvider({ source, gameId, ...payload }),
    { source, gameId, observedAt },
  );
}

test("writer executes the synthetic pipeline with ordered recurrence and scoped RLS", async () => {
  const writer = restricted();
  for (const [t, y] of [2027, 2028, 2027, 2028].entries()) {
    const result = await execute(writer, 21, t, y);
    assert.deepEqual(result, {
      status: "committed",
      revision: String(t + 1),
      reconciled: false,
    });
    assert.deepEqual(await execute(writer, 21, t, y), result);
  }
  assert.deepEqual(history(21), [
    4,
    "2028",
    ["delayed", "advanced", "delayed"],
  ]);
  await writer.transaction(async (tx) => {
    assert.equal(
      (await tx.query("select revision from vault_oracle.baselines")).rows
        .length,
      0,
    );
    await tx.query("set local vault_oracle.game_id='21'");
    assert.deepEqual(
      (await tx.query("select revision from vault_oracle.baselines")).rows,
      [{ revision: "4" }],
    );
  });
  for (const statement of [
    "select event_id from vault_oracle.events",
    "delete from vault_oracle.events",
    "update vault_oracle.baselines set game_id=42",
    "insert into vault_oracle.baselines values ('igdb',44,1,1,'[]')",
    "insert into vault_oracle.events values ('igdb',21,99,1,1,'igdb:21:1:removed:11:','removed','{}',null)",
  ]) {
    await assert.rejects(
      writer.transaction(async (tx) => {
        await tx.query("set local vault_oracle.game_id='21'");
        await tx.query(statement);
      }),
      /42501/,
    );
  }
});

test("anon, authenticated and service sessions cannot assume the role, write or invoke the executor", async () => {
  for (const role of ["anon", "authenticated", "service_role"]) {
    const unprivileged = {
      transaction: (work) =>
        db.transaction(async (tx) => {
          await tx.query("set local session authorization " + role);
          return work(tx);
        }),
    };
    for (const statement of [
      "set role vault_oracle_writer",
      "insert into vault_oracle.baselines values ('igdb',22,1,1,'[]')",
    ]) {
      await assert.rejects(
        unprivileged.transaction((tx) => tx.query(statement)),
        /42501/,
      );
    }
    assert.deepEqual(await execute(unprivileged, 22, 1, 2027), {
      status: "not-applied",
      reason: "forbidden",
      retryable: false,
    });
  }
  assert.equal(
    sql("select count(*) from vault_oracle.baselines where game_id=22;"),
    "0",
  );
});

test("real lock timeout is bounded, rolls back and never overtakes the holder", async () => {
  let attempts = 0;
  const contender = {
    transaction: (work) => {
      attempts++;
      return restricted().transaction(work);
    },
  };
  const holder = restricted(
    connection(async () => {
      assert.deepEqual(await execute(contender, 23, 2, 2028), {
        status: "not-applied",
        reason: "database-timeout",
        retryable: true,
      });
      assert.equal(attempts, 2);
    }),
  );
  assert.equal((await execute(holder, 23, 1, 2027)).status, "committed");
  assert.deepEqual(history(23), [1, "2027", []]);
  await execute(restricted(), 23, 2, 2028);
  assert.deepEqual(history(23), [2, "2028", ["delayed"]]);
});

test("successful COMMIT with missing acknowledgement probes through a fresh session", async () => {
  await execute(restricted(), 24, 1, 2027);
  let attempts = 0;
  const ambiguous = {
    async transaction(work) {
      const result = await restricted().transaction(work);
      if (++attempts === 1) throw new Error("ack lost");
      return result;
    },
  };
  assert.deepEqual(await execute(ambiguous, 24, 2, 2028), {
    status: "committed",
    revision: "2",
    reconciled: true,
  });
  assert.equal(attempts, 2);
  assert.deepEqual(history(24), [2, "2028", ["delayed"]]);
});

test("server transaction timeout before COMMIT proves absence before explicit retry", async () => {
  await execute(restricted(), 25, 1, 2027);
  let attempts = 0;
  const expired = {
    transaction: (work) => {
      const session =
        ++attempts === 1 ? connection(() => delay(8400)) : connection();
      return restricted(session).transaction(work);
    },
  };
  assert.deepEqual(await execute(expired, 25, 2, 2028), {
    status: "not-applied",
    reason: "commit-absent",
    retryable: true,
  });
  assert.equal(attempts, 2);
  assert.deepEqual(history(25), [1, "2027", []]);
  await execute(restricted(), 25, 2, 2028);
  assert.deepEqual(history(25), [2, "2028", ["delayed"]]);
});

test("measure synthetic heap, indexes and lookup plans in a separate empty database", () => {
  const schema = docker([
    "exec",
    id,
    "/bin/sh",
    "-ec",
    '"$(dirname "$(readlink -f "$(command -v psql)")")/pg_dump" -h /tmp -U postgres --schema-only -n vault_oracle postgres',
  ]);
  sql("create database sizing;");
  sql(schema, "sizing");
  const measure = sql(
    readFileSync("tests/database/release-capacity.sql", "utf8"),
    "sizing",
  );
  console.log("Capacity:", measure);
  for (const [name, query] of [
    [
      "baseline",
      "select revision,records from vault_oracle.baselines where source='igdb' and game_id=501",
    ],
    [
      "history",
      "select * from vault_oracle.events where source='igdb' and game_id=501 order by revision desc,event_position desc limit 20",
    ],
  ]) {
    const plan = JSON.parse(
      sql("explain (analyze,buffers,format json) " + query + ";", "sizing"),
    )[0].Plan;
    console.log(
      name,
      plan["Actual Rows"],
      plan["Shared Hit Blocks"],
      plan["Shared Read Blocks"],
      plan["Index Name"] ?? plan.Plans?.[0]?.["Index Name"],
    );
    assert.equal(plan["Actual Rows"], name === "baseline" ? 1 : 10);
  }
});
