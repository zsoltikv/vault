import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import {
  captureEvidence,
  deploymentPreflight,
} from "../../server/oracle/preflight.ts";
import { cluster } from "./release-lab.mjs";

// Actual distinct login sessions on the disposable cluster's private Unix
// socket. No SET SESSION AUTHORIZATION or privileged decision connection.
function fixture(t) {
  const db = cluster();
  t.after(() => db.stop());
  // Delivery joins the private Push queue and VAULT membership from 0025.
  db.sql(`create schema auth;
    create table auth.users(id uuid primary key);
    create table auth.identities(user_id uuid references auth.users, provider text, provider_id text);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;`);
  db.sql(
    readdirSync("supabase/migrations")
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .map((f) => readFileSync("supabase/migrations/" + f, "utf8"))
      .join("\n"),
  );
  db.sql(`create role oracle_runtime login noinherit connection limit 2;
 grant vault_oracle_writer to oracle_runtime with inherit false,set true;
 create role lab_operator login noinherit;
 grant vault_oracle_operator to lab_operator with inherit false,set true;`);
  return db;
}

test("actual operator login: disconnect rolls back capacity and audit; reconnect is idempotent", (t) => {
  const db = fixture(t);
  const id = randomUUID(),
    request = randomUUID(),
    proof = randomUUID();
  db.sql(
    `insert into vault_oracle.batches(id,items) values ('${id}','[{"source":"igdb","gameId":700,"observedAt":1,"status":"complete","references":[],"rows":[]}]')`,
  );
  const operator = (sql) =>
    db.shell(
      "psql -XqAt -h /tmp -d postgres -U lab_operator -v ON_ERROR_STOP=1",
      "begin;set local role vault_oracle_operator;" + sql,
    );
  const plan = operator(
    `select vault_oracle.retention_plan('${id}',8388608)->>'fingerprint';commit;`,
  );
  assert.match(plan, /^[a-f0-9]{64}$/);
  const decide = (req) =>
    `select vault_oracle.operate('${req}','set-limit','${id}','${plan}','capacity-reviewed','${proof}',null,8388608);`;
  const before = captureEvidence(db.sql);
  // EOF before COMMIT disconnects psql, the server must abort both effects.
  assert.equal(operator(decide(request)), "applied");
  assert.ok(captureEvidence(db.sql).snapshot === before.snapshot);
  assert.equal(
    operator(
      `select session_user,current_user;${decide(request)}commit;select session_user,current_user,has_schema_privilege('vault_oracle','usage');`,
    ),
    "lab_operator|vault_oracle_operator\napplied\nlab_operator|lab_operator|f",
  );
  assert.equal(operator(decide(request) + "commit;"), "already-applied");
  assert.equal(operator(decide(randomUUID()) + "commit;"), "stale-plan");
  const writer = db.shell(
    "psql -XqAt -h /tmp -d postgres -U oracle_runtime -v ON_ERROR_STOP=1",
    "begin;set local role vault_oracle_writer;" +
      decide(randomUUID()) +
      "commit;select current_user;",
  );
  assert.equal(writer, "denied\noracle_runtime");
  assert.equal(
    db.sql(
      "select manifest_limit from vault_oracle.capacity;select actor,result from vault_oracle.operator_log order by seq;",
    ),
    "8388608\nlab_operator|applied\nlab_operator|stale-plan\noracle_runtime|denied",
  );
});

test("deployment inspection blocks indirect privilege paths and unsafe login defaults", (t) => {
  const db = fixture(t);
  const e = captureEvidence(db.sql);
  const check = () =>
    deploymentPreflight(db.sql, {
      mode: "direct",
      poolSize: 2,
      primaryPin: e.pin,
      snapshot: e.snapshot,
    });
  assert.equal(check().status, "PASS");
  for (const [change, restore, reason] of [
    [
      "alter role oracle_runtime set synchronous_commit=off",
      "alter role oracle_runtime reset synchronous_commit",
      "transaction",
    ],
    [
      "alter role oracle_runtime in database postgres set default_transaction_isolation='serializable'",
      "alter role oracle_runtime in database postgres reset default_transaction_isolation",
      "transaction",
    ],
    [
      "create role bridge nologin;grant vault_oracle_operator to bridge;grant bridge to authenticated with inherit false",
      "drop role bridge",
      "acl",
    ],
    [
      "grant vault_oracle_writer to lab_operator with inherit false",
      "revoke vault_oracle_writer from lab_operator",
      "acl",
    ],
  ]) {
    db.sql(change);
    try {
      const result = check();
      assert.equal(result.status, "BLOCKED", reason);
      assert.ok(result.blocked.includes(reason));
    } finally {
      db.sql(restore);
    }
    assert.equal(check().status, "PASS");
  }
});

test("preflight refuses a rewound audit sequence and duplicate receipt revision even with a matching row snapshot", (t) => {
  const db = fixture(t);
  const check = () => {
    const e = captureEvidence(db.sql);
    return deploymentPreflight(db.sql, {
      mode: "direct",
      poolSize: 1,
      primaryPin: e.pin,
      snapshot: e.snapshot,
    });
  };
  db.sql(`insert into vault_oracle.operator_log(actor,action,reason,result) values ('lab_operator','hold','insufficient-evidence','denied');
 select setval('vault_oracle.operator_log_seq_seq',1,false);`);
  assert.ok(check().blocked.includes("invariants"));
  db.sql(`select setval('vault_oracle.operator_log_seq_seq',1,true);
 insert into vault_oracle.baselines values ('igdb',401,1,100,'[]');`);
  assert.equal(check().status, "PASS");
  db.sql(
    "insert into vault_oracle.receipts select source,game_id,99,revision,snapshot_hash from vault_oracle.receipts",
  );
  assert.ok(check().blocked.includes("invariants"));
});
