import { randomUUID } from "node:crypto";
import {
  executeRelease,
  verifyReleaseCommit,
} from "../../supabase/functions/_shared/release-execution.ts";
import { observeReleases } from "../../supabase/functions/_shared/release-monitor.ts";
import {
  syntheticProvider,
  validRequest,
  type ReleaseRequest,
} from "../../supabase/functions/_shared/release-provider.ts";
import {
  withReleaseHead,
  type Database,
  type Transaction,
} from "../../supabase/functions/_shared/release-store.ts";

export type BatchItem = ReleaseRequest & {
  status: "complete";
  references: number[];
  rows: Record<string, unknown>[];
};
type State =
  "pending" | "running" | "completed" | "interrupted" | "failed" | "review";
type Entry = {
  event: string;
  at: string;
  processed: number;
  reason: string | null;
};
export type BatchReport = {
  state: State;
  processed: number;
  total: number;
  attempts: number;
  reason: string | null;
  createdAt: string;
  history: Entry[];
};
type Claim = {
  items: BatchItem[];
  processed: number;
  attempts: number;
  reason: string | null;
};
type Options = {
  signal?: AbortSignal;
  matchesPlan?: (items: readonly BatchItem[]) => boolean;
  onProgress?: (processed: number) => void;
};

// Keep only the frozen release evidence. No request headers, provider
// envelope, title, external credentials or arbitrary metadata in the manifest.
export function freeze(item: BatchItem): BatchItem {
  if (
    !validRequest(item) ||
    item.status !== "complete" ||
    !Array.isArray(item.references) ||
    !Array.isArray(item.rows) ||
    item.references.length > 1500 ||
    item.rows.length >= 1500
  )
    throw new Error("invalid-manifest");
  const rows = item.rows.map((row) => {
    const format = (row?.date_format as { format?: unknown })?.format;
    if (typeof format !== "string" || format.length > 32)
      throw new Error("invalid-manifest");
    const saved: Record<string, unknown> = { date_format: { format } };
    for (const key of [
      "game",
      "id",
      "platform",
      "release_region",
      "y",
      "m",
      "d",
      "date",
    ]) {
      if (row[key] === undefined) continue;
      if (!Number.isSafeInteger(row[key])) throw new Error("invalid-manifest");
      saved[key] = row[key];
    }
    return saved;
  });
  const clean = {
    source: item.source,
    gameId: item.gameId,
    observedAt: item.observedAt,
    status: item.status,
    references: [...item.references],
    rows,
  };
  if (!observeReleases(null, clean).ok) throw new Error("invalid-manifest");
  return clean;
}

async function scope(tx: Transaction, id: string) {
  const scoped = await tx.query(
    "select 1 where current_user='vault_oracle_writer' and set_config('vault_oracle.batch_id',$1::uuid::text,true) is not null",
    [id],
  );
  if (scoped.rows.length !== 1) throw new Error("forbidden");
}

export function control<T>(
  db: Database,
  id: string,
  work: (tx: Transaction) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    await tx.query("set local transaction_timeout='8s'", []);
    await tx.query("set local statement_timeout='3s'", []);
    await tx.query("set local lock_timeout='750ms'", []);
    await scope(tx, id);
    return work(tx);
  });
}

export async function registerBatch(
  db: Database,
  id: string,
  items: readonly BatchItem[],
) {
  if (!items.length || items.length > 100) throw new Error("invalid-manifest");
  const payload = JSON.stringify(Array.from(items, freeze));
  await control(db, id, async (tx) => {
    await tx.query(
      "insert into vault_oracle.batches(id,items) values ($1,$2::jsonb) on conflict (id) do nothing",
      [id, payload],
    );
    const match = await tx.query(
      "select 1 from vault_oracle.batches where id=$1 and items=$2::jsonb",
      [id, payload],
    );
    if (!match.rows.length) throw new Error("manifest-conflict");
  });
}

