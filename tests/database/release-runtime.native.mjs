import { environmentTests } from "./release-environment.mjs";
import {
  registerRun,
  runSeries,
  inspectRun,
  discoverRuns,
} from "../../server/oracle/run.ts";
import process from "node:process";
import { URL } from "node:url";
import assert from "node:assert/strict";
import { execFileSync, fork, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { after, afterEach, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { performance } from "node:perf_hooks";
import {
  createLocalRuntime,
  incarnationSQL,
} from "../../server/oracle/runtime.ts";
import {
  executeRelease,
  verifyReleaseCommit,
} from "../../supabase/functions/_shared/release-execution.ts";
import { syntheticProvider } from "../../supabase/functions/_shared/release-provider.ts";
import { cluster } from "./release-lab.mjs";
import {
  registerBatch,
  inspectBatch,
  runBatch,
  confirmBatchRollback,
} from "../../server/oracle/batch.ts";

const labPin = () => db.sql("select " + incarnationSQL);
const scratch = mkdtempSync(tmpdir() + "/oracle-tls-");
const ssl = (...args) =>
  execFileSync("openssl", args, { cwd: scratch, stdio: "ignore" });
const password = () => randomBytes(32).toString("hex");
const runtimes = new Set();
let db, relay, config;
let connections = 0;
const sockets = new Set();
let stall = false;
const replies = new Map();
function serveCertificate(days) {
  ssl(
    "x509",
    "-req",
    "-in",
    "server.csr",
    "-CA",
    "root.crt",
    "-CAkey",
    "root.key",
    "-CAcreateserial",
    "-days",
    String(days),
    "-extfile",
    "extensions",
    "-out",
    "server.crt",
  );
  db.shell(
    "umask 077; cat >/tmp/data/server.crt",
    readFileSync(scratch + "/server.crt"),
  );
  db.restart();
}
function provision(secret) {
  db.sql(`create role oracle_runtime login noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit 2 password '${secret}';
    grant vault_oracle_writer to oracle_runtime with inherit false, set true;`);
  db.shell(
    "umask 077; cat >/tmp/data/server.key",
    readFileSync(scratch + "/server.key"),
  );
  db.shell(`printf 'local all postgres trust\\nhostssl postgres oracle_runtime 127.0.0.1/32 scram-sha-256\\n' >/tmp/data/pg_hba.conf
    echo "ssl=on" >> /tmp/data/postgresql.conf`);
  serveCertificate(1);
}

before(async () => {
  db = cluster({ scale: process.env.ORACLE_SCALE === "1" });
  const chain = readdirSync("supabase/migrations")
    .filter(
      (f) => process.env.ORACLE_UPGRADE_SCALE !== "1" || f < "202612240024",
    )
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync("supabase/migrations/" + f, "utf8"))
    .join("\n");
  db.sql(`create schema auth;
    create table auth.users(id uuid primary key);
    create table auth.identities(user_id uuid references auth.users, provider text, provider_id text);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    ${chain}`);
  const secret = password();

  for (const ca of ["root", "other"])
    ssl(
      "req",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-x509",
      "-days",
      "2",
      "-subj",
      "/CN=" + ca,
      "-keyout",
      ca + ".key",
      "-out",
      ca + ".crt",
    );
  ssl(
    "req",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-subj",
    "/CN=oracle.test",
    "-keyout",
    "server.key",
    "-out",
    "server.csr",
  );
  writeFileSync(
    scratch + "/extensions",
    "subjectAltName=DNS:oracle.test\nextendedKeyUsage=serverAuth\n",
  );
  provision(secret);
  // Byte relay into the network-none namespace. No TLS termination or SQL parsing.
  relay = createServer((socket) => {
    connections++;
    sockets.add(socket);
    socket.on("error", () => socket.destroy());
    socket.on("close", () => sockets.delete(socket));
    if (stall) return;
    const nc = spawn(
      "docker",
      [
        "--host",
        "unix:///var/run/docker.sock",
        "exec",
        "-i",
        db.id,
        "nc",
        "127.0.0.1",
        "5432",
      ],
      { stdio: ["pipe", "pipe", "ignore"] },
    );
    nc.stdin.on("error", () => socket.destroy());
    socket.pipe(nc.stdin);
    replies.set(socket, nc.stdout);
    socket.on("close", () => replies.delete(socket));
    nc.stdout.pipe(socket);
    socket.on("close", () => nc.stdin.end());
    nc.on("close", () => socket.destroy());
  });
  relay.listen(0, "127.0.0.1");
  await once(relay, "listening");
  config = {
    mode: "local-synthetic",
    primaryPin: labPin(),
    connectionMode: "direct",
    hostname: "oracle.test",
    port: relay.address().port,
    caFile: scratch + "/root.crt",
    password: secret,
  };
});
afterEach(async () => {
  for (const runtime of runtimes) await runtime.stop();
  runtimes.clear();
  if (!db) return;
  for (let i = 0; i < 30; i++) {
    if (
      db.sql(
        "select count(*) from pg_stat_activity where usename='oracle_runtime'; select count(*) from pg_locks where locktype='advisory'",
      ) === "0\n0"
    )
      return;
    await delay(50);
  }
  assert.fail("leaked backend or lock");
});
after(() => {
  for (const socket of sockets) socket.destroy();
  relay?.close();
  db?.stop();
  rmSync(scratch, { recursive: true, force: true });
});
function open(overrides = {}, metrics = []) {
  const runtime = createLocalRuntime({ ...config, ...overrides }, (metric) =>
    metrics.push(metric),
  );
  runtimes.add(runtime);
  return runtime;
}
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
function execute(database, ...args) {
  const input = sample(...args);
  return executeRelease(database, syntheticProvider(input), input);
}
const scalar = async (tx, sql, params = []) =>
  (await tx.query(sql, params)).rows[0]?.revision;

test("Node + libpq: verified TLS, bound values, pinned backend, reuse and local RLS", async () => {
  const { database } = open();
  const pid = await database.transaction(async (tx) => {
    const first = await scalar(tx, "select pg_backend_pid()");
    assert.match(first, /^[0-9]+$/);
    assert.equal(db.sql("select ssl from pg_stat_ssl where pid=" + first), "t");
    const text = "quotes ' and \\ ; $2";
    assert.equal(await scalar(tx, "select $1::text", [text]), text);
    assert.equal(
      await scalar(tx, "select current_user"),
      "vault_oracle_writer",
    );
    assert.equal(await scalar(tx, "select pg_backend_pid()"), first);
    return first;
  });
  assert.equal((await execute(database, 1, 1)).revision, "1");
  await database.transaction(async (tx) => {
    assert.equal(await scalar(tx, "select pg_backend_pid()"), pid);
    assert.equal(
      await scalar(tx, "select count(*) from vault_oracle.baselines"),
      "0",
    );
    await tx.query("set local vault_oracle.game_id='1'");
    assert.equal(
      await scalar(tx, "select count(*) from vault_oracle.baselines"),
      "1",
    );
  });
});

test("wrong CA, hostname, password, expired leaf and stalled handshake fail closed", async () => {
  const metrics = [];
  async function denied(options) {
    const runtime = open(options, metrics);
    await assert.rejects(
      runtime.database.transaction(() => assert.fail()),
      { code: "connect" },
    );
    await runtime.stop();
  }
  await denied({ hostname: "wrong.test" });
  await denied({ caFile: scratch + "/other.crt" });
  await denied({ password: password() });
  try {
    serveCertificate(-1);
    await denied({});
  } finally {
    serveCertificate(1);
    config.primaryPin = labPin();
  }
  stall = true;
  const start = performance.now();
  try {
    await denied({});
  } finally {
    stall = false;
  }
  assert.ok(performance.now() - start >= 1800);
  assert.equal(metrics.length, 5);
  for (const m of metrics)
    assert.deepEqual(m, {
      stage: "acquire",
      state: "unavailable",
      expired: false,
      durationMs: m.durationMs,
    });
  assert.equal((await execute(open().database, 2, 1)).status, "committed");
});

test("neither login nor writer can read unrelated VAULT data or assume service_role", async () => {
  assert.equal(
    db.sql(`select not (rolsuper or rolinherit or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls)
    and rolconnlimit=2 and (select count(*) from pg_auth_members where member=r.oid)=1
    and not pg_has_role(r.oid,'vault_oracle_writer','usage')
    and pg_has_role(r.oid,'vault_oracle_writer','set')
    and not has_schema_privilege(r.oid,'vault_oracle','usage')
    from pg_roles r where rolname='oracle_runtime';
    select not rolcanlogin from pg_roles where rolname='vault_oracle_writer';`),
    "t\nt",
  );
  const { database } = open();
  for (const login of [true, false]) {
    for (const sql of [
      "select 1 from public.collection_entries",
      "select 1 from public.steam_library",
      "select 1 from vault_private.push_test_deliveries",
      "select public.export_vault_backup()",
      "set local role service_role",
      "select 1 from vault_oracle.events",
      "delete from vault_oracle.receipts",
    ]) {
      await assert.rejects(
        database.transaction(async (tx) => {
          if (login) await tx.query("reset role");
          await tx.query(sql);
        }),
        { code: "42501" },
      );
    }
  }
});

test("bounded admission, queue expiry and cancellation release every slot", async () => {
  const metrics = [];
  const runtime = open({}, metrics);
  const gates = [Promise.withResolvers(), Promise.withResolvers()];
  const tasks = gates.map((g) =>
    runtime.database
      .transaction(async (tx) => {
        g.resolve();
        await tx.query("select pg_sleep(6)");
      })
      .catch((e) => e.code),
  );
  await Promise.all(gates.map((g, i) => Promise.race([g.promise, tasks[i]])));
  const start = performance.now();
  await assert.rejects(
    runtime.database.transaction(async () => 42),
    { code: "capacity" },
  );
  assert.ok(performance.now() - start >= 700);
  assert.equal(
    db.sql(
      "select count(*) from pg_stat_activity where usename='oracle_runtime'",
    ),
    "2",
  );
  await runtime.stop();
  assert.deepEqual(await Promise.all(tasks), ["08006", "08006"]);
  assert.equal(metrics.filter((m) => m.state === "discarded").length, 2);
});

test("query error rolls back, server restart and severed TCP discard stale leases", async () => {
  const metrics = [];
  const { database } = open({}, metrics);
  assert.equal((await execute(database, 3, 1)).status, "committed");
  await assert.rejects(
    database.transaction(async (tx) => {
      await tx.query("set local vault_oracle.game_id='3'");
      await tx.query(
        "update vault_oracle.baselines set revision=2, observed_ms=1700000000002",
      );
      await tx.query("select 1/0");
    }),
    { code: "22012" },
  );
  assert.equal(
    db.sql("select count(*) from vault_oracle.receipts where game_id=3"),
    "1",
  );
  assert.equal((await execute(database, 3, 2, 2028)).revision, "2");
  db.restart();
  assert.equal((await execute(database, 3, 2, 2028)).status, "review");
  assert.equal(
    db.sql("select revision from vault_oracle.baselines where game_id=3"),
    "2",
  );
  config.primaryPin = labPin();
  const resumed = open({}, metrics).database;
  assert.equal((await execute(resumed, 3, 2, 2028)).revision, "2");
  for (const socket of sockets) socket.destroy();
  assert.equal((await execute(resumed, 3, 3, 2029)).revision, "3");
  assert.equal(metrics.filter((m) => m.state === "discarded").length, 4);
  assert.equal(
    db.sql("select count(*) from vault_oracle.events where game_id=3"),
    "2",
  );
});

test("dropped TLS COMMIT reply reconciles a silent revision after a newer writer", async () => {
  const { database } = open();
  const contender = open();
  await execute(database, 4, 1);
  let interrupted = false;
  const fault = {
    ...database,
    async transaction(work) {
      if (interrupted) return database.transaction(work);
      interrupted = true;
      const pending = database.transaction(async (tx) => {
        const value = await work(tx);
        assert.equal(replies.size, 1);
        const [socket, output] = [...replies][0];
        output.unpipe(socket);
        return value;
      });
      try {
        for (let i = 0; ; i++) {
          if (
            db.sql(
              "select revision from vault_oracle.baselines where game_id=4",
            ) === "2"
          )
            break;
          assert.ok(i < 20);
          await delay(30);
        }
        assert.equal(
          (await execute(contender.database, 4, 3, 2028)).revision,
          "3",
        );
      } finally {
        for (const socket of sockets) socket.destroy();
      }
      return pending;
    },
  };
  assert.deepEqual(await execute(fault, 4, 2), {
    status: "committed",
    revision: "2",
    reconciled: true,
  });
  assert.equal(
    db.sql("select count(*) from vault_oracle.events where game_id=4"),
    "1",
  );
});

test("no proof of absence after an ambiguous pre-COMMIT disconnect", async () => {
  const { database } = open();
  let first = true;
  const fault = {
    ...database,
    transaction: (work) =>
      database.transaction(async (tx) => {
        const value = await work(tx);
        if (first) {
          first = false;
          assert.equal(
            db.sql(
              "select pg_terminate_backend(pid,5000) from pg_stat_activity where usename='oracle_runtime'",
            ),
            "t",
          );
        }
        return value;
      }),
  };
  assert.deepEqual(await execute(fault, 5, 1), {
    status: "review",
    reason: "commit-unknown",
  });
  assert.equal(
    db.sql("select count(*) from vault_oracle.baselines where game_id=5"),
    "0",
  );
});

test("rotation drains existing sessions, rejects the old credential and accepts the new one", async () => {
  const original = open();
  await original.database.transaction(async () => 42);
  await original.stop();
  const next = password();
  db.sql("alter role oracle_runtime password '" + next + "'");
  await assert.rejects(
    open().database.transaction(async () => 42),
    { code: "connect" },
  );
  config.password = next;
  assert.equal((await execute(open().database, 6, 1)).status, "committed");
});

test("primary switch to an older restored cluster never rewrites uncertain work", async () => {
  const old = db;
  const first = open();
  await execute(first.database, 7, 1);
  await execute(first.database, 7, 2);
  await execute(first.database, 7, 3, 2028);
  const batchId = randomUUID();
  await registerBatch(first.database, batchId, [
    sample(96, 1),
    sample(96, 2, 2028),
  ]);
  const controller = new globalThis.AbortController();
  const paused = await runBatch(first.database, batchId, {
    signal: controller.signal,
    onProgress: () => controller.abort(),
  });
  assert.equal(paused.processed, 1);
  const runId = randomUUID();
  await registerRun(first.database, runId, [
    sample(97, 1),
    sample(97, 2, 2028),
  ]);
  const pauseRun = new globalThis.AbortController();
  const savedRun = await runSeries(first.database, runId, {
    signal: pauseRun.signal,
    onProgress: () => pauseRun.abort(),
  });
  assert.equal(savedRun.processed, 1);
  const dump = old.shell(
    "pg_dump -h /tmp -U postgres -n vault_oracle postgres",
  );
  assert.equal((await execute(first.database, 7, 4, 2029)).revision, "4");
  await first.stop();
  db = cluster();
  try {
    db.sql(
      readFileSync(
        "supabase/migrations/202612230020_oracle_writer.sql",
        "utf8",
      ).match(/create role vault_oracle_writer[^;]+;/)[0],
    );
    db.sql("create role vault_oracle_operator nologin noinherit");
    db.shell("psql -Xq -1 -h /tmp -U postgres -v ON_ERROR_STOP=1", dump + "\n");
    provision(config.password);
    const fenced = open();
    await assert.rejects(runSeries(fenced.database, runId), {
      code: "primary-review",
    });
    assert.equal(fenced.continuity, "review");
    assert.equal((await execute(fenced.database, 7, 4, 2029)).status, "review");
    await fenced.stop();
    // Separate lab-only inspection of the restored copy, never re-run it.
    const target = open({ primaryPin: labPin() });
    assert.deepEqual(await inspectBatch(target.database, batchId), paused);
    assert.deepEqual(await inspectRun(target.database, runId), savedRun);
    // Inspect only: a restored cursor is not proof of primary continuity.
    assert.equal(
      (await verifyReleaseCommit(target.database, sample(7, 2))).revision,
      "2",
    );
    assert.equal(
      (await verifyReleaseCommit(target.database, sample(7, 4, 2029))).status,
      "review",
    );
    assert.equal(
      db.sql("select revision from vault_oracle.baselines where game_id=7"),
      "3",
    );
    assert.equal(
      db.sql("select count(*) from vault_oracle.receipts where game_id=7"),
      "3",
    );
    await target.stop();
  } finally {
    db.stop();
    db = old;
  }
});

test("preflight refuses unexpected membership before any writer work", async () => {
  db.sql(
    "create role unrelated_fixture nologin; grant unrelated_fixture to oracle_runtime;",
  );
  try {
    await assert.rejects(
      open().database.transaction(() => assert.fail()),
      { code: "connect" },
    );
  } finally {
    db.sql(
      "revoke unrelated_fixture from oracle_runtime; drop role unrelated_fixture;",
    );
  }
  assert.equal((await execute(open().database, 8, 1)).status, "committed");
});

test("queued work resumes on the returned connection and SQL timeout discards it", async () => {
  const metrics = [];
  const { database } = open({}, metrics);
  const gates = [Promise.withResolvers(), Promise.withResolvers()];
  const done = Promise.withResolvers();
  const running = gates.map((g) =>
    database.transaction(async (tx) => {
      const pid = await scalar(tx, "select pg_backend_pid()");
      g.resolve(pid);
      await done.promise;
      return pid;
    }),
  );
  const pids = await Promise.all(
    gates.map((g, i) => Promise.race([g.promise, running[i]])),
  );
  const waiting = database.transaction((tx) =>
    scalar(tx, "select pg_backend_pid()"),
  );
  await delay(50);
  done.resolve();
  await Promise.all(running);
  assert.ok(pids.includes(await waiting));
  await assert.rejects(
    database.transaction(async (tx) => {
      await tx.query("set local statement_timeout='100ms'");
      await tx.query("select pg_sleep(1)");
    }),
    { code: "57014" },
  );
  assert.equal(metrics.at(-1).state, "discarded");
  assert.equal((await execute(database, 9, 1)).status, "committed");
});

test("two workers serialize duplicate observations and the server caps a second runtime", async () => {
  const { database } = open();
  await execute(database, 10, 1);
  const started = Promise.withResolvers(),
    release = Promise.withResolvers();
  const holder = execute(
    {
      ...database,
      transaction: (work) =>
        database.transaction(async (tx) => {
          const value = await work(tx);
          started.resolve(tx);
          await release.promise;
          return value;
        }),
    },
    10,
    2,
    2028,
  );
  const owner = await Promise.race([started.promise, holder]);
  const duplicate = execute(database, 10, 2, 2028);
  try {
    // A synchronous Docker probe starves the same event loop that relays
    // the contender's TLS handshake. Ask the holder about its own waiters.
    const until = performance.now() + 3000;
    while (
      (await scalar(
        owner,
        "select count(*) from pg_locks where locktype='advisory' and not granted and pg_backend_pid()=any(pg_blocking_pids(pid))",
      )) !== "1"
    ) {
      assert.ok(
        performance.now() < until,
        "no advisory waiter blocked by this backend",
      );
      await delay(20);
    }
  } finally {
    release.resolve();
  }
  for (const result of await Promise.all([holder, duplicate]))
    assert.equal(result.revision, "2");
  assert.equal(
    db.sql("select count(*) from vault_oracle.events where game_id=10"),
    "1",
  );
  await assert.rejects(
    open().database.transaction(async () => 42),
    { code: "connect" },
  );
});

// These are direct libpq connections, not a transaction pooler. Hold both
// until assertions can distinguish queue order from connection startup order.
async function occupyBoth(database) {
  const slots = [0, 1].map(() => {
    const entered = Promise.withResolvers();
    const gate = Promise.withResolvers();
    const finished = database.transaction(async (tx) => {
      entered.resolve(await scalar(tx, "select pg_backend_pid()"));
      await gate.promise;
    });
    return { entered, gate, finished };
  });
  const pids = await Promise.all(
    slots.map(({ entered, finished }) =>
      Promise.race([entered.promise, finished]),
    ),
  );
  assert.equal(new Set(pids).size, 2);
  return slots;
}

test("two active leases and four FIFO waiters reject overflow without running it", async () => {
  const { database } = open();
  const slots = await occupyBoth(database);
  const order = [];
  const waiting = [0, 1, 2, 3].map((n) =>
    database.transaction(async (tx) => {
      order.push(n);
      return scalar(tx, "select pg_backend_pid()");
    }),
  );
  try {
    await assert.rejects(
      database.transaction(() => assert.fail()),
      { code: "capacity" },
    );
    assert.deepEqual(order, []);
    // Only one connection can service the queue, so order is deterministic.
    slots[0].gate.resolve();
    const pid = await slots[0].entered.promise;
    assert.deepEqual(await Promise.all(waiting), [pid, pid, pid, pid]);
    assert.deepEqual(order, [0, 1, 2, 3]);
  } finally {
    for (const slot of slots) slot.gate.resolve();
    await Promise.allSettled([
      ...waiting,
      ...slots.map((slot) => slot.finished),
    ]);
  }
});

test("stop cancels the entire queue, closes both leases and denies further work", async () => {
  const runtime = open();
  const slots = await occupyBoth(runtime.database);
  const active = Promise.all(
    slots.map(({ finished }) => assert.rejects(finished, { code: "08006" })),
  );
  const queued = Array.from({ length: 4 }, () =>
    assert.rejects(
      runtime.database.transaction(() => assert.fail()),
      { code: "capacity" },
    ),
  );
  try {
    await runtime.stop();
    await Promise.all(queued);
    await assert.rejects(
      runtime.database.transaction(() => assert.fail()),
      { code: "stopped" },
    );
  } finally {
    for (const slot of slots) slot.gate.resolve();
    await active;
  }
  await runtime.stop();
});

test("direct backend handoff and a cold batch retain receipts but not scope or locks", async () => {
  const runtime = open();
  const { database } = runtime;
  const first = await execute(database, 90, 1);
  assert.equal(first.revision, "1");
  const idlePid = await database.transaction(async (tx) => {
    assert.equal(
      await scalar(tx, "select count(*) from vault_oracle.baselines"),
      "0",
    );
    assert.equal(
      await scalar(tx, "select count(*) from pg_prepared_statements"),
      "0",
    );
    return scalar(tx, "select pg_backend_pid()");
  });
  // Keep the original backend busy, forcing another direct connection.
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const busy = database.transaction(async (tx) => {
    assert.equal(await scalar(tx, "select pg_backend_pid()"), idlePid);
    entered.resolve();
    await gate.promise;
  });
  try {
    await Promise.race([entered.promise, busy]);
    const secondPid = await database.transaction(async (tx) => {
      assert.equal(
        await scalar(tx, "select count(*) from vault_oracle.receipts"),
        "0",
      );
      return scalar(tx, "select pg_backend_pid()");
    });
    assert.notEqual(secondPid, idlePid);
    assert.equal((await execute(database, 90, 2)).revision, "2");
    assert.equal((await execute(database, 90, 3, 2028)).revision, "3");
    assert.equal(
      db.sql("select count(*) from pg_locks where locktype='advisory'"),
      "0",
    );
  } finally {
    gate.resolve();
    await busy;
    await runtime.stop();
  }
  const cold = open();
  assert.deepEqual(await verifyReleaseCommit(cold.database, sample(90, 2)), {
    status: "committed",
    revision: "2",
    reconciled: true,
  });
  assert.equal((await execute(cold.database, 90, 3, 2028)).revision, "3");
  assert.equal(
    db.sql(
      "select count(*) from vault_oracle.events where game_id=90; select count(*) from vault_oracle.receipts where game_id=90;",
    ),
    "1\n3",
  );
});

test("two bounded direct batches drain, stop and replay without new receipts", async (t) => {
  // One Node process, fresh runtime and libpq workers per batch. This measures
  // neither process startup nor a real provider, scheduler or external pooler.
  for (const phase of ["insert", "replay"]) {
    const metrics = [];
    const runtime = open({}, metrics);
    const start = performance.now();
    async function pair(base) {
      const outcomes = await Promise.all([
        execute(runtime.database, base, 1),
        execute(runtime.database, base + 1, 1),
      ]);
      for (const result of outcomes) assert.equal(result.revision, "1");
    }
    try {
      await pair(1000);
      const ready = performance.now();
      for (let game = 1002; game < 1100; game += 2) await pair(game);
      const end = performance.now();
      assert.equal(metrics.length, 100);
      assert.ok(metrics.every((m) => m.state === "returned" && !m.expired));
      assert.equal(
        db.sql(
          "select count(*) from pg_stat_activity where usename='oracle_runtime' and state='idle' and xact_start is null",
        ),
        "2",
      );
      t.diagnostic(
        phase +
          " first pair ms=" +
          Math.round(ready - start) +
          " remaining 98 ms=" +
          Math.round(end - ready),
      );
    } finally {
      await runtime.stop();
    }
    for (let attempt = 0; ; attempt++) {
      if (
        db.sql(
          "select count(*) from pg_stat_activity where usename='oracle_runtime'",
        ) === "0"
      )
        break;
      assert.ok(attempt < 30);
      await delay(50);
    }
    assert.equal(
      db.sql(
        "select count(*) from vault_oracle.baselines where game_id between 1000 and 1099; select count(*) from vault_oracle.receipts where game_id between 1000 and 1099; select count(*) from vault_oracle.events where game_id between 1000 and 1099",
      ),
      "100\n100\n0",
    );
  }
});

// Process death, not an exception or an in-memory reset. Use a separate
// runtime in the parent to resume solely from the durable batch identifier.
async function killBatch(id, after, inside = false) {
  const child = fork(
    new URL("./release-batch-child.mjs", import.meta.url),
    [],
    {
      execArgv: ["--experimental-strip-types"],
      env: {},
      silent: true,
    },
  );
  const exit = once(child, "exit");
  child.send({ config, id, after, inside });
  assert.deepEqual(await exit, [null, "SIGKILL"]);
  for (let i = 0; ; i++) {
    if (
      db.sql(
        "select count(*) from pg_stat_activity where usename='oracle_runtime' and xact_start is not null",
      ) === "0"
    )
      break;
    assert.ok(i < 40);
    await delay(50);
  }
}
function expireBatch(id) {
  // Advance only this test lease instead of sleeping for 30 seconds.
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.equal(
    db.sql(`update vault_oracle.batches set lease_until=clock_timestamp()
    where id='${id}' and state='running' returning 1`),
    "1",
  );
}

for (const after of [1, 50]) {
  test(
    "SIGKILL after " + after + " of 100 commits resumes only the suffix",
    async () => {
      const id = randomUUID();
      const { database } = open();
      const start = 2000 + after * 100;
      const items = Array.from({ length: 100 }, (_, i) => sample(start + i, 1));
      await registerBatch(database, id, items);
      await killBatch(id, after);
      const counts = () =>
        db.sql(
          ["baselines", "receipts", "events"]
            .map(
              (table) =>
                `select count(*) from vault_oracle.${table} where game_id between ${start} and ${start + 99};`,
            )
            .join("\n"),
        );
      assert.equal(counts(), [after, after, 0].join("\n"));
      await assert.rejects(runBatch(database, id), /batch-busy/);
      expireBatch(id);
      assert.equal((await inspectBatch(database, id)).state, "interrupted");
      const progress = [];
      const result = await runBatch(database, id, {
        onProgress: (n) => progress.push(n),
      });
      assert.equal(result.state, "completed");
      assert.deepEqual(
        result.history.map((row) => row.event),
        ["started", "interrupted", "resumed", "completed"],
      );
      assert.deepEqual(
        progress,
        Array.from({ length: 100 - after }, (_, i) => after + i + 1),
      );
      assert.deepEqual(await runBatch(database, id), result);
      assert.equal(counts(), "100\n100\n0");
    },
  );
}

test("SIGKILL between event/checkpoint and COMMIT rolls back and requires explicit clearance", async () => {
  const { database } = open();
  const id = randomUUID();
  await registerBatch(database, id, [
    sample(91, 1),
    sample(91, 2, 2028),
    sample(91, 3, 2029),
  ]);
  await killBatch(id, 2, true);
  expireBatch(id);
  const review = await runBatch(database, id);
  assert.equal(review.state, "review");
  assert.equal(review.processed, 1);
  assert.equal(review.attempts, 1);
  assert.deepEqual(await runBatch(database, id), review);
  assert.equal(
    db.sql(
      "select count(*) from vault_oracle.receipts where game_id=91; select count(*) from vault_oracle.events where game_id=91",
    ),
    "1\n0",
  );
  // The harness killed the child before it could issue COMMIT, observed
  // backend cleanup and checked the same isolated primary.
  await assert.rejects(
    confirmBatchRollback(database, id, 0),
    /review-mismatch/,
  );
  await assert.rejects(confirmBatchRollback(database, id, 1), {
    code: "P0001",
  });
  approveRollback(id);
  assert.equal((await runBatch(database, id)).processed, 3);
  assert.equal(
    db.sql(
      "select count(*) from vault_oracle.receipts where game_id=91; select count(*) from vault_oracle.events where game_id=91",
    ),
    "3\n2",
  );
});

test("severed native connection rolls back a checkpoint and retries the same observation once", async () => {
  const { database } = open();
  const id = randomUUID();
  await registerBatch(database, id, [sample(92, 1), sample(92, 2, 2028)]);
  let writes = 0;
  const fault = {
    ...database,
    transaction: (work) =>
      database.transaction((tx) =>
        work({
          async query(sql, args) {
            const result = await tx.query(sql, args);
            if (
              sql.startsWith("insert into vault_oracle.events") &&
              ++writes === 1
            ) {
              assert.equal(
                db.sql(
                  "select pg_terminate_backend(pid,5000) from pg_stat_activity where usename='oracle_runtime' and xact_start is not null",
                ),
                "t",
              );
            }
            return result;
          },
        }),
      ),
  };
  const result = await runBatch(fault, id);
  assert.equal(result.state, "completed");
  assert.equal(writes, 2);
  assert.deepEqual(
    result.history.map((row) => row.event),
    ["started", "retryable", "retry", "completed"],
  );
  assert.equal(
    db.sql("select count(*) from vault_oracle.events where game_id=92"),
    "1",
  );
});

test("concurrent batch runners cannot overtake the holder; a stale holder cannot commit", async () => {
  const { database } = open();
  const contender = open();
  const id = randomUUID(),
    other = randomUUID();
  await registerBatch(database, id, [sample(93, 1)]);
  await registerBatch(database, other, [sample(94, 1)]);
  const entered = Promise.withResolvers(),
    release = Promise.withResolvers();
  const slow = {
    ...database,
    transaction: (work) =>
      database.transaction((tx) =>
        work({
          async query(sql, args) {
            const result = await tx.query(sql, args);
            if (sql.startsWith("insert into vault_oracle.baselines")) {
              entered.resolve();
              await release.promise;
            }
            return result;
          },
        }),
      ),
  };
  const running = runBatch(slow, id);
  try {
    await Promise.race([entered.promise, running]);
    for (const key of [id, other])
      await assert.rejects(runBatch(contender.database, key), /batch-busy/);
    expireBatch(id);
  } finally {
    release.resolve();
  }
  await assert.rejects(running, /batch-fenced/);
  assert.equal(
    db.sql("select count(*) from vault_oracle.receipts where game_id=93"),
    "0",
  );
  assert.equal((await runBatch(database, id)).state, "review");
  assert.equal((await runBatch(database, other)).state, "completed");
});

test("real statement timeouts exhaust two attempts with no partial receipt", async () => {
  const { database } = open();
  const id = randomUUID();
  await registerBatch(database, id, [sample(95, 1)]);
  let attempts = 0;
  const slow = {
    ...database,
    transaction: (work) =>
      database.transaction((tx) =>
        work({
          async query(sql, args) {
            const result = await tx.query(sql, args);
            if (sql.startsWith("insert into vault_oracle.baselines")) {
              attempts++;
              await tx.query("set local statement_timeout='100ms'");
              await tx.query("select pg_sleep(1)");
            }
            return result;
          },
        }),
      ),
  };
  const report = await runBatch(slow, id);
  assert.equal(report.reason, "database-timeout");
  assert.equal(report.state, "failed");
  assert.equal(report.processed, 0);
  assert.deepEqual(await runBatch(slow, id), report);
  assert.equal(attempts, 2);
  assert.equal(
    db.sql("select count(*) from vault_oracle.receipts where game_id=95"),
    "0",
  );
});

async function killRun(id, point, items) {
  const child = fork(new URL("./release-run-child.mjs", import.meta.url), [], {
    execArgv: ["--experimental-strip-types"],
    env: {},
    silent: true,
  });
  const exit = once(child, "exit");
  let childStats;
  if (point === "between")
    child.once("message", (m) => {
      childStats = m;
    });
  const request = point === "after" ? once(child, "message") : null;
  child.send({ config, id, point, items });
  if (request) {
    try {
      assert.equal((await Promise.race([request, exit]))[0], "hold-ack");
      assert.equal(replies.size, 1);
      const [socket, output] = [...replies][0];
      output.unpipe(socket);
      child.send("commit");
      for (let i = 0; ; i++) {
        if (
          db.sql(`select processed from vault_oracle.runs where id='${id}'`) ===
          "2"
        )
          break;
        assert.ok(i < 40);
        await delay(25);
      }
    } finally {
      child.kill("SIGKILL");
    }
    for (const socket of sockets) socket.destroy();
  }
  assert.deepEqual(await exit, [null, "SIGKILL"]);
  for (let i = 0; i < 50; i++) {
    if (
      db.sql(
        "select count(*) from pg_stat_activity where usename='oracle_runtime' and xact_start is not null",
      ) === "0"
    )
      return childStats;
    await delay(50);
  }
  assert.fail("backend still active");
}

if (process.env.ORACLE_SCALE === "1")
  test("scale: 500 durable batches", async (t) => {
    const id = randomUUID();
    const runtime = createLocalRuntime(config, () => {});
    runtimes.add(runtime);
    const database = runtime.database;
    const size = () =>
      Number(db.sql("select pg_database_size(current_database())"));
    const baselineConnections = connections;
    const walStart = db.sql("select pg_current_wal_insert_lsn()");
    assert.match(walStart, /^[0-9A-F]+\/[0-9A-F]+$/);
    const before = size(),
      start = performance.now();
    const items = Array.from({ length: 50000 }, (_, i) =>
      sample(
        100000 + (i % 25000),
        1 + Math.floor(i / 25000),
        i < 25000 ? 2027 : 2028,
      ),
    );
    assert.equal((await registerRun(database, id, items)).state, "ready");
    const planned = performance.now();
    const childStats = await killRun(id, "between");
    const restart = performance.now();
    const times = [];
    let recovery;
    const result = await runSeries(database, id, {
      onBatch(n, ms) {
        recovery ??= performance.now() - restart;
        times.push(ms);
        if (n % 50 === 0)
          t.diagnostic(
            "batch " + n + " at " + Math.round(performance.now() - start),
          );
      },
    });
    const end = performance.now();
    assert.equal(result.state, "completed");
    assert.equal(result.executions, 50000);
    assert.equal(result.processed, 50000);
    assert.equal(result.retries, 0);
    assert.equal(times.length, 499);
    const wal = Number(
      db.sql(
        `select pg_wal_lsn_diff(pg_current_wal_insert_lsn(), '${walStart}')`,
      ),
    );
    const duplicates =
      db.sql(`select count(*)-count(distinct (source,game_id,observed_ms)) from vault_oracle.receipts;
    select count(*)-count(distinct event_id) from vault_oracle.events;
    select count(*) from vault_oracle.run_history where state='review';`);
    assert.equal(duplicates, "0\n0\n0");
    t.diagnostic(
      "environment " +
        JSON.stringify({
          wal,
          duplicates,
          connections: connections - baselineConnections,
          childStats,
          pool: runtime.diagnostics,
        }),
    );
    assert.ok(wal > 0);
    assert.equal(connections - baselineConnections, 2);

    const counts = db.sql(
      "select count(*) from vault_oracle.receipts;select count(*) from vault_oracle.events;select count(*) from vault_oracle.batches where state='completed'",
    );
    assert.equal(counts, "50000\n25000\n500");
    // The audit clock includes the child batch as well as all resumed ones.
    const timings = db.sql(`with transitions as (
      select state,at,lag(at) over(order by seq) as started
      from vault_oracle.run_history where run_id='${id}'
    ), durations as (
      select extract(epoch from at-started)*1000 ms from transitions
      where state in ('interrupted','finalizing')
    ) select count(*),avg(ms),percentile_cont(array[0.5,0.95,0.99]) within group(order by ms) from durations`);
    assert.equal(timings.split("|")[0], "500");
    t.diagnostic("All batches, DB clock: " + timings);
    times.sort((a, b) => a - b);
    t.diagnostic(
      JSON.stringify({
        total: end - start,
        plan: planned - start,
        firstWithKill: restart - planned,
        recovery,
        mean: times.reduce((a, b) => a + b, 0) / times.length,
        p50: times[249],
        p95: times[474],
        p99: times[494],
        maxRSS: process.resourceUsage().maxRSS,
        before,
        after: size(),
        counts,
      }),
    );
    t.diagnostic(
      db.sql(`select sum(octet_length(items::text)),max(octet_length(items::text)),sum(octet_length(history::text)) from vault_oracle.batches;
 select sum(pg_column_size(s)) from vault_oracle.run_slots s;
 select count(*),count(*) filter(where state='review') from vault_oracle.run_history;
 select relname,pg_total_relation_size(relid),pg_indexes_size(relid) from pg_stat_user_tables where schemaname='vault_oracle' order by relname;`),
    );
    if (process.env.ORACLE_UPGRADE_SCALE === "1") {
      await runtime.stop();
      const { measureLifecycle } =
        await import("./release-lifecycle-scale.mjs");
      await measureLifecycle(db, id, t);
    }
  });

for (const [index, point] of [
  "create",
  "plan",
  "between",
  "middle",
  "before",
  "after",
  "close",
].entries()) {
  test("run SIGKILL: " + point, async (t) => {
    const id = randomUUID(),
      game = 50000 + index;
    const items = Array.from({ length: 101 }, (_, i) =>
      sample(game, i + 1, 2027 + (i % 2)),
    );
    const counts = () =>
      db.sql(`select count(*) from vault_oracle.receipts where game_id=${game};
 select count(*),count(distinct event_id) from vault_oracle.events where game_id=${game}`);
    await killRun(id, point, items);
    const start = performance.now();
    const { database } = open();
    const prefix = {
      create: 0,
      plan: 0,
      between: 100,
      middle: 50,
      before: 1,
      after: 2,
      close: 101,
    }[point];
    const changes = Math.max(0, prefix - 1);
    assert.equal(counts(), `${prefix}\n${changes}|${changes}`);
    const initial = db.sql(
      `select state,processed,executions,retries from vault_oracle.runs where id='${id}'`,
    );
    const state = {
      create: null,
      plan: "planning",
      between: "interrupted",
      middle: "running",
      before: "running",
      after: "running",
      close: "finalizing",
    }[point];
    assert.equal(
      initial,
      state
        ? `${state}|${prefix}|${prefix + Number(point === "before")}|0`
        : "",
    );
    if (point === "plan") {
      assert.equal(
        db.sql(
          `select count(linked_id) from vault_oracle.run_slots where run_id='${id}'`,
        ),
        "1",
      );
      assert.ok(
        (await discoverRuns(database)).some(
          (x) => x.run === id && x.issue === "partial-plan",
        ),
      );
      assert.equal((await runSeries(database, id)).state, "planning");
    }
    if (!prefix) await registerRun(database, id, items);
    if (state === "running") {
      await assert.rejects(runSeries(database, id), /batch-busy/);
      const found = (await discoverRuns(database)).find((x) => x.run === id);
      expireBatch(found.batch);
      assert.ok(
        (await discoverRuns(database)).some(
          (x) => x.run === id && x.issue === "lease-expired",
        ),
      );
    }
    if (point === "before") {
      const review = await runSeries(database, id);
      assert.equal(review.state, "review");
      assert.equal(review.review_count, 1);
      assert.equal(review.reason, "commit-unknown");
      assert.deepEqual(await runSeries(database, id), review);
      assert.equal(counts(), "1\n0|0");
      // Same disposable primary: child died before COMMIT, no open transaction.
      approveRollback(review.slots[0].linked_id);
    }
    const done = await runSeries(database, id);
    t.diagnostic(
      "recovery including assertions and suffix ms: " +
        Math.round(performance.now() - start),
    );
    assert.equal(done.state, "completed");
    assert.equal(done.processed, 101);
    assert.equal(done.remaining, 0);
    assert.equal(done.retries, Number(point === "before"));
    assert.equal(done.executions, 101 + done.retries);
    assert.equal(done.slots.length, 2);
    assert.deepEqual(await runSeries(database, id), done);
    assert.equal(counts(), "101\n100|100");
    assert.equal(
      db.sql(
        `select count(*) from vault_oracle.run_history where run_id='${id}' and reason='commit-unknown'`,
      ),
      point === "before" ? "1" : "0",
    );
  });
}

test("native Phase 10 upgrade preserves paused and pending manifests and ACLs", () => {
  const prior = cluster();
  try {
    const migrations = readdirSync("supabase/migrations")
      .filter((f) => /002[0-2]_oracle|0019_oracle/.test(f))
      .sort();
    assert.equal(migrations.length, 4);
    prior.sql(
      migrations
        .map((f) => readFileSync("supabase/migrations/" + f, "utf8"))
        .join("\n"),
    );
    prior.sql(`insert into vault_oracle.batches(id,items) values(gen_random_uuid(),'[{}]');
 insert into vault_oracle.batches(id,items,state,reason,processed,history)
 values(gen_random_uuid(),'[{},{}]','interrupted','paused',1,'[{"event":"interrupted"}]');`);
    const snapshot =
      "select to_jsonb(b) from vault_oracle.batches b order by id;";
    const baseline = prior.sql(snapshot);
    prior.sql(
      readFileSync("supabase/migrations/202612240023_oracle_runs.sql", "utf8"),
    );
    assert.equal(prior.sql(snapshot), baseline);
    assert.equal(prior.sql("select count(*) from vault_oracle.run_slots"), "0");
    assert.equal(
      prior.sql(`select bool_and(not has_table_privilege(rolname,'vault_oracle.batch_catalog','select')
 and not has_function_privilege(rolname,'vault_oracle.coordinate_batch()','execute')
 and not has_function_privilege(rolname,'vault_oracle.audit_run()','execute'))
 from pg_roles where rolname in ('anon','authenticated','service_role')`),
      "t",
    );
  } finally {
    prior.stop();
  }
});

test("global retry limit survives a real backend loss and runtime replacement", async () => {
  const id = randomUUID();
  const runtime = open();
  const items = [
    sample(70001, 1),
    sample(70001, 2, 2028),
    sample(70001, 3, 2029),
  ];
  const limits = { retries: 1 };
  await registerRun(runtime.database, id, items, limits);
  let writes = 0;
  const fault = {
    ...runtime.database,
    transaction: (work) =>
      runtime.database.transaction((tx) =>
        work({
          async query(sql, args) {
            const result = await tx.query(sql, args);
            if (
              sql.startsWith("insert into vault_oracle.events") &&
              ++writes === 1
            )
              assert.equal(
                db.sql(
                  "select pg_terminate_backend(pid,5000) from pg_stat_activity where usename='oracle_runtime' and xact_start is not null",
                ),
                "t",
              );
            return result;
          },
        }),
      ),
  };
  const failed = await runSeries(fault, id);
  assert.equal(failed.state, "failed");
  assert.equal(failed.reason, "retry-limit");
  assert.equal(failed.retries, 1);
  assert.equal(failed.executions, 3);
  assert.equal(failed.processed, 2);
  await runtime.stop();
  const { database } = open();
  assert.deepEqual(await registerRun(database, id, items, limits), failed);
  assert.deepEqual(await runSeries(database, id), failed);
  await assert.rejects(registerRun(database, randomUUID(), items, limits), {
    code: "23505",
  });
  const orphan = randomUUID();
  await registerBatch(database, orphan, items);
  await assert.rejects(runBatch(database, orphan), { code: "P0001" });
  assert.equal(
    db.sql(
      "select count(*) from vault_oracle.receipts where game_id=70001;select count(*) from vault_oracle.events where game_id=70001",
    ),
    "2\n1",
  );
});

// The disposable TLS fixture impersonates a separately provisioned login;
// the writer itself cannot use the legacy, unaudited clearance path.
function approveRollback(id) {
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.equal(
    db.sql(`do $$ begin if not exists(select from pg_roles where rolname='lab_reviewer') then
    create role lab_reviewer login; grant vault_oracle_operator to lab_reviewer; end if; end $$;
    set session authorization lab_reviewer;
    select vault_oracle.operate(gen_random_uuid(),'rollback','${id}',
      vault_oracle.retention_plan('${id}')->>'fingerprint','fenced-primary-rollback',gen_random_uuid());`),
    "applied",
  );
}

// Reuse the same isolated TLS relay and connection ceilings for Phase 13.
environmentTests({
  get lab() {
    return db;
  },
  selectLab(target) {
    db = target;
  },
  pin(value) {
    config.primaryPin = value;
  },
  provisionTarget() {
    provision(config.password);
  },
  open,
  sample,
  killRun,
  expireBatch,
  approveRollback,
  disconnect() {
    for (const socket of sockets) socket.destroy();
  },
});
