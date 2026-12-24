// Test-only: fixed statements against release-lab's network-none cluster.
// Time the whole local psql round trip, including docker exec overhead.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import process from "node:process";

export const migration = () =>
  readFileSync("supabase/migrations/202612240024_oracle_lifecycle.sql", "utf8");
export function measureLifecycle(db, id, t) {
  assert.match(id, /^[a-f0-9-]{36}$/);
  const metrics = {};
  const timed = (key, fn) => {
    const start = performance.now();
    const result = fn();
    metrics[key] = Math.round(performance.now() - start);
    return result;
  };
  const before = db.sql(
    "select count(*),sum(processed),sum(executions),sum(retries) from vault_oracle.runs;select count(*) from vault_oracle.receipts;select count(*) from vault_oracle.events;",
  );
  timed("upgradeMs", () => db.sql(migration()));
  assert.equal(
    db.sql(
      "select count(*),sum(processed),sum(executions),sum(retries) from vault_oracle.runs;select count(*) from vault_oracle.receipts;select count(*) from vault_oracle.events;",
    ),
    before,
  );
  db.sql("create role curator login;grant vault_oracle_operator to curator;");
  const asOperator = "set session authorization curator; ";
  // Lab owner reads only this backend's Linux high-water mark AFTER
  // relinquishing the simulated reviewer identity. Never part of the API.
  function measuredQuery(sql, key, client = db.sql) {
    const value = client(
      asOperator +
        sql +
        `;reset session authorization;select substring(pg_read_file('/proc/'||pg_backend_pid()||'/status',0,8192) from 'VmHWM:[[:space:]]+([0-9]+)');`,
    );
    const [result, peak] = value.split("\n");
    metrics[key] = Number(peak);
    assert.ok(metrics[key] > 0);
    return result;
  }
  const inspect = () =>
    JSON.parse(
      db.sql(
        asOperator +
          "begin read only;select vault_oracle.storage_report();commit;",
      ),
    );
  const size = () =>
    Number(db.sql("select pg_database_size(current_database())"));
  metrics.before = size();
  const start = timed("storageMs", inspect);
  const plan = timed("planningMs", () =>
    JSON.parse(
      measuredQuery(
        `begin read only;select vault_oracle.retention_plan('${id}');commit;`,
        "planBackendKiB",
      ),
    ),
  );
  assert.equal(plan.eligible, true, plan.issue);
  assert.equal(plan.reclaimableBytes, 0);
  const root = plan.manifest.sha256;
  assert.match(root, /^[0-9a-f]{64}$/);
  metrics.archiveLogical = plan.archiveBytes;
  metrics.records = plan.archiveRecords;
  assert.equal(
    timed("archiveMs", () =>
      measuredQuery(
        `select vault_oracle.operate(gen_random_uuid(),'archive','${id}','${plan.fingerprint}','preserve-completed',gen_random_uuid())`,
        "archiveBackendKiB",
      ),
    ),
    "applied",
  );
  assert.equal(
    timed("verifyMs", () =>
      db.sql(
        asOperator + `select vault_oracle.verify_package('${id}','${root}')`,
      ),
    ),
    "t",
  );
  const end = inspect();
  metrics.after = size();
  metrics.archivePhysical =
    end.relations.archive_parts.bytes + end.relations.archive_catalog.bytes;
  metrics.auditGrowth =
    end.relations.operator_log.bytes - start.relations.operator_log.bytes;
  metrics.rows = end.rows;
  metrics.manifestBytes = end.manifestBytes;
  metrics.schemaBytes = end.physicalBytes;
  assert.equal(end.rows.audit, 1);
  assert.equal(end.rows.parts, plan.archiveRecords);
  // Import the two archive relations only. No live run or receipt is copied.
  const target = (sql) =>
    db.shell(
      "psql -XqAt -h /tmp -U postgres -d quarantine -v ON_ERROR_STOP=1",
      sql,
    );
  timed("transferMs", () =>
    db.shell(`createdb -h /tmp -U postgres quarantine
 pg_dump -h /tmp -U postgres -n vault_oracle --schema-only -f /tmp/schema.sql postgres
 pg_dump -h /tmp -U postgres -a -t vault_oracle.archive_catalog -t vault_oracle.archive_parts -f /tmp/package.sql postgres
 psql -Xq -1 -h /tmp -U postgres -v ON_ERROR_STOP=1 -d quarantine -f /tmp/schema.sql -f /tmp/package.sql`),
  );
  metrics.dumpBytes = Number(db.shell("wc -c </tmp/package.sql"));
  target(
    "insert into vault_oracle.capacity(manifest_bytes,manifest_limit,copy_bytes) select 0,67108864,sum(octet_length(body::text)) from vault_oracle.archive_parts;",
  );
  const restore = timed("restorePlanMs", () =>
    JSON.parse(
      target(
        asOperator + `select vault_oracle.restore_plan('${id}','${root}')`,
      ),
    ),
  );
  assert.equal(restore.verified, true);
  assert.equal(
    timed("restoreMs", () =>
      measuredQuery(
        `select vault_oracle.operate(gen_random_uuid(),'restore','${id}','${restore.fingerprint}','isolated-verification',gen_random_uuid(),'${root}')`,
        "restoreBackendKiB",
        target,
      ),
    ),
    "applied",
  );
  assert.equal(
    timed("restoreVerifyMs", () =>
      target(
        asOperator +
          `select vault_oracle.verify_package('${id}','${root}',true)`,
      ),
    ),
    "t",
  );
  assert.equal(
    target(
      "select count(*) from vault_oracle.runs;select count(*) from vault_oracle.receipts;select count(*) from vault_oracle.restored_parts;select count(*) from vault_oracle.operator_log;",
    ),
    "0\n0\n" + plan.archiveRecords + "\n1",
  );
  metrics.maxParentKiB = process.resourceUsage().maxRSS;
  t.diagnostic("Lifecycle " + JSON.stringify(metrics));
}
