import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { after, before, test } from "node:test";
import { cluster } from "./release-lab.mjs";
import { measureLifecycle, migration } from "./release-lifecycle-scale.mjs";

const hash = (text) => createHash("sha256").update(text).digest("hex");
function phase11(db) {
  db.sql(
    readdirSync("supabase/migrations")
      .filter((f) => /0019_oracle|002[0-3]_oracle/.test(f))
      .sort()
      .map((f) => readFileSync("supabase/migrations/" + f, "utf8"))
      .join("\n"),
  );
}
function seed(db, game, review = false) {
  const run = randomUUID();
  const sample = (t) => ({
    source: "igdb",
    gameId: game,
    observedAt: t,
    status: "complete",
    references: [11],
    rows: [
      {
        date_format: { format: "YYYY" },
        game,
        id: 11,
        platform: 6,
        release_region: 8,
        y: 2026 + t,
      },
    ],
  });
  const items = JSON.stringify([
    sample(1),
    sample(2),
    ...(review ? [sample(3)] : []),
  ]);
  const digest = hash(items);
  const batch = hash(run + ":0:" + digest)
    .slice(0, 32)
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.*)$/, "$1-$2-$3-$4-$5");
  const records = (y) =>
    JSON.stringify([
      {
        sourceId: 11,
        platformId: 6,
        regionId: 8,
        precision: "year",
        value: String(y),
      },
    ]);
  const state = review ? "review" : "completed";
  const reason = review ? "'commit-unknown'" : "null";
  db.sql(`begin;
 insert into vault_oracle.baselines values('igdb',${game},1,1,'${records(2027)}');
 update vault_oracle.baselines set revision=2,observed_ms=2,records='${records(2028)}' where game_id=${game};
 insert into vault_oracle.events values ('igdb',${game},2,1,2,'igdb:${game}:2:delayed:11:11','delayed','${records(2027).slice(1, -1)}','${records(2028).slice(1, -1)}');
 insert into vault_oracle.batches(id,items,processed,state,attempts,reason)
 values('${batch}','${items}',2,'${state}',${Number(review)},${reason});
 insert into vault_oracle.runs(id,fingerprint,total,processed,state,reason,review_count,executions,retries,execution_limit,retry_limit)
 values('${run}','${hash("oracle:v1:" + digest)}',${review ? 3 : 2},2,'${state}',${reason},${Number(review)},${review ? 3 : 2},0,12,10);
 insert into vault_oracle.run_slots values('${run}',0,'${batch}','${batch}','${digest}');
 commit;`);
  return { run, batch };
}

test("archive-only transfer restores all parts into an empty PostgreSQL database", (t) => {
  const lab = cluster();
  try {
    phase11(lab);
    measureLifecycle(lab, seed(lab, 8001).run, t);
  } finally {
    lab.stop();
  }
});

let db, initial, standing;
const snapshot = () =>
  db.sql(`select vault_oracle.fingerprint(to_jsonb(x)) from vault_oracle.runs x order by id;
select count(*) from vault_oracle.receipts;select count(*) from vault_oracle.events;`);
const reviewSQL = "set session authorization reviewer; ";
const op = (sql) => db.sql(reviewSQL + sql);
const plan = (id, limit = null) =>
  JSON.parse(
    op(
      `begin read only;select vault_oracle.retention_plan('${id}',${limit});commit;`,
    ),
  );
const reasons = {
  archive: "preserve-completed",
  restore: "isolated-verification",
  rollback: "fenced-primary-rollback",
  hold: "insufficient-evidence",
  "record-commit": "checkpoint-proven",
  "resume-ready": "continuity-verified",
  "set-limit": "capacity-reviewed",
  "set-copy-limit": "capacity-reviewed",
};
function statement(p, action, request = randomUUID(), evidence = randomUUID()) {
  return `select vault_oracle.operate('${request}','${action}','${p.target}','${p.fingerprint}','${reasons[action]}',${evidence ? "'" + evidence + "'" : "null"},${p.trusted ? "'" + p.trusted + "'" : "null"},${p.proposedLimit ?? null});`;
}
const restorePlan = (id, root) =>
  JSON.parse(op(`select vault_oracle.restore_plan('${id}','${root}')`));
