import { expect, it, vi } from "vitest";
import {
  releaseDatabase,
  type ReleaseLease,
} from "../../supabase/functions/_shared/release-connection";

function fixture() {
  const calls: string[] = [];
  const release = vi.fn(async () => undefined);
  const lease: ReleaseLease = {
    async query(sql) {
      calls.push(sql);
      if (sql === "broken") throw new Error("private driver detail");
      return { rows: [] };
    },
    abort: vi.fn(),
    release,
  };
  const report = vi.fn();
  const db = releaseDatabase(async () => lease, report);
  return { db, lease, report, calls, release };
}

it("does not commit an aborted transaction even when the callback catches the error", async () => {
  const { db, calls, release, report } = fixture();
  await expect(
    db.transaction(async (tx) => {
      await tx.query("broken", []).catch(() => undefined);
    }),
  ).rejects.toThrow("failed transaction");
  expect(calls).toEqual([
    "begin",
    "set local role vault_oracle_writer",
    "broken",
    "rollback",
  ]);
  expect(release).toHaveBeenCalledExactlyOnceWith(true);
  expect(report).toHaveBeenCalledExactlyOnceWith({
    stage: "work",
    state: "discarded",
    expired: false,
    durationMs: expect.any(Number),
  });
});

it("does not allow a leaked callback handle to use a returned session", async () => {
  const { db, report, release } = fixture();
  report.mockImplementation(() => {
    throw new Error("diagnostics offline");
  });
  const tx = await db.transaction(async (tx) => tx);
  await expect(tx.query("select 1", [])).rejects.toThrow(
    "inactive transaction",
  );
  expect(release).toHaveBeenCalledExactlyOnceWith(false);
});

it("reports acquisition failure without leaking connection details", async () => {
  const report = vi.fn();
  const work = vi.fn();
  const db = releaseDatabase(async () => {
    throw new Error("private driver detail");
  }, report);
  await expect(db.transaction(work)).rejects.toThrow();
  expect(work).not.toHaveBeenCalled();
  expect(report).toHaveBeenCalledExactlyOnceWith({
    stage: "acquire",
    state: "unavailable",
    expired: false,
    durationMs: expect.any(Number),
  });
});
