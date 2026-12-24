import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import {
  registerBatch,
  inspectBatch,
  runBatch,
  type BatchItem,
} from "../../server/oracle/batch";
import {
  registerRun,
  inspectRun,
  runSeries,
  discoverRuns,
} from "../../server/oracle/run";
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
function samples(count: number): BatchItem[] {
  return Array.from({ length: count }, (_, i) => ({
    source: "igdb",
    gameId: i + 1,
    observedAt: 1700000000000,
    status: "complete",
    references: [],
    rows: [],
  }));
}
beforeAll(async () => {
  await pg.exec(
    "create role anon;create role authenticated;create role service_role bypassrls",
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
  await registerBatch(db, id, samples(2));
  const controller = new AbortController();
  const prior = await runBatch(db, id, {
    signal: controller.signal,
    onProgress: () => controller.abort(),
  });
  await pg.exec(
    await readFile("supabase/migrations/202612240023_oracle_runs.sql", "utf8"),
  );
  expect(await inspectBatch(db, id)).toEqual(prior);
  expect((await runBatch(db, id)).processed).toBe(2);
}, 60000);
beforeEach(async () => {
  await pg.exec(
    "truncate vault_oracle.run_history,vault_oracle.run_slots,vault_oracle.runs,vault_oracle.batches,vault_oracle.events,vault_oracle.receipts,vault_oracle.baselines",
  );
});
afterAll(() => pg.close());

it("binds the ordered frozen input once, not its envelope or a second id", async () => {
  const items = samples(101);
  const first = await registerRun(db, id, items);
  expect(first.slots.map((s) => s.size)).toEqual([100, 1]);
  expect(
    await registerRun(
      db,
      id,
      items.map((x) => ({ ...x, extra: "discard" })),
    ),
  ).toEqual(first);
  await expect(registerRun(db, other, items)).rejects.toMatchObject({
    code: "23505",
  });
  await expect(registerRun(db, id, items, { retries: 1 })).rejects.toThrow(
    "run-conflict",
  );
  await expect(registerRun(db, id, items.reverse())).rejects.toThrow(
    "run-conflict",
  );
  await expect(runBatch(db, first.slots[1]!.expected_id)).rejects.toThrow(
    "run-fenced",
  );
  expect(await inspectRun(db, id)).toEqual(first);
});
it("denies invalid sizes, inputs and budgets", async () => {
  for (const bad of [[], Array(50001).fill(null)])
    await expect(registerRun(db, id, bad)).rejects.toThrow("invalid-run");
  await expect(
    registerRun(db, id, [{ ...samples(1)[0]!, gameId: 0 }]),
  ).rejects.toThrow("invalid-manifest");
  for (const limits of [
    { executions: 0 },
    { executions: 12 },
    { retries: 11 },
    { retries: 0 },
  ]) {
    await expect(registerRun(db, id, samples(1), limits)).rejects.toMatchObject(
      { code: "23514" },
    );
  }
  expect(await discoverRuns(db)).toEqual([]);
});
it("cannot reset budgets, rewrite plan identity or edit history as writer", async () => {
  await registerRun(db, id, samples(1));
  for (const sql of [
    "update vault_oracle.runs set retries=0",
    "update vault_oracle.runs set execution_limit=10",
    "update vault_oracle.run_slots set expected_id=gen_random_uuid()",
    "delete from vault_oracle.run_history",
    "delete from vault_oracle.runs",
    "select items from vault_oracle.batch_catalog",
  ]) {
    await expect(db.transaction((tx) => tx.query(sql, []))).rejects.toThrow();
  }
});
it("stops exactly at a durable execution cap even inside a batch", async () => {
  const items = samples(3);
  await registerRun(db, id, items, { executions: 2 });
  const done = await runSeries(db, id);
  expect(done).toMatchObject({
    state: "failed",
    reason: "execution-limit",
    processed: 2,
    remaining: 1,
    executions: 2,
    retries: 0,
  });
  expect(await registerRun(db, id, items, { executions: 2 })).toEqual(done);
  expect(await runSeries(db, id)).toEqual(done);
  expect(
    (await pg.query("select * from vault_oracle.receipts")).rows,
  ).toHaveLength(2);
});
function failOnce(): Database {
  let fired = false;
  return {
    ...db,
    transaction: (work) =>
      db.transaction((tx) =>
        work({
          async query<T>(sql: string, args: unknown[]) {
            const result = await tx.query<T>(sql, args);
            if (!fired && sql.includes("processed=processed+1")) {
              fired = true;
              throw Object.assign(
                new Error("conflict injected before commit"),
                { code: "40001" },
              );
            }
            return result;
          },
        }),
      ),
  };
}
it("charges retries across a batch boundary and restart; a fresh ID cannot reset them", async () => {
  const items = samples(102);
  const plan = await registerRun(db, id, items, { retries: 2 });
  const controller = new AbortController();
  const paused = await runSeries(failOnce(), id, {
    signal: controller.signal,
    onBatch: () => controller.abort(),
  });
  expect(paused).toMatchObject({
    state: "interrupted",
    processed: 100,
    retries: 1,
    executions: 101,
  });
  await expect(registerRun(db, other, items)).rejects.toMatchObject({
    code: "23505",
  });
  const done = await runSeries(failOnce(), id);
  expect(done).toMatchObject({
    state: "failed",
    reason: "retry-limit",
    processed: 101,
    retries: 2,
    executions: 103,
  });
  expect((await runBatch(db, plan.slots[1]!.expected_id)).state).toBe("failed");
  expect(await runSeries(db, id)).toEqual(done);
  expect(
    (await pg.query("select * from vault_oracle.receipts")).rows,
  ).toHaveLength(101);
  expect(
    (
      await pg.query(
        "select reason from vault_oracle.run_history order by seq desc limit 1",
      )
    ).rows,
  ).toEqual([{ reason: "retry-limit" }]);
}, 30000);
it("blocks the next batch when the last paid item closes its predecessor", async () => {
  const run = await registerRun(db, id, samples(101), { executions: 100 });
  expect(await runSeries(db, id)).toMatchObject({
    state: "failed",
    processed: 100,
    executions: 100,
    reason: "execution-limit",
  });
  await expect(runBatch(db, run.slots[1]!.expected_id)).rejects.toThrow(
    "run-fenced",
  );
}, 30000);
it("does not reserve a retry when the first failed attempt spent the execution cap", async () => {
  await registerRun(db, id, samples(1), { executions: 1 });
  expect(await runSeries(failOnce(), id)).toMatchObject({
    state: "failed",
    processed: 0,
    executions: 1,
    retries: 0,
    reason: "execution-limit",
  });
});
it("discovers a detached batch, never adopts it, and quarantines the run", async () => {
  await registerRun(db, id, samples(2));
  await pg.exec("update vault_oracle.run_slots set linked_id=null");
  const found = await discoverRuns(db);
  expect(found[0]).toMatchObject({ run: id, issue: "unproven-link" });
  const review = await runSeries(db, id);
  expect(review).toMatchObject({
    state: "review",
    review_count: 2,
    reason: "plan-inconsistent",
    executions: 0,
  });
  expect(await registerRun(db, id, samples(2))).toEqual(review);
  expect(review.slots[0]!.linked_id).toBeNull();
});
it("does not skip a missing slot or guess ownership of a legacy batch", async () => {
  await registerRun(db, id, samples(101));
  await registerBatch(db, other, samples(1));
  await pg.exec("delete from vault_oracle.run_slots where position=1");
  expect(await discoverRuns(db)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ run: id, issue: "missing-slot" }),
      { run: null, batch: other, issue: "unassigned" },
    ]),
  );
  expect(await runSeries(db, id)).toMatchObject({
    state: "review",
    processed: 0,
    executions: 0,
  });
});
it("reconciles an inconsistent cursor as review instead of finalizing", async () => {
  await registerRun(db, id, samples(2));
  await pg.exec(
    "update vault_oracle.runs set processed=2,executions=2,state='finalizing'",
  );
  expect(await runSeries(db, id)).toMatchObject({
    state: "review",
    reason: "plan-inconsistent",
  });
});

