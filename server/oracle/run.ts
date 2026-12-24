import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { control, freeze, runBatch, type BatchItem } from "./batch.ts";
import type {
  Database,
  Transaction,
} from "../../supabase/functions/_shared/release-store.ts";

type Run = {
  id: string;
  fingerprint: string;
  total: number;
  batch_count: number;
  processed: number;
  remaining: number;
  review_count: number;
  executions: number;
  retries: number;
  execution_limit: number;
  retry_limit: number;
  created_at: string;
  updated_at: string;
  state:
    | "planning"
    | "ready"
    | "running"
    | "interrupted"
    | "review"
    | "failed"
    | "finalizing"
    | "completed";
  reason: string | null;
};
type Slot = {
  position: number;
  expected_id: string;
  digest: string;
  linked_id: string | null;
  state: string | null;
  processed: number | null;
  size: number | null;
  attempts: number | null;
  reason: string | null;
  expired: boolean | null;
};
const hash = (data: string) => createHash("sha256").update(data).digest("hex");
const batchId = (id: string, position: number, digest: string) =>
  hash(id + ":" + position + ":" + digest)
    .slice(0, 32)
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.*)$/, "$1-$2-$3-$4-$5");
const fingerprint = (slots: { digest: string }[]) =>
  hash("oracle:v1:" + slots.map((s) => s.digest).join(""));
const payload = (items: readonly BatchItem[], n: number) =>
  JSON.stringify(Array.from(items.slice(n * 100, n * 100 + 100), freeze));

async function lock(tx: Transaction, id: string) {
  const row = (
    await tx.query<{ head: Run }>(
      "select to_jsonb(r) as head from vault_oracle.runs r where id=$1 for update",
      [id],
    )
  ).rows[0];
  if (!row) throw new Error("unknown-run");
  return row.head;
}
async function quarantine(tx: Transaction, id: string) {
  await tx.query(
    "update vault_oracle.runs set state='review',reason='plan-inconsistent',review_count=remaining,updated_at=clock_timestamp() where id=$1",
    [id],
  );
}
export async function registerRun(
  db: Database,
  id: string,
  items: readonly BatchItem[],
  limits: { executions?: number; retries?: number } = {},
) {
  if (
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) ||
    items.length < 1 ||
    items.length > 50000
  )
    throw new Error("invalid-run");
  const total = items.length;
  const retries = limits.retries ?? 10,
    executions = limits.executions ?? total + 10;
  const plan = Array.from({ length: Math.ceil(total / 100) }, (_, position) => {
    const body = payload(items, position);
    // Frozen evidence has integer values and fixed field names. JSONB text
    // adds a space after each structural separator. PostgreSQL remains the
    // final authority; check large payloads before creating any catalog rows.
    if (Buffer.byteLength(body) > 4194304)
      throw new Error("manifest-too-large");
    const digest = hash(body);
    return {
      large: Buffer.byteLength(body) > 2097152,
      position,
      digest,
      expected_id: batchId(id, position, digest),
    };
  });
  for (const slot of plan) {
    if (!slot.large) continue;
    const body = payload(items, slot.position);
    if (hash(body) !== slot.digest) throw new Error("run-conflict");
    const fits = await control(db, id, (tx) =>
      tx.query("select 1 where octet_length($1::jsonb::text)<=4194304", [body]),
    );
    if (!fits.rows.length) throw new Error("manifest-too-large");
  }
  const key = fingerprint(plan);
  const missing = await control(db, id, async (tx) => {
    const result = await tx.query(
      "insert into vault_oracle.runs(id,fingerprint,total,execution_limit,retry_limit) values($1,$2,$3,$4,$5) on conflict(id) do nothing returning 1",
      [id, key, total, executions, retries],
    );
    const r = await lock(tx, id);
    if (
      r.fingerprint !== key ||
      r.execution_limit !== executions ||
      r.retry_limit !== retries
    )
      throw new Error("run-conflict");
    if (result.rows.length)
      await tx.query(
        `insert into vault_oracle.run_slots(run_id,position,expected_id,digest)
 select $1,position,expected_id,digest from jsonb_to_recordset($2::jsonb) as p(position int,expected_id uuid,digest text)`,
        [id, JSON.stringify(plan)],
      );
    if (r.state !== "planning") return [];
    return (
      await tx.query<{ head: number }>(
        "select to_jsonb(position) as head from vault_oracle.run_slots where run_id=$1 and linked_id is null order by position",
        [id],
      )
    ).rows;
  });
  for (const { head: n } of missing) {
    const slot = plan[n]!;
    const body = payload(items, n);
    if (hash(body) !== slot.digest) throw new Error("run-conflict");
    const ok = await control(db, slot.expected_id, async (tx) => {
      if ((await lock(tx, id)).state !== "planning") return false;
      const pending = await tx.query(
        "select 1 from vault_oracle.run_slots where run_id=$1 and expected_id=$2 and linked_id is null",
        [id, slot.expected_id],
      );
      if (!pending.rows.length) return true;
      const inserted = await tx.query(
        "insert into vault_oracle.batches(id,items) values($1,$2::jsonb) on conflict(id) do nothing returning 1",
        [slot.expected_id, body],
      );
      if (!inserted.rows.length) {
        await quarantine(tx, id);
        return false;
      }
      await tx.query(
        "update vault_oracle.run_slots set linked_id=expected_id where run_id=$1 and expected_id=$2",
        [id, slot.expected_id],
      );
      return true;
    });
    if (!ok) break;
  }
  return inspectRun(db, id);
}