const check = (id, root, restored = false) =>
  op(`select vault_oracle.verify_package('${id}','${root}',${restored})`);
before(() => {
  db = cluster();
  phase11(db);
  initial = seed(db, 8002);
  standing = seed(db, 8003, true);
  const evidence = () =>
    db.sql(
      [
        "runs",
        "run_slots",
        "run_history",
        "batches",
        "baselines",
        "events",
        "receipts",
      ]
        .map(
          (name) =>
            `select jsonb_agg(t order by t::text) from vault_oracle.${name} t;`,
        )
        .join("\n"),
    );
  const prior = evidence();
  db.sql(migration());
  assert.equal(evidence(), prior);
  db.sql(
    "create role reviewer login;grant vault_oracle_operator to reviewer;create role worker login;grant vault_oracle_writer to worker;",
  );
});
after(() => db?.stop());

test("upgrade, dry run and storage preserve review and all seven input relations", () => {
  const before = snapshot();
  const { inspectedAt, ...a } = plan(initial.run);
  assert.ok(inspectedAt);
  const b = plan(initial.run);
  delete b.inspectedAt;
  assert.deepEqual(a, b);
  assert.equal(a.eligible, true);
  assert.equal(a.archiveRecords, 4);
  const held = plan(standing.batch);
  assert.equal(held.issue, "uncertain");
  assert.equal(held.eligible, false);
  assert.equal(held.reclaimableBytes, 0);
  const report = JSON.parse(
    op("begin read only;select vault_oracle.storage_report();commit;"),
  );
  assert.equal(report.rows.audit, 0);
  assert.equal(report.reviewRuns, 1);
  assert.equal(report.reviewBatches, 1);
  assert.equal(report.manifestBytes, report.capacity.manifest_bytes);
  assert.equal(report.completedRuns, 1);
  assert.equal(report.rows.receipts, 4);
  assert.equal(report.rows.events, 2);
  assert.ok(report.physicalBytes > 0 && report.archiveCandidateUpperBytes > 0);
  assert.equal(snapshot(), before);
});

test("unauthorized principal, missing evidence, unsupported decisions and stale plans are audited", () => {
  const id = standing.batch;
  const p = plan(id);
  const baseline = snapshot();
  assert.equal(
    db.sql("set session authorization worker;" + statement(p, "rollback")),
    "denied",
  );
  assert.equal(op(statement(p, "rollback", randomUUID(), null)), "rejected");
  assert.equal(op(statement(p, "archive")), "protected");
  assert.equal(op(statement(p, "record-commit")), "not-proven");
  assert.equal(
    op(statement(p, "hold").replace("'hold'", "'delete'")),
    "rejected",
  );
  const request = randomUUID(),
    decision = statement(p, "hold", request);
  assert.equal(op(decision), "applied");
  assert.equal(op(decision), "already-applied");
  assert.equal(op(statement(p, "rollback", request)), "request-conflict");
  assert.equal(op(statement(p, "rollback")), "stale-plan");
  assert.equal(snapshot(), baseline);
  assert.equal(
    op(
      "select count(*) from vault_oracle.operator_log where actor='worker' and result='denied';select count(*) from vault_oracle.operator_log where actor='reviewer' and result='applied';",
    ),
    "1\n1",
  );
  assert.equal(
    db.sql(`select bool_and(not has_table_privilege(rolname,c.oid,'insert,delete,update,truncate'))
 from pg_class c cross join pg_roles r where c.relkind='r' and c.relnamespace='vault_oracle'::regnamespace
 and rolname in ('reviewer','anon','authenticated','service_role')`),
    "t",
  );
  assert.equal(
    db.sql(`begin;set local role vault_oracle_writer;set local vault_oracle.batch_id='${id}';
 do $$ begin update vault_oracle.batches set state='interrupted',reason='rollback-confirmed' where id='${id}';
 raise exception 'bypass';exception when raise_exception then if sqlerrm<>'operator-required' then raise;end if;end $$;rollback;`),
    "",
  );
});