export function inspectBatch(db: Database, id: string): Promise<BatchReport> {
  return control(db, id, async (tx) => {
    const result = await tx.query<{ head: BatchReport }>(
      `select jsonb_build_object(
      'state',case when state='running' and lease_until<=clock_timestamp() then 'interrupted' else state end,
      'processed',processed,'total',jsonb_array_length(items),'attempts',attempts,'reason',reason,
      'createdAt',created_at,'history',history) as head from vault_oracle.batches where id=$1`,
      [id],
    );
    const report = result.rows[0]?.head;
    if (!report) throw new Error("unknown-batch");
    return report;
  });
}

// SQL fragments below are constants; all data is bound. The database clock,
// single-running index and per-claim token fence stale or competing workers.
const renew = "clock_timestamp()+interval '30 seconds'";
const guard =
  "id=$1 and holder=$2 and processed=$3 and state='running' and lease_until>clock_timestamp()";
const event = (name: string, reason = "null", count = "processed") =>
  `jsonb_build_array(jsonb_build_object('event',${name},'at',clock_timestamp(),'processed',${count},'reason',${reason}))`;

async function claim(db: Database, id: string, holder: string) {
  try {
    return await control(db, id, async (tx) => {
      const result = await tx.query<{ head: Claim }>(
        `update vault_oracle.batches set
        history=history || case when state='running' then ${event("'interrupted'", "'lease-expired'")} else '[]'::jsonb end
          || ${event("case when state='pending' then 'started' else 'resumed' end")},
        state='running',holder=$2,lease_until=${renew}
        where id=$1 and (state in ('pending','interrupted') or (state='running' and lease_until<=clock_timestamp()))
        returning jsonb_build_object('items',items,'processed',processed,'attempts',attempts,'reason',reason) as head`,
        [id, holder],
      );
      return result.rows[0]?.head;
    });
  } catch (error) {
    if (["23505", "55P03"].includes((error as { code?: string })?.code ?? ""))
      return null; // No raw SQL error or parameters in the busy response.
    throw error;
  }
}

async function update(tx: Transaction, sql: string, params: unknown[]) {
  const result = await tx.query<{ head: { state: State } }>(
    `update vault_oracle.batches set ${sql} where ${guard} returning jsonb_build_object('state',state) as head`,
    params,
  );
  if (result.rows.length !== 1) throw new Error("batch-fenced");
  return result.rows[0]!.head.state;
}