it("blocks a standalone UUID replay of the failed run frontier", async () => {
  const items = samples(3);
  await registerRun(db, id, items, { executions: 1 });
  const failed = await runSeries(db, id);
  await registerBatch(db, other, items);
  await expect(runBatch(db, other)).rejects.toThrow("run-owned-manifest");
  expect(await inspectRun(db, id)).toEqual(failed);
});
it("checks actual frozen evidence after claim, even with unchanged length", async () => {
  await registerRun(db, id, samples(1));
  const controller = new AbortController();
  controller.abort();
  const slot = (await inspectRun(db, id)).slots[0]!;
  await runBatch(db, slot.expected_id, { signal: controller.signal });
  await pg.exec(
    "update vault_oracle.batches set items=jsonb_set(items,'{0,gameId}','2')",
  );
  expect(await runSeries(db, id)).toMatchObject({
    state: "review",
    reason: "manifest-conflict",
    processed: 0,
    executions: 0,
  });
});
it("does not bypass the 4 MiB database cap with compact transport JSON", async () => {
  const items = samples(100);
  for (const item of items) {
    item.references = Array.from({ length: 405 }, (_, i) => i + 1);
    item.rows = item.references.map((n) => ({
      game: item.gameId,
      id: n,
      platform: 6,
      release_region: 8,
      y: 2027,
      date_format: { format: "YYYY" },
    }));
  }
  expect(JSON.stringify(items).length).toBeLessThan(4194304);
  await expect(registerRun(db, id, items)).rejects.toThrow(
    "manifest-too-large",
  );
  await expect(inspectRun(db, id)).rejects.toThrow("unknown-run");
}, 30000);