test("inconsistent receipt or event, broken link, orphan, incomplete plan and exhausted budget remain protected", () => {
  const { run, batch } = initial;
  const issue = (sql) =>
    db.sql(
      `begin;${sql};set local role vault_oracle_operator;select vault_oracle.retention_plan('${run}')->>'issue';rollback;`,
    );
  assert.equal(
    issue(
      "delete from vault_oracle.receipts where game_id=8002 and revision=2",
    ),
    "inconsistent-stream",
  );
  assert.equal(
    issue("update vault_oracle.events set revision=7 where game_id=8002"),
    "inconsistent-stream",
  );
  assert.equal(
    issue(
      "delete from vault_oracle.receipts where game_id=8002 and revision=1",
    ),
    "missing-receipt",
  );
  assert.equal(
    issue(
      `update vault_oracle.run_slots set linked_id=null where run_id='${run}'`,
    ),
    "broken-link",
  );
  assert.equal(
    issue(
      `update vault_oracle.runs set state='failed',execution_limit=executions where id='${run}'`,
    ),
    "budget-exhausted",
  );
  assert.equal(
    issue(
      `update vault_oracle.runs set state='planning',processed=0 where id='${run}';update vault_oracle.run_slots set linked_id=null where run_id='${run}'; delete from vault_oracle.batches where id='${batch}'`,
    ),
    "incomplete-plan",
  );
  const lost = randomUUID();
  db.sql(`insert into vault_oracle.batches(id,items) values('${lost}','[{}]')`);
  assert.equal(plan(lost).issue, "unassigned");
  assert.equal(
    op(
      `select issue from vault_oracle.operation_queue where batch_id='${lost}'`,
    ),
    "unassigned",
  );
  assert.equal(op(statement(plan(lost), "archive")), "protected");
  const p = plan(run);

  assert.equal(
    op(statement(plan(standing.batch), "resume-ready")),
    "protected",
  );
  assert.equal(op(statement(p, "record-commit")), "applied");
});

test("stale live evidence refuses archive; corrupt and missing parts cannot be restored", () => {
  const { run } = seed(db, 8004);
  const p = plan(run);
  db.sql(
    "update vault_oracle.receipts set snapshot_hash=sha256('different'::bytea) where game_id=8004 and revision=1",
  );
  assert.equal(op(statement(p, "archive")), "stale-plan");
  db.sql(
    "update vault_oracle.receipts set snapshot_hash=sha256(convert_to(jsonb_build_array(prior)::text,'UTF8')) from vault_oracle.events e where receipts.game_id=e.game_id and receipts.game_id=8004 and receipts.revision=1",
  );
  const current = plan(run);
  assert.equal(op(statement(current, "archive")), "applied");
  const root = current.manifest.sha256;
  assert.equal(check(run, root), "t");
  assert.equal(check(run, "0".repeat(64)), "f");
  assert.equal(op(statement(plan(run), "archive")), "already-archived");
  db.sql(
    `update vault_oracle.archive_parts set body=body||'{"processed":0}' where run_id='${run}' and kind='batch'`,
  );
  assert.equal(check(run, root), "f");
  assert.equal(
    op(statement(restorePlan(run, root), "restore")),
    "invalid-restore",
  );
  db.sql(
    `delete from vault_oracle.archive_parts where run_id='${run}' and kind='slot'`,
  );
  assert.equal(check(run, root), "f");
  assert.equal(
    db.sql(
      `select count(*) from vault_oracle.restored_parts where run_id='${run}'`,
    ),
    "0",
  );
});

