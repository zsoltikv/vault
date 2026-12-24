import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { performance } from "node:perf_hooks";
import { cluster } from "./release-lab.mjs";
import {
  captureEvidence,
  deploymentPreflight,
} from "../../server/oracle/preflight.ts";
import { registerRun, runSeries, inspectRun } from "../../server/oracle/run.ts";

const start = "pg_ctl -D /tmp/data -l /tmp/server.log -w start";
const stop = "pg_ctl -D /tmp/data -w stop -m ";
const checks = (db, e, size = 2) =>
  deploymentPreflight(db.sql, {
    mode: "direct",
    primaryPin: e.pin,
    snapshot: e.snapshot,
    poolSize: size,
  });
function sameData(db, e) {
  const got = captureEvidence(db.sql);
  assert.ok(got.snapshot === e.snapshot, "changed ORACLE data");
  assert.ok(got.schema === e.schema, "migration drift");
  return got;
}
function ledger(db, id, game) {
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.ok(Number.isSafeInteger(game));
  return JSON.parse(
    db.sql(`select jsonb_build_object(
 'state',state,'reason',reason,'processed',processed,'executions',executions,'retries',retries,
 'limit',execution_limit,'retryLimit',retry_limit,'review',review_count,
 'batches',(select jsonb_agg(jsonb_build_array(b.state,b.processed,b.attempts,b.lease_until is not null,b.holder is not null)
 order by s.position) from vault_oracle.run_slots s join vault_oracle.batches b on b.id=s.linked_id where s.run_id=r.id),
 'receipts',(select count(*) from vault_oracle.receipts where game_id=${game}),
 'events',(select count(*) from vault_oracle.events where game_id=${game}),
 'ids',(select count(distinct event_id) from vault_oracle.events where game_id=${game}),
 'audit',(select count(*) from vault_oracle.operator_log),
 'history',(select count(*) from vault_oracle.run_history where run_id=r.id))
 from vault_oracle.runs r where id='${id}'`),
  );
}
function verifyLedger(db, id, game, n, state, retries = 0, inflight = 0) {
  const l = ledger(db, id, game);
  assert.equal(l.state, state);
  assert.equal(l.processed, n);
  assert.equal(l.executions, n + retries + inflight);
  assert.equal(l.retries, retries);
  assert.equal(l.retryLimit, 10);
  assert.equal(l.review, Number(state === "review"));
  assert.equal(l.receipts, n);
  assert.equal(l.events, Math.max(0, n - 1));
  assert.equal(l.ids, l.events);
  assert.equal(
    l.batches.reduce((sum, b) => sum + b[1], 0),
    n,
  );
  assert.equal(
    l.batches.reduce((sum, b) => sum + b[2], 0),
    inflight,
  );
  for (const [s, , , leased, holder] of l.batches) {
    assert.equal(leased, s === "running");
    assert.equal(holder, leased);
  }
  assert.ok(l.history >= 2);
  return l;
}
export function environmentTests(h) {
  const input = (game, n = 4) =>
    Array.from({ length: n }, (_, i) => h.sample(game, i + 1, 2027 + (i % 2)));
  async function pause(database, game) {
    const id = randomUUID();
    await registerRun(database, id, input(game));
    const controller = new globalThis.AbortController();
    await runSeries(database, id, {
      signal: controller.signal,
      onProgress: (n) => {
        if (n === 2) controller.abort();
      },
    });
    const l = verifyLedger(h.lab, id, game, 2, "interrupted");
    assert.equal(l.limit, 14);
    return id;
  }

  test("environment: read-only preflight detects schema, ACL, RLS, isolation and capacity drift", (t) => {
    const db = h.lab;
    const e = captureEvidence(db.sql);
    const baseline = checks(db, e);
    t.diagnostic("offline preflight " + JSON.stringify(baseline));
    assert.equal(baseline.status, baseline.warnings.length ? "WARN" : "PASS");
    assert.notEqual(baseline.status, "BLOCKED", baseline.blocked.join(","));
    assert.equal(checks(db, e).status, baseline.status);
    sameData(db, e);
    for (const mode of ["transaction", "statement", "invalid"]) {
      assert.equal(
        deploymentPreflight(db.sql, {
          mode,
          poolSize: 1,
          primaryPin: e.pin,
          snapshot: e.snapshot,
        }).status,
        "BLOCKED",
      );
    }
    // Change one disposable database property at a time, outside inspection.
    for (const [change, restore, reason] of [
      [
        "alter table vault_oracle.receipts disable row level security",
        "alter table vault_oracle.receipts enable row level security",
        "acl",
      ],
      [
        "grant select on vault_oracle.receipts to authenticated",
        "revoke select on vault_oracle.receipts from authenticated",
        "acl",
      ],
      [
        "alter index vault_oracle.oracle_one_running_batch rename to invalid_index",
        "alter index vault_oracle.invalid_index rename to oracle_one_running_batch",
        "migration-contract",
      ],
      [
        "alter table vault_oracle.batches disable trigger coordinate_batch",
        "alter table vault_oracle.batches enable trigger coordinate_batch",
        "migration-contract",
      ],
      [
        "alter role vault_oracle_operator login",
        "alter role vault_oracle_operator nologin",
        "roles",
      ],
      [
        "update vault_oracle.capacity set copy_bytes=copy_limit",
        "update vault_oracle.capacity set copy_bytes=(select coalesce(sum(octet_length(body::text)),0) from vault_oracle.archive_parts)",
        "capacity",
      ],
      [
        "alter database postgres set default_transaction_isolation='serializable'",
        "alter database postgres reset default_transaction_isolation",
        "transaction",
      ],
    ]) {
      db.sql(change);
      try {
        const p = checks(db, e);
        assert.equal(p.status, "BLOCKED");
        assert.ok(
          p.blocked.includes(reason),
          reason + ":" + p.blocked.join(","),
        );
      } finally {
        db.sql(restore);
      }
    }
    sameData(db, e);
  });

  test("environment: pooled-client contract on direct leases, scope cleanup, dirty reuse and bounded queue", async (t) => {
    const db = h.lab,
      rt = h.open({ poolSize: 1 }),
      client = rt.database;
    const id = await pause(client, 90001);
    const e = captureEvidence(db.sql);
    const probe = async (tx) => {
      const result = await tx.query(
        `select jsonb_build_object('pid',pg_backend_pid(),'login',session_user,'role',current_user,'path',current_setting('search_path'),
 'g',nullif(current_setting('vault_oracle.game_id',true),''),'b',nullif(current_setting('vault_oracle.batch_id',true),''),
 'prepared',(select count(*) from pg_prepared_statements),'temporary',pg_my_temp_schema()::int,
 'locks',(select count(*) from pg_locks where pid=pg_backend_pid() and locktype='advisory')) as head`,
        [],
      );
      const { pid, ...flags } = result.rows[0].head;
      assert.deepEqual(flags, {
        login: "oracle_runtime",
        role: "vault_oracle_writer",
        path: "pg_catalog",
        g: null,
        b: null,
        prepared: 0,
        temporary: 0,
        locks: 0,
      });
      return pid;
    };
    const entered = Promise.withResolvers();
    const one = client.transaction(async (tx) => {
      const pid = await probe(tx);
      await tx.query("set local vault_oracle.game_id='90001'");
      await tx.query(
        "set local vault_oracle.batch_id='00000000-0000-0000-0000-000000000001'",
      );
      await tx.query("select pg_advisory_xact_lock(90001)");
      entered.resolve();
      await tx.query("select pg_sleep(0.15)");
      return pid;
    });
    await Promise.race([one, entered.promise]);
    const two = client.transaction(probe);
    assert.equal(await one, await two);
    assert.ok(rt.diagnostics.waitMs > 50);
    t.diagnostic("single-slot queue " + JSON.stringify(rt.diagnostics));
    await client.transaction((tx) =>
      tx.query("set vault_oracle.game_id='90001'"),
    );
    await assert.rejects(
      client.transaction(() => assert.fail("leaked scope")),
      { code: "identity" },
    );
    assert.notEqual(await client.transaction(probe), await one);
    // Session-level contamination must not silently downgrade later durability.
    await client.transaction((tx) => tx.query("set synchronous_commit=off"));
    await assert.rejects(
      client.transaction(() => assert.fail("asynchronous commit inherited")),
      { code: "identity" },
    );
    await client.transaction(probe);
    db.sql(
      "create role extra_environment_role nologin;grant extra_environment_role to oracle_runtime",
    );
    try {
      await assert.rejects(
        client.transaction(() => assert.fail("changed membership")),
        { code: "identity" },
      );
    } finally {
      db.sql(
        "revoke extra_environment_role from oracle_runtime;drop role extra_environment_role",
      );
    }
    await client.transaction(probe);
    sameData(db, e);
    assert.equal((await runSeries(client, id)).state, "completed");
    verifyLedger(db, id, 90001, 4, "completed");
  });

  test("environment: failed login, pre-BEGIN disconnect, idle expiry and read-only primary preserve a paused run", async () => {
    const db = h.lab,
      rt = h.open(),
      id = await pause(rt.database, 90002);
    const e = captureEvidence(db.sql);
    const bad = h.open({ password: "not-the-synthetic-password" });
    await assert.rejects(runSeries(bad.database, id), { code: "connect" });
    await bad.stop();
    sameData(db, e);
    h.disconnect();
    await delay(60);
    await assert.rejects(runSeries(rt.database, id));
    sameData(db, e);
    await assert.rejects(
      rt.database.transaction(async (tx) => {
        await tx.query("set local idle_in_transaction_session_timeout='120ms'");
        await delay(260);
        await tx.query("select 1");
      }),
    );
    sameData(db, e);
    db.sql("alter role oracle_runtime set default_transaction_read_only=on");
    try {
      const read = h.open();
      assert.ok(checks(db, e).blocked.includes("writable"));
      await assert.rejects(runSeries(read.database, id), {
        code: "primary-review",
      });
      assert.equal(read.continuity, "review");
      await read.stop();
      sameData(db, e);
    } finally {
      db.sql("alter role oracle_runtime reset default_transaction_read_only");
    }
    const report = deploymentPreflight(
      (statement) =>
        db.sql("set default_transaction_read_only=on;" + statement),
      { mode: "direct", poolSize: 1, primaryPin: e.pin, snapshot: e.snapshot },
    );
    assert.ok(report.blocked.includes("writable"));
    await runSeries(rt.database, id);
    verifyLedger(db, id, 90002, 4, "completed");
  });

  test("environment: lost connection before item COMMIT needs reviewed rollback, never an automatic rewrite", async () => {
    const db = h.lab,
      rt = h.open(),
      id = await pause(rt.database, 90003);
    const before = ledger(db, id, 90003);
    let severed = false;
    const fault = {
      ...rt.database,
      transaction: (work) =>
        rt.database.transaction(async (tx) => {
          let checkpoint = false;
          const value = await work({
            async query(sql, args) {
              const result = await tx.query(sql, args);
              if (sql.includes("processed=processed+1")) checkpoint = true;
              return result;
            },
          });
          if (checkpoint && !severed) {
            severed = true;
            h.disconnect();
            await delay(50);
          }
          return value;
        }),
    };
    const report = await runSeries(fault, id);
    assert.equal(report.reason, "commit-unknown");
    const held = verifyLedger(db, id, 90003, 2, "review", 0, 1);
    assert.equal(held.audit, before.audit);
    await runSeries(rt.database, id);
    assert.deepEqual(ledger(db, id, 90003), held);
    h.approveRollback(report.slots[0].linked_id);
    await runSeries(rt.database, id);
    assert.equal(
      verifyLedger(db, id, 90003, 4, "completed", 1).audit,
      before.audit + 1,
    );
  });

  test("environment: backend termination during a run rolls back all item writes and charges one retry", async () => {
    const db = h.lab,
      rt = h.open(),
      id = await pause(rt.database, 90004);
    const before = ledger(db, id, 90004);
    let once = false;
    const fault = {
      ...rt.database,
      transaction: (work) =>
        rt.database.transaction((tx) =>
          work({
            async query(sql, args) {
              const v = await tx.query(sql, args);
              if (sql.startsWith("insert into vault_oracle.events") && !once) {
                once = true;
                const pid = (await tx.query("select pg_backend_pid()")).rows[0]
                  .revision;
                assert.match(pid, /^\d+$/);
                assert.equal(
                  db.sql(`select pg_terminate_backend(${pid},5000)`),
                  "t",
                );
              }
              return v;
            },
          }),
        ),
    };
    await runSeries(fault, id);
    assert.equal(
      verifyLedger(db, id, 90004, 4, "completed", 1).audit,
      before.audit,
    );
  });

  for (const [index, point] of ["after", "between", "close"].entries()) {
    test(
      "environment: durable budgets, leases and audit at " + point,
      async () => {
        const db = h.lab,
          game = 90010 + index,
          id = randomUUID();
        const audit = db.sql("select count(*) from vault_oracle.operator_log");
        await h.killRun(id, point, input(game, 101));
        const n = point === "after" ? 2 : point === "between" ? 100 : 101;
        const l = verifyLedger(
          db,
          id,
          game,
          n,
          point === "after"
            ? "running"
            : point === "between"
              ? "interrupted"
              : "finalizing",
        );
        assert.equal(String(l.audit), audit);
        assert.equal(l.limit, 111);
        const rt = h.open();
        if (point === "after") {
          await assert.rejects(runSeries(rt.database, id), /batch-busy/);
          h.expireBatch((await inspectRun(rt.database, id)).slots[0].linked_id);
        }
        await runSeries(rt.database, id);
        assert.equal(
          verifyLedger(db, id, game, 101, "completed").audit,
          l.audit,
        );
      },
    );
  }

  for (const [i, mode] of ["fast", "immediate"].entries()) {
    test(
      "environment: outage, " +
        mode +
        " server stop, stale lease and explicit continuity approval",
      async (t) => {
        const db = h.lab,
          game = 90100 + i,
          id = randomUUID();
        await h.killRun(id, "middle", input(game, 101));
        const old = h.open();
        const s = await inspectRun(old.database, id);
        const l = verifyLedger(db, id, game, 50, "running");
        const seal = captureEvidence(db.sql);
        const started = performance.now();
        db.shell(stop + mode);
        try {
          await assert.rejects(runSeries(old.database, id));
          const offline = h.open();
          await assert.rejects(runSeries(offline.database, id), {
            code: "connect",
          });
          assert.equal(offline.diagnostics.opens, 1);
          await offline.stop();
        } finally {
          db.shell(start);
        }
        const recovered = sameData(db, seal);
        assert.ok(recovered.pin !== seal.pin);
        assert.deepEqual(ledger(db, id, game), l);
        if (mode === "immediate")
          assert.equal(
            db.shell(
              "grep -Ec 'automatic recovery in progress|redo starts at' /tmp/server.log || true",
            ) !== "0",
            true,
          );
        const stale = checks(db, seal);
        assert.ok(stale.blocked.includes("continuity-review"));
        await assert.rejects(runSeries(old.database, id), {
          code: "primary-review",
        });
        assert.equal(old.continuity, "review");
        assert.deepEqual(ledger(db, id, game), l);
        await old.stop();
        // Fixture knows the old postmaster was stopped and this is the same
        // volume. A new boot alone or a new connection is never this approval.
        assert.notEqual(
          checks(db, { ...seal, pin: recovered.pin }).status,
          "BLOCKED",
        );
        h.pin(recovered.pin);
        const rt = h.open();
        await assert.rejects(runSeries(rt.database, id), /batch-busy/);
        h.expireBatch(s.slots[0].linked_id);
        assert.equal((await runSeries(rt.database, id)).state, "completed");
        const done = verifyLedger(db, id, game, 101, "completed");
        assert.equal(done.audit, l.audit);
        t.diagnostic(
          mode +
            " outage + verification + 51 remaining ms " +
            Math.round(performance.now() - started),
        );
      },
    );
  }

  test("environment: low max_connections, pool queue and lock timeout preserve a paused cursor", async (t) => {
    const db = h.lab;
    const old = h.open(),
      id = await pause(old.database, 90200);
    await old.stop();
    const e = captureEvidence(db.sql);
    db.sql("alter system set max_connections=5");
    db.restart();
    try {
      const restored = sameData(db, e);
      assert.equal(checks(db, restored, 2).status, "BLOCKED");
      assert.equal(checks(db, restored, 1).status, "WARN");
      h.pin(restored.pin);
      const rt = h.open({ poolSize: 1 });
      const lock = h.open({ poolSize: 1 });
      const gate = Promise.withResolvers(),
        ready = Promise.withResolvers();
      const holding = lock.database.transaction(async (tx) => {
        await tx.query(
          "select id from vault_oracle.runs where id=$1 for update",
          [id],
        );
        ready.resolve();
        await gate.promise;
      });
      try {
        await Promise.race([holding, ready.promise]);
        const begin = performance.now();
        await assert.rejects(runSeries(rt.database, id), { code: "55P03" });
        t.diagnostic(
          "run lock refusal ms " + Math.round(performance.now() - begin),
        );
      } finally {
        gate.resolve();
        await holding;
      }
      sameData(db, e);
      const entered = Promise.withResolvers();
      const slow = rt.database.transaction(async (tx) => {
        entered.resolve();
        await tx.query("select pg_sleep(0.25)");
      });
      await Promise.race([slow, entered.promise]);
      try {
        const done = await runSeries(rt.database, id);
        await slow;
        assert.equal(done.state, "completed");
        assert.ok(rt.diagnostics.queued > 0);
        t.diagnostic("resume under load " + JSON.stringify(rt.diagnostics));
        verifyLedger(db, id, 90200, 4, "completed");
      } finally {
        await rt.stop();
        await lock.stop();
      }
    } finally {
      db.sql("alter system reset max_connections");
      db.restart();
      h.pin(captureEvidence(db.sql).pin);
    }
  });

  test("environment: replacement primary rejects stale evidence and restores a current audited copy", async () => {
    const source = h.lab;
    const rt = h.open();
    const completed = randomUUID();
    await registerRun(rt.database, completed, input(90300));
    await runSeries(rt.database, completed);
    const id = await pause(rt.database, 90301);
    const request = randomUUID();
    source.sql(
      "create role environment_reviewer login noinherit;grant vault_oracle_operator to environment_reviewer;",
    );
    const login =
      "set session authorization environment_reviewer;begin;set local role vault_oracle_operator;";
    const root = source.sql(
      login +
        `select vault_oracle.retention_plan('${completed}')#>>'{manifest,sha256}';commit;`,
    );
    assert.match(root, /^[0-9a-f]{64}$/);
    const decision = `select vault_oracle.operate('${request}','archive','${completed}',
 vault_oracle.retention_plan('${completed}')->>'fingerprint','preserve-completed',gen_random_uuid());`;
    assert.equal(
      source.sql(login + decision + "rollback;select current_user"),
      "applied\nenvironment_reviewer",
    );
    assert.equal(
      source.sql(
        `select count(*) from vault_oracle.operator_log where request_id='${request}'`,
      ),
      "0",
    );
    assert.equal(
      source.sql(login + decision + "commit;select current_user"),
      "applied\nenvironment_reviewer",
    );
    const dump = () =>
      source.shell("pg_dump -h /tmp -U postgres -n vault_oracle postgres");
    const older = dump();
    const next = new globalThis.AbortController();
    await runSeries(rt.database, id, {
      signal: next.signal,
      onProgress: () => next.abort(),
    });
    const latest = verifyLedger(source, id, 90301, 3, "interrupted");
    const targetReview = randomUUID();
    await h.killRun(targetReview, "before", input(90302));
    h.expireBatch(
      (await inspectRun(rt.database, targetReview)).slots[0].linked_id,
    );
    await runSeries(rt.database, targetReview);
    verifyLedger(source, targetReview, 90302, 1, "review", 0, 1);
    const current = dump(),
      anchor = captureEvidence(source.sql);
    const verifyAudit = (lab) =>
      assert.equal(
        lab.sql(
          login +
            `select vault_oracle.verify_package('${completed}','${root}');
 select count(*) from vault_oracle.operator_log where actor='environment_reviewer' and request_id='${request}' and result='applied';commit;`,
        ),
        "t\n1",
      );
    verifyAudit(source);
    source.shell(stop + "fast");
    try {
      await assert.rejects(runSeries(rt.database, id));
      for (const [stale, copy] of [
        [true, older],
        [false, current],
      ]) {
        const target = cluster();
        try {
          h.selectLab(target);
          target.sql(
            "create role vault_oracle_writer nologin noinherit; create role vault_oracle_operator nologin noinherit;create role environment_reviewer login noinherit;grant vault_oracle_operator to environment_reviewer;",
          );
          target.shell(
            "psql -Xq -1 -h /tmp -U postgres -v ON_ERROR_STOP=1",
            copy + "\n",
          );
          h.provisionTarget();
          const candidate = captureEvidence(target.sql);
          const report = checks(target, {
            pin: candidate.pin,
            snapshot: anchor.snapshot,
          });
          assert.ok(candidate.pin !== anchor.pin);
          assert.equal(checks(target, anchor).status, "BLOCKED");
          verifyAudit(target);
          const oldRoute = h.open({ primaryPin: anchor.pin });
          await assert.rejects(runSeries(oldRoute.database, id), {
            code: "primary-review",
          });
          assert.equal(oldRoute.continuity, "review");
          await oldRoute.stop();
          sameData(target, candidate);
          if (stale) {
            assert.ok(report.blocked.includes("continuity-review"));
            assert.equal(report.status, "BLOCKED");
            verifyLedger(target, id, 90301, 2, "interrupted");
            continue;
          }
          assert.equal(report.status, "WARN", report.blocked.join(","));
          assert.ok(report.warnings.includes("manual-review"));
          sameData(target, anchor);
          assert.deepEqual(ledger(target, id, 90301), latest);
          verifyLedger(target, targetReview, 90302, 1, "review", 0, 1);
          // The source is stopped, all 12 table digests match and ACLs were checked.
          const approved = h.open({ primaryPin: candidate.pin });
          try {
            await assert.rejects(
              approved.database.transaction((tx) =>
                tx.query("set local role vault_oracle_operator"),
              ),
              { code: "42501" },
            );
            const denied = await approved.database.transaction((tx) =>
              tx.query(
                `select vault_oracle.operate(gen_random_uuid(),'hold',$1,$2,'insufficient-evidence',gen_random_uuid())`,
                [id, "0".repeat(64)],
              ),
            );
            assert.equal(denied.rows[0].revision, "denied");
            assert.equal(
              target.sql(
                "select actor from vault_oracle.operator_log where result='denied' order by seq desc limit 1",
              ),
              "oracle_runtime",
            );
            await runSeries(approved.database, id);
            verifyLedger(target, id, 90301, 4, "completed");
            assert.equal(
              (await runSeries(approved.database, targetReview)).state,
              "review",
            );
            verifyLedger(target, targetReview, 90302, 1, "review", 0, 1);
          } finally {
            await approved.stop();
          }
        } finally {
          h.selectLab(source);
          target.stop();
        }
      }
    } finally {
      h.selectLab(source);
      source.shell(start);
      h.pin(sameData(source, anchor).pin);
    }
  });

  test("environment: simulated transaction reassignment across two direct backends, no external pooler", async (t) => {
    // Deliberately change the selected physical connection at each transaction.
    // This checks the caller contract, NOT frontend/server protocol multiplexing.
    const clients = [h.open({ poolSize: 1 }), h.open({ poolSize: 1 })];
    const seen = new Set();
    let calls = 0,
      last;
    const rotating = {
      unverifiedPrimary: true,
      transaction: (work) =>
        clients[calls++ % 2].database.transaction(async (tx) => {
          const clean = await tx.query(
            `select jsonb_build_object('pid',pg_backend_pid(),'clean',
   session_user='oracle_runtime' and current_user='vault_oracle_writer'
   and current_setting('search_path')='pg_catalog'
   and nullif(current_setting('vault_oracle.game_id',true),'') is null
   and nullif(current_setting('vault_oracle.batch_id',true),'') is null
   and not exists(select from pg_prepared_statements)
   and not exists(select from pg_locks where locktype='advisory' and pid=pg_backend_pid())) as head`,
            [],
          );
          const { pid, clean: ok } = clean.rows[0].head;
          assert.ok(ok);
          assert.notEqual(pid, last);
          last = pid;
          seen.add(pid);
          const result = await work(tx);
          assert.equal(
            (await tx.query("select pg_backend_pid()")).rows[0].revision,
            String(pid),
          );
          return result;
        }),
    };
    const id = await pause(rotating, 90400);
    const baseline = ledger(h.lab, id, 90400);
    const denied = await rotating.transaction((tx) =>
      tx.query(
        `select vault_oracle.operate(gen_random_uuid(),'hold',$1,$2,'insufficient-evidence',gen_random_uuid())`,
        [id, "0".repeat(64)],
      ),
    );
    assert.equal(denied.rows[0].revision, "denied");
    assert.equal((await runSeries(rotating, id)).state, "completed");
    assert.equal(
      verifyLedger(h.lab, id, 90400, 4, "completed").audit,
      baseline.audit + 1,
    );
    assert.equal(seen.size, 2);
    t.diagnostic("alternating direct sessions transactions=" + calls);
  });
}