export async function runBatch(
  db: Database,
  id: string,
  options: Options = {},
): Promise<BatchReport> {
  const holder = randomUUID();
  const current = await claim(db, id, holder);
  if (current === null) throw new Error("batch-busy");
  if (!current) {
    const report = await inspectBatch(db, id);
    if (report.state === "running" || report.state === "interrupted")
      throw new Error("batch-busy");
    return report;
  }
  const { items } = current;
  let { processed, attempts, reason } = current;
  const keys = () => [id, holder, processed];
  const finish = async (
    state: "interrupted" | "failed" | "review",
    failure: string | null,
  ) => {
    await control(db, id, (tx) =>
      update(
        tx,
        `state=$4,reason=$5,holder=null,lease_until=null,
      history=history || ${event("$4::text", "$5::text")}`,
        [...keys(), state, failure ?? "paused"],
      ),
    );
    return inspectBatch(db, id);
  };
  let stopped = false;
  async function advance(tx: Transaction) {
    await scope(tx, id);
    const last = "processed+1=jsonb_array_length(items)";
    const state = await update(
      tx,
      `processed=processed+1,attempts=0,reason=null,
      state=case when ${last} then 'completed' else 'running' end,
      holder=case when ${last} then null else holder end,
      lease_until=case when ${last} then null else ${renew} end,
      history=history || case when ${last} then ${event("'completed'", "null", "processed+1")} else '[]'::jsonb end`,
      keys(),
    );
    stopped = state === "failed";
  }
  if (options.matchesPlan && !options.matchesPlan(items))
    return finish("review", "manifest-conflict");
  while (processed < items.length) {
    const item = items[processed]!;
    if (attempts > 0 && !reason) {
      // A dead worker had reserved an attempt. Never infer absence from a
      // restored primary. Only positive evidence can bypass manual review.
      const prior = await verifyReleaseCommit(db, item);
      if (prior.status !== "committed")
        return finish("review", "commit-unknown");
      await control(db, id, advance);
    } else {
      if (options.signal?.aborted) return finish("interrupted", reason);
      if (attempts >= 2) return finish("failed", reason ?? "retry-limit");
      await control(db, id, (tx) =>
        update(
          tx,
          `attempts=attempts+1,lease_until=${renew},reason=null,
        history=history || case when attempts=1 then ${event("'retry'", "reason")} else '[]'::jsonb end`,
          keys(),
        ),
      );
      attempts++;
      const outcome = await executeRelease(
        db,
        syntheticProvider(item),
        item,
        advance,
      );
      if (outcome.status === "review") {
        // A lost acknowledgement may include the cursor itself.
        const report = await inspectBatch(db, id);
        if (report.processed === processed)
          return finish("review", outcome.reason);
        if (report.processed !== processed + 1) throw new Error("batch-fenced");
      } else if (
        outcome.status === "not-applied" &&
        outcome.reason === "stale"
      ) {
        // A different batch might replay a whole history, not just its head.
        // Never retry the stale write; require the original matching receipt.
        const prior = await verifyReleaseCommit(db, item);
        if (prior.status !== "committed") return finish("failed", "stale");
        await control(db, id, advance);
      } else if (outcome.status === "not-applied") {
        reason = outcome.reason;
        if (!outcome.retryable || attempts >= 2)
          return finish("failed", reason);
        const state = await control(db, id, (tx) =>
          update(
            tx,
            `reason=$4,history=history || ${event("'retryable'", "$4::text")}`,
            [...keys(), reason],
          ),
        );
        if (state === "failed") return inspectBatch(db, id);
        continue;
      } else if (outcome.reconciled) {
        const report = await inspectBatch(db, id);
        if (report.processed === processed) await control(db, id, advance);
        else if (report.processed !== processed + 1)
          throw new Error("batch-fenced");
      }
    }
    processed++;
    attempts = 0;
    reason = null;
    options.onProgress?.(processed);
    if (stopped) break;
  }
  return inspectBatch(db, id);
}

// Separate, trusted operator action only after independent proof of rollback
// and primary continuity. No scheduler, executor or automatic resume calls it.
// This does not submit work or reset the lifetime attempt budget.
export async function confirmBatchRollback(
  db: Database,
  id: string,
  processed: number,
) {
  const item = await control(db, id, async (tx) => {
    const row = await tx.query<{ head: BatchItem }>(
      `select items->processed as head from vault_oracle.batches
      where id=$1 and processed=$2 and state='review' and attempts=1 and reason='commit-unknown'`,
      [id, processed],
    );
    if (!row.rows[0]) throw new Error("review-mismatch");
    return row.rows[0].head;
  });
  await withReleaseHead(
    {
      transaction: (work) => db.transaction(work),
      async prepare(tx, gameId) {
        await tx.query("set local transaction_timeout='8s'", []);
        await tx.query("set local statement_timeout='3s'", []);
        await tx.query("set local lock_timeout='750ms'", []);
        await tx.query("select set_config('vault_oracle.game_id',$1,true)", [
          String(gameId),
        ]);
        await scope(tx, id);
      },
    },
    item,
    async (tx, head) => {
      if (head && head.observedAt >= item.observedAt)
        throw new Error("review-mismatch");
      const result = await tx.query(
        `update vault_oracle.batches set state='interrupted',reason='rollback-confirmed',
      history=history || ${event("'rollback-confirmed'")}
      where id=$1 and processed=$2 and state='review' and attempts=1 and reason='commit-unknown'
        and not exists(select from vault_oracle.receipts where source=$3 and game_id=$4 and observed_ms=$5)
      returning 1`,
        [id, processed, item.source, item.gameId, item.observedAt],
      );
      if (!result.rows.length) throw new Error("review-mismatch");
    },
  );
}