function terminate(point, sql) {
  const pauses = {
    archive: "archive_parts",
    restore: "restored_parts",
    review: "batches",
    audit: "operator_log",
  };
  const table = pauses[point];
  const lock =
    point === "plan" ? "receipts" : point === "verify" ? "archive_parts" : null;
  // In disposable PG only. Hold the client inside a statement, not just
  // between Node callbacks. AFTER STATEMENT pauses after real row writes.
  if (table)
    db.sql(`create function public.halt_lab() returns trigger language plpgsql as $$begin perform pg_sleep(3);return null;end$$;
 create trigger halt_lab after ${point === "review" ? "update" : "insert"} on vault_oracle.${table} for each statement execute function public.halt_lab();`);
  const body =
    point === "after"
      ? sql + "\ncommit \\; select pg_sleep(3);"
      : sql + (point === "before" ? "\nselect pg_sleep(3);" : "") + "\ncommit;";
  try {
    const output = db.shell(
      `set -eu
 cat >/tmp/operation.sql
 admin(){ psql -XqAt -h /tmp -U postgres -v ON_ERROR_STOP=1 -c "$1"; }
 wait_for(){ for i in $(seq 1 200);do if [ "$(admin "$1")" = 1 ];then return 0;fi;sleep 0.02;done;return 1; }
 ${
   lock
     ? `PGAPPNAME=blocker psql -XqAt -h /tmp -U postgres -c "begin;lock table vault_oracle.${lock} in access exclusive mode;select pg_sleep(3);rollback" >/dev/null &
 blocker=$!
 wait_for "select count(*) from pg_stat_activity where application_name='blocker' and wait_event='PgSleep'"`
     : ""
 }
 PGAPPNAME=operation psql -XqAt -h /tmp -d postgres -U reviewer -v ON_ERROR_STOP=1 -f /tmp/operation.sql >/tmp/reply &
 worker=$!
 wait_for "select count(*) from pg_stat_activity where application_name='operation' and ${lock ? "wait_event_type='Lock'" : "wait_event='PgSleep'"}"
 ${point === "after" ? `test "$(admin "select count(*) from vault_oracle.operator_log where request_id='${sql.match(/[a-f0-9-]{36}/)[0]}' and result='applied'")" = 1` : ""}
 kill -KILL "$worker"
 code=0; wait "$worker" || code=$?
 test "$code" = 137
 ${lock ? 'wait "$blocker"' : ""}
 wait_for "select (count(*)=0)::int from pg_stat_activity where application_name='operation'"
 echo "$code"`,
      "begin;\n" + body + "\n",
    );
    assert.equal(output, "137");
  } finally {
    if (table)
      db.sql(
        `drop trigger halt_lab on vault_oracle.${table};drop function public.halt_lab();`,
      );
  }
}

for (const [i, point] of [
  "plan",
  "archive",
  "verify",
  "before",
  "after",
  "review",
  "audit",
  "restore",
].entries()) {
  test("native psql SIGKILL: " + point, () => {
    const review = ["review", "audit"].includes(point);
    const { run, batch } = seed(db, 8100 + i, review);
    const id = review ? batch : run;
    const p = plan(id);
    const root = p.manifest.sha256;
    if (["verify", "restore"].includes(point))
      assert.equal(op(statement(p, "archive")), "applied");
    const prepared = point === "restore" ? restorePlan(id, root) : p;
    const request = randomUUID();
    const apply = statement(
      prepared,
      review ? "rollback" : point === "restore" ? "restore" : "archive",
      request,
    );
    const sql =
      point === "plan"
        ? `select vault_oracle.retention_plan('${run}');`
        : point === "verify"
          ? `select vault_oracle.verify_package('${run}','${root}');`
          : apply;
    const budget = () =>
      db.sql(`select executions,retries,execution_limit,retry_limit,processed from vault_oracle.runs where id='${run}';
 select count(*) from vault_oracle.receipts where game_id=${8100 + i};
 select count(*),count(distinct event_id) from vault_oracle.events where game_id=${8100 + i};`);
    const before = budget(),
      original = snapshot();
    const audit = () =>
      op(
        `select count(*) from vault_oracle.operator_log where request_id='${request}' and result='applied'`,
      );
    const copies = () =>
      db.sql(
        `select count(*) from vault_oracle.archive_parts where run_id='${run}';select count(*) from vault_oracle.restored_parts where run_id='${run}'`,
      );
    const counts = copies();
    terminate(point, sql);
    assert.equal(budget(), before);
    assert.equal(snapshot(), original);
    assert.equal(audit(), point === "after" ? "1" : "0");
    assert.equal(copies(), point === "after" ? "4\n0" : counts);
    if (point === "after") {
      // Resolve the missing acknowledgement by reading durable audit + package.
      assert.equal(check(run, root), "t");
    } else if (point === "verify") {
      assert.equal(check(run, root), "t");
    } else {
      // Only after verified backend exit, same isolated primary and rollback.
      if (review) assert.equal(plan(id).issue, "uncertain");
      if (point === "plan") assert.equal(plan(id).fingerprint, p.fingerprint);
      assert.equal(op(apply), "applied");
      assert.equal(op(apply), "already-applied");
      assert.equal(audit(), "1");
    }
    assert.equal(budget(), before);
    if (review) {
      assert.equal(plan(id).issue, "interrupted");
      assert.equal(op(statement(plan(id), "resume-ready")), "applied");
      assert.equal(copies(), "0\n0");
    } else {
      assert.equal(check(run, root), "t");
      assert.equal(copies(), point === "restore" ? "4\n4" : "4\n0");
      if (point === "restore") assert.equal(check(run, root, true), "t");
    }
  });
}