// Read the complete bounded plan under the same row lock as the checkpoint
// trigger. Never infer completion from a maximum ordinal or cached count.
export function inspectRun(db: Database, id: string) {
  return control(db, id, async (tx) => {
    let run = await lock(tx, id);
    const slots = (
      await tx.query<{ head: Slot }>(
        `select to_jsonb(p) as head from (
 select s.*,b.state,b.processed,b.size,b.attempts,b.reason,b.lease_until<=clock_timestamp() as expired
 from vault_oracle.run_slots s left join vault_oracle.batch_catalog b on b.id=s.expected_id
 where run_id=$1 order by position) p`,
        [id],
      )
    ).rows.map((r) => r.head);
    const active = slots.find((s) => s.state !== "completed");
    const bad =
      slots.length !== run.batch_count ||
      (run.state === "running" && active?.state !== "running") ||
      (run.state === "ready" &&
        (run.processed !== 0 || active?.state !== "pending")) ||
      (run.state === "interrupted" &&
        active?.state !== "pending" &&
        active?.state !== "interrupted") ||
      (run.state === "planning" &&
        (run.processed !== 0 ||
          slots.some((s) => s.state !== null && s.state !== "pending"))) ||
      fingerprint(slots) !== run.fingerprint ||
      slots.some((s, n) => {
        if (s.position !== n || s.expected_id !== batchId(run.id, n, s.digest))
          return true;
        if (!s.linked_id) return s.state !== null || run.state !== "planning";
        const size = Math.min(100, run.total - 100 * n);
        return (
          s.size !== size ||
          s.processed !==
            Math.max(0, Math.min(size, run.processed - 100 * n)) ||
          (100 * n > run.processed && s.state !== "pending")
        );
      });
    if (bad && run.reason !== "plan-inconsistent") {
      await quarantine(tx, id);
      run = await lock(tx, id);
    } else if (
      !bad &&
      run.state === "planning" &&
      slots.every((s) => s.linked_id)
    ) {
      await tx.query(
        "update vault_oracle.runs set state='ready',updated_at=clock_timestamp() where id=$1",
        [id],
      );
      run = await lock(tx, id);
    } else if (!bad && run.state === "finalizing" && !active) {
      await tx.query(
        "update vault_oracle.runs set state='completed',reason=null,updated_at=clock_timestamp() where id=$1",
        [id],
      );
      run = await lock(tx, id);
    } else if (run.state === "running" && active?.expired) {
      run.state = "interrupted";
      run.reason = "lease-expired";
    }
    return { ...run, slots };
  });
}

export async function runSeries(
  db: Database,
  id: string,
  options: {
    signal?: AbortSignal;
    onProgress?: (processed: number) => void;
    onBatch?: (position: number, ms: number) => void;
  } = {},
) {
  const run = await inspectRun(db, id);
  if (run.state === "running") throw new Error("batch-busy");
  if (run.state !== "ready" && run.state !== "interrupted") return run;
  for (const slot of run.slots) {
    if (slot.state === "completed") continue;
    if (options.signal?.aborted) break;
    const start = performance.now();
    const result = await runBatch(db, slot.expected_id, {
      ...options,
      onProgress: (n) => options.onProgress?.(100 * slot.position + n),
      matchesPlan(items) {
        try {
          return hash(payload(items, 0)) === slot.digest;
        } catch {
          return false;
        }
      },
    });
    options.onBatch?.(slot.position, performance.now() - start);
    if (result.state !== "completed") break;
    if (result.processed + slot.position * 100 < run.total) {
      const state = await control(db, id, (tx) => lock(tx, id));
      if (state.state !== "interrupted") break;
    }
  }
  return inspectRun(db, id);
}

export function discoverRuns(db: Database) {
  return control(db, "00000000-0000-0000-0000-000000000000", async (tx) =>
    (
      await tx.query<{
        head: { run: string | null; batch: string | null; issue: string };
      }>(
        `
 select jsonb_build_object('run',r.id,'batch',s.expected_id,'issue',
 case when s.expected_id is null then 'missing-slot'
 when s.linked_id is null and b.id is not null then 'unproven-link'
 when s.linked_id is null then 'partial-plan'
 when b.state='running' and b.lease_until<=clock_timestamp() then 'lease-expired'
 else r.state end) as head
 from vault_oracle.runs r cross join lateral generate_series(0,r.batch_count-1) n
 left join vault_oracle.run_slots s on s.run_id=r.id and s.position=n
 left join vault_oracle.batch_catalog b on b.id=s.expected_id
 where s.linked_id is null or (r.state<>'completed' and n=least(r.processed/100,r.batch_count-1))
 union all select jsonb_build_object('run',null,'batch',id,'issue','unassigned')
 from vault_oracle.batch_catalog b where b.state<>'completed' and not exists
 (select from vault_oracle.run_slots where expected_id=b.id)`,
        [],
      )
    ).rows.map((r) => r.head),
  );
}
