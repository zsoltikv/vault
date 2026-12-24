import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import {
  registerBatch,
  inspectBatch,
  runBatch,
  confirmBatchRollback,
  type BatchItem,
} from "../../server/oracle/batch";
import type { Database } from "../../supabase/functions/_shared/release-store";

const pg = new PGlite();
const id = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const db: Database = {
  unverifiedPrimary: true,
  transaction: (work) =>
    pg.transaction(async (tx) => {
      await tx.exec("set local role vault_oracle_writer");
      return work(tx);
    }),
};
beforeAll(async () => {
  await pg.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;",
  );
  for (const name of [
    "0019_oracle_monitoring",
    "0020_oracle_writer",
    "0021_oracle_receipts",
    "0022_oracle_batches",
  ]) {
    await pg.exec(
      await readFile("supabase/migrations/20261223" + name + ".sql", "utf8"),
    );
  }
}, 30000);
beforeEach(async () => {
  await pg.exec(
    "truncate vault_oracle.batches,vault_oracle.receipts,vault_oracle.events,vault_oracle.baselines",
  );
});
afterAll(async () => pg.close());

function sample(t: number, y = 2027, gameId = 1): BatchItem {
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
const counts = async () =>
  (
    await pg.query(`select (select count(*)::int from vault_oracle.baselines) as heads,
  (select count(*)::int from vault_oracle.receipts) as receipts,
  (select count(*)::int from vault_oracle.events) as events`)
  ).rows[0];

// Throw *after* the real statements, inside the transaction. Neither the
// baseline nor the trigger receipt nor the cursor may survive the rollback.
function inject(code: string, failures: number, afterFailure?: () => void) {
  let attempted = 0;
  const fault: Database = {
    ...db,
    transaction: (work) =>
      db.transaction((tx) =>
        work({
          async query<T>(sql: string, args: unknown[]) {
            const value = await tx.query<T>(sql, args);
            if (
              sql.includes("processed=processed+1") &&
              ++attempted <= failures
            ) {
              afterFailure?.();
              throw Object.assign(new Error("sensitive driver detail"), {
                code,
              });
            }
            return value;
          },
        }),
      ),
  };
  return { fault, attempted: () => attempted };
}

it("registers an immutable manifest and atomically finishes an ordered batch", async () => {
  const items = [sample(1), sample(2, 2028), sample(3, 2027)];
  await registerBatch(db, id, items);
  expect(await inspectBatch(db, id)).toMatchObject({
    state: "pending",
    processed: 0,
    total: 3,
  });
  await registerBatch(db, id, items);
  items[0]!.rows[0]!.y = 2030;
  await expect(registerBatch(db, id, items)).rejects.toThrow(
    "manifest-conflict",
  );
  const completed = await runBatch(db, id);
  expect(completed).toMatchObject({
    state: "completed",
    processed: 3,
    attempts: 0,
  });
  expect(completed.history.map((row) => row.event)).toEqual([
    "started",
    "completed",
  ]);
  expect(await runBatch(db, id)).toEqual(completed);
  expect(await counts()).toEqual({ heads: 1, receipts: 3, events: 2 });
});

it.each([1, 50, 99])(
  "pauses after %i of 100 and resumes only the suffix",
  async (stop) => {
    const items = Array.from({ length: 100 }, (_, i) => sample(1, 2027, i + 1));
    await registerBatch(db, id, items);
    const controller = new AbortController();
    const first = await runBatch(db, id, {
      signal: controller.signal,
      onProgress: (n) => {
        if (n === stop) controller.abort();
      },
    });
    expect(first).toMatchObject({
      state: "interrupted",
      processed: stop,
      total: 100,
    });
    expect(await counts()).toEqual({ heads: stop, receipts: stop, events: 0 });
    const resumed: number[] = [];
    const last = await runBatch(db, id, { onProgress: (n) => resumed.push(n) });
    expect(resumed).toEqual(
      Array.from({ length: 100 - stop }, (_, i) => stop + i + 1),
    );
    expect(last.history.map((row) => row.event)).toEqual([
      "started",
      "interrupted",
      "resumed",
      "completed",
    ]);
    await registerBatch(db, other, items);
    expect((await runBatch(db, other)).processed).toBe(100);
    expect(await counts()).toEqual({ heads: 100, receipts: 100, events: 0 });
  },
  60000,
);

it.each(["40001", "08006", "57014", "55P03"])(
  "retries %s once after real rollback",
  async (code) => {
    await registerBatch(db, id, [sample(1)]);
    const { fault, attempted } = inject(code, 1);
    const result = await runBatch(fault, id);
    expect(result.state).toBe("completed");
    expect(result.history.map((row) => row.event)).toEqual([
      "started",
      "retryable",
      "retry",
      "completed",
    ]);
    expect(attempted()).toBe(2);
    expect(await counts()).toEqual({ heads: 1, receipts: 1, events: 0 });
    expect(JSON.stringify(result)).not.toContain("sensitive");
  },
);

it("persists the retry budget across pause and never retries exhausted work", async () => {
  await registerBatch(db, id, [sample(1)]);
  const controller = new AbortController();
  const { fault, attempted } = inject("08006", 9, () => controller.abort());
  expect(
    await runBatch(fault, id, { signal: controller.signal }),
  ).toMatchObject({
    state: "interrupted",
    attempts: 1,
    reason: "disconnected",
  });
  const result = await runBatch(fault, id);
  expect(result).toMatchObject({
    state: "failed",
    processed: 0,
    attempts: 2,
    reason: "disconnected",
  });
  expect(await runBatch(fault, id)).toEqual(result);
  expect(attempted()).toBe(2);
  expect(await counts()).toEqual({ heads: 0, receipts: 0, events: 0 });
});

it("preserves the prefix and prevents overtaking a permanent time conflict", async () => {
  await registerBatch(db, id, [sample(1), sample(1, 2029), sample(2, 2030)]);
  const result = await runBatch(db, id);
  expect(result).toMatchObject({
    state: "failed",
    processed: 1,
    total: 3,
    attempts: 1,
    reason: "time-conflict",
  });
  expect(await runBatch(db, id)).toEqual(result);
  expect(await counts()).toEqual({ heads: 1, receipts: 1, events: 0 });
});

it("rejects concurrent ownership for both same and different ids", async () => {
  await registerBatch(db, id, [sample(1), sample(2)]);
  await registerBatch(db, other, [sample(3)]);
  await expect(
    runBatch(db, id, {
      onProgress: () => {
        throw new Error("interrupted");
      },
    }),
  ).rejects.toThrow("interrupted");
  for (const key of [id, other])
    await expect(runBatch(db, key)).rejects.toThrow("batch-busy");
  await pg.exec(
    "update vault_oracle.batches set lease_until=clock_timestamp() where state='running'",
  );
  expect((await inspectBatch(db, id)).state).toBe("interrupted");
  expect((await runBatch(db, id)).state).toBe("completed");
  expect((await runBatch(db, other)).state).toBe("completed");
});

it("does not grant access outside the current batch or persist untrusted fields", async () => {
  const input = sample(1);
  input.rows[0]!.token = "sensitive";
  await registerBatch(db, id, [input]);
  expect(
    (await pg.query("select items::text from vault_oracle.batches")).rows,
  ).not.toEqual([]);
  expect(
    JSON.stringify(
      (await pg.query("select items from vault_oracle.batches")).rows,
    ),
  ).not.toContain("sensitive");
  await db.transaction(async (tx) => {
    expect(
      (await tx.query("select id from vault_oracle.batches", [])).rows,
    ).toEqual([]);
    await tx.query("select set_config('vault_oracle.batch_id',$1,true)", [
      other,
    ]);
    expect(
      (await tx.query("select id from vault_oracle.batches", [])).rows,
    ).toEqual([]);
  });
  for (const sql of [
    "delete from vault_oracle.batches",
    "update vault_oracle.batches set items='[]'",
  ]) {
    await expect(
      db.transaction((tx) => tx.query(sql, [])),
    ).rejects.toMatchObject({ code: "42501" });
  }
});

it("rejects empty, oversized and invalid frozen input before creating a run", async () => {
  for (const invalid of [
    [],
    Array(101).fill(sample(1)),
    [sample(1, 0)],
    [{ ...sample(1), references: [] }],
  ]) {
    await expect(registerBatch(db, id, invalid)).rejects.toThrow(
      "invalid-manifest",
    );
  }
  await expect(inspectBatch(db, id)).rejects.toThrow("unknown-batch");
});

it("reconciles an acknowledged-by-server checkpoint with a lost reply only once", async () => {
  const items = [sample(1), sample(2, 2028), sample(3, 2029)];
  await registerBatch(db, id, items);
  let commits = 0;
  const lost: Database = {
    ...db,
    async transaction(work) {
      let advanced = false;
      const value = await db.transaction((tx) =>
        work({
          async query<T>(sql: string, args: unknown[]) {
            const result = await tx.query<T>(sql, args);
            if (sql.includes("processed=processed+1")) advanced = true;
            return result;
          },
        }),
      );
      if (advanced && ++commits === 2)
        throw Object.assign(new Error("lost"), { code: "08006" });
      return value;
    },
  };
  const result = await runBatch(lost, id);
  expect(result).toMatchObject({ state: "completed", processed: 3 });
  expect(commits).toBe(3);
  expect(await counts()).toEqual({ heads: 1, receipts: 3, events: 2 });
});

it("never clears review when another observation already advanced the same stream", async () => {
  await registerBatch(db, id, [sample(1)]);
  await pg.exec(
    "update vault_oracle.batches set state='review',attempts=1,reason='commit-unknown'",
  );
  await registerBatch(db, other, [sample(2)]);
  await runBatch(db, other);
  await expect(confirmBatchRollback(db, id, 0)).rejects.toThrow(
    "review-mismatch",
  );
  expect((await inspectBatch(db, id)).state).toBe("review");
});

it("refuses even a schema owner outside the restricted writer role", async () => {
  await expect(registerBatch(pg, id, [sample(1)])).rejects.toThrow("forbidden");
  expect((await pg.query("select id from vault_oracle.batches")).rows).toEqual(
    [],
  );
});

it("resolves an abandoned attempt from a silent receipt without rewriting a later head", async () => {
  await registerBatch(db, id, [sample(1), sample(2), sample(3, 2029)]);
  await runBatch(db, id);
  await registerBatch(db, other, [sample(2)]);
  await pg.exec(`update vault_oracle.batches set state='running',holder=gen_random_uuid(),
    lease_until=clock_timestamp()-interval '1 second',attempts=1 where state='pending'`);
  const result = await runBatch(db, other);
  expect(result).toMatchObject({ state: "completed", processed: 1 });
  expect(result.history.map((row) => row.event)).toEqual([
    "interrupted",
    "resumed",
    "completed",
  ]);
  expect(await counts()).toEqual({ heads: 1, receipts: 3, events: 1 });
});

it("replays an entire multi-revision history under a new id only with matching receipts", async () => {
  const items = [sample(1), sample(2), sample(3, 2029), sample(4, 2028)];
  for (const key of [id, other]) {
    await registerBatch(db, key, items);
    expect(await runBatch(db, key)).toMatchObject({
      state: "completed",
      processed: 4,
    });
    expect(await counts()).toEqual({ heads: 1, receipts: 4, events: 2 });
  }
  const different = "00000000-0000-4000-8000-000000000003";
  await registerBatch(db, different, [sample(2, 2030)]);
  expect(await runBatch(db, different)).toMatchObject({
    state: "failed",
    reason: "stale",
    processed: 0,
  });
  expect(await counts()).toEqual({ heads: 1, receipts: 4, events: 2 });
});