test("unexpected metadata or a different frozen payload is not eligible even on completed rows", () => {
  const id = initial.run,
    b = initial.batch;
  for (const change of [
    `history='[{"event":"completed","token":"fake"}]'`,
    `items=jsonb_set(items,'{0,rows,0,y}','2030')`,
  ]) {
    // Inject corruption as lab owner only, rolling back all fixture changes.
    assert.equal(
      db.sql(`begin;alter table vault_oracle.batches disable trigger coordinate_batch;
 update vault_oracle.batches set ${change} where id='${b}';
 set local role vault_oracle_operator;select vault_oracle.retention_plan('${id}')->>'issue';rollback;`),
      "inconsistent-package",
    );
  }
});

test("global admission cap survives restart and new IDs; no deletion on refusal", (t) => {
  const id = initial.run;
  const proposal = plan(id, 4194304);
  assert.equal(op(statement(proposal, "set-limit")), "applied");
  const make = (
    key,
    n,
  ) => `with item as (select jsonb_build_object('source','igdb','gameId',9000,'status','complete','observedAt',1,
 'references',jsonb_agg(n),'rows',jsonb_agg(jsonb_build_object('game',9000,'id',n,'y',2028,'platform',6,'release_region',8,'date_format',jsonb_build_object('format','YYYY')))) v
 from generate_series(1,${n}) n)
 insert into vault_oracle.batches(id,items) select '${key}',jsonb_agg(v) from item cross join generate_series(1,100);`;
  const first = randomUUID();
  db.sql(make(first, 340));
  const bytes = Number(
    db.sql(
      `select octet_length(items::text) from vault_oracle.batches where id='${first}'`,
    ),
  );
  t.diagnostic("large manifest bytes: " + bytes);
  assert.ok(bytes > 3500000 && bytes < 4194304);
  const read = () =>
    db.sql(
      "select manifest_bytes,manifest_limit,(select count(*) from vault_oracle.batches) from vault_oracle.capacity",
    );
  const baseline = read();
  db.restart();
  const next = randomUUID();
  db.sql(
    `do $$ begin ${make(next, 100)} raise exception 'admission bypass';exception when raise_exception then if sqlerrm<>'manifest-capacity' then raise;end if;end $$;`,
  );
  assert.equal(read(), baseline);
  assert.equal(
    db.sql(`select count(*) from vault_oracle.batches where id='${next}'`),
    "0",
  );
  assert.equal(op(statement(plan(id, 4000000), "set-limit")), "unsafe-limit");
  assert.equal(read(), baseline);
  assert.equal(op(statement(plan(id, 67108864), "set-limit")), "applied");
  db.sql(make(next, 100));
  assert.equal(
    db.sql(
      `select count(*) from vault_oracle.batches where id in ('${first}','${next}')`,
    ),
    "2",
  );
});

test("two actual sessions: contender gets busy, then cannot reuse the stale decision", () => {
  const { batch } = seed(db, 8301, true);
  const p = plan(batch);
  const first = statement(p, "hold"),
    second = statement(p, "rollback");
  const output = db.shell(
    `set -eu
 cat >/tmp/two.sql
 PGAPPNAME=first psql -XqAt -h /tmp -U reviewer -d postgres -v ON_ERROR_STOP=1 -f /tmp/two.sql >/tmp/first &
 first=$!
 for i in $(seq 1 100);do
 if [ "$(psql -XqAt -h /tmp -U postgres -c "select count(*) from pg_stat_activity where application_name='first' and wait_event='PgSleep'")" = 1 ];then break;fi
 sleep 0.02;done
 psql -XqAt -h /tmp -U reviewer -d postgres -v ON_ERROR_STOP=1 <<'SECOND'
 ${second}
SECOND
 wait "$first"
 cat /tmp/first`,
    `begin;\n${first}\nselect pg_sleep(2);\ncommit;\n`,
  );
  assert.equal(output, "busy\napplied");
  assert.equal(op(second), "stale-plan");
  assert.equal(plan(batch).issue, "uncertain");
});

test("copy quota is independent of admission and never deletes the source", () => {
  const { run } = seed(db, 8302);
  assert.equal(op(statement(plan(run, 4194304), "set-copy-limit")), "applied");
  const original = snapshot();
  const saved = db.sql("select copy_bytes from vault_oracle.capacity");
  assert.match(saved, /^\d+$/);
  db.sql("update vault_oracle.capacity set copy_bytes=copy_limit");
  assert.equal(op(statement(plan(run), "archive")), "copy-capacity");
  assert.equal(snapshot(), original);
  assert.equal(
    db.sql(
      `select count(*) from vault_oracle.archive_parts where run_id='${run}'`,
    ),
    "0",
  );
  db.sql(`update vault_oracle.capacity set copy_bytes=${saved}`);
  assert.equal(
    op(statement(plan(run, 134217728), "set-copy-limit")),
    "applied",
  );
  assert.equal(op(statement(plan(run), "archive")), "applied");
});

test("immutable decision log and exhausted rollback clearance cannot reopen work", () => {
  const { batch, run } = seed(db, 8401, true);
  db.sql(
    `update vault_oracle.runs set execution_limit=executions where id='${run}'`,
  );
  const p = plan(batch);
  assert.equal(p.issue, "uncertain");
  assert.equal(op(statement(p, "rollback")), "applied");
  const after = plan(batch);
  assert.equal(after.issue, "budget-exhausted");
  assert.equal(after.executions, p.executions);
  assert.equal(after.retries, p.retries);
  assert.equal(op(statement(after, "resume-ready")), "protected");
  assert.equal(op(statement(plan(run), "archive")), "protected");
  db.sql(`do $$ begin
  begin update vault_oracle.operator_log set actor='rewritten';raise exception 'mutated';exception when raise_exception then if sqlerrm<>'append-only' then raise;end if;end;
  begin delete from vault_oracle.run_history;raise exception 'deleted';exception when raise_exception then if sqlerrm<>'append-only' then raise;end if;end;
 end $$;`);
});

test("full private schema dump preserves archived parts, audit, capacity and pending state", () => {
  const id = randomUUID();
  const digest = hash("pending");
  db.sql(`insert into vault_oracle.runs(id,fingerprint,total,execution_limit,retry_limit)
 values('${id}','${hash("oracle:v1:" + digest)}',1,11,10);
 insert into vault_oracle.run_slots(run_id,position,expected_id,digest) values('${id}',0,'${hash(id + ":0:" + digest).slice(0, 32)}','${digest}')`);
  const pending = plan(id);
  assert.equal(pending.issue, "incomplete-plan");
  assert.equal(op(statement(pending, "archive")), "protected");
  const { run } = seed(db, 8402);
  const prepared = plan(run);
  assert.equal(op(statement(prepared, "archive")), "applied");
  const root = prepared.manifest.sha256;
  db.shell(`createdb -h /tmp -U postgres replay
 pg_dump -h /tmp -U postgres -n vault_oracle -f /tmp/private.sql postgres
 psql -Xq -1 -h /tmp -U postgres -v ON_ERROR_STOP=1 -d replay -f /tmp/private.sql`);
  const query = `select count(*),max(seq) from vault_oracle.operator_log;
 select * from vault_oracle.capacity;
 select count(*),sum(processed),sum(executions),sum(retries) from vault_oracle.runs;
 select count(*) from vault_oracle.receipts;select count(*) from vault_oracle.events;
 select count(*) from vault_oracle.restored_parts;
 select count(*) from vault_oracle.run_history;
 select vault_oracle.verify_package('${run}','${root}');
 select vault_oracle.retention_plan('${id}')->>'issue';`;
  const source = db.sql(query);
  assert.ok(source.endsWith("t\nincomplete-plan"));
  assert.equal(
    db.shell(
      "psql -XqAt -h /tmp -U postgres -d replay -v ON_ERROR_STOP=1",
      query,
    ),
    source,
  );
});
