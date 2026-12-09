import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import type { Database } from "../../src/services/database";
import {
  createSteamSyncRunner,
  requestSteamBatch,
  retryDeadline,
  SteamSyncError,
  type SteamBatch,
} from "../../src/services/steamSync";

const batch = (
  processed: number,
  state: SteamBatch["state"] = "running",
): SteamBatch => ({
  state,
  processed,
  runId: "fixture-run",
  total: 15,
});

it("stops between accepted batches and resumes without sending a client cursor", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(batch(10))
    .mockResolvedValueOnce(batch(15, "succeeded"));
  const runner = createSteamSyncRunner(request);
  let stop = false;
  const onBatch = vi.fn(() => {
    stop = true;
  });
  await expect(runner.run("sync", () => stop, onBatch)).resolves.toMatchObject({
    state: "paused",
    batch: { processed: 10 },
  });
  expect(request.mock.calls).toEqual([["sync"]]);
  await expect(runner.run("sync", () => false, onBatch)).resolves.toMatchObject(
    { state: "finished", batch: { processed: 15 } },
  );
  expect(request.mock.calls).toEqual([["sync"], ["sync"]]);
});

it("prevents duplicate work while in flight and never starts another batch after failure", async () => {
  let finishBatch!: (result: SteamBatch) => void;
  const pending = new Promise<SteamBatch>((resolve) => {
    finishBatch = resolve;
  });
  const request = vi
    .fn()
    .mockReturnValueOnce(pending)
    .mockRejectedValueOnce(new SteamSyncError("failed"));
  const runner = createSteamSyncRunner(request);
  const accepted = vi.fn();
  const work = runner.run("sync", () => false, accepted);
  await expect(runner.run("sync", () => false, accepted)).rejects.toMatchObject(
    { reason: "busy" },
  );
  finishBatch(batch(10));
  await expect(work).rejects.toMatchObject({ reason: "failed" });
  expect(accepted.mock.calls).toEqual([[batch(10)]]);
  expect(request).toHaveBeenCalledTimes(2);
});

it("enforces Retry-After across operations without churning requests", async () => {
  let now = 0;
  const request = vi
    .fn()
    .mockRejectedValueOnce(new SteamSyncError("limited", 2000))
    .mockResolvedValueOnce(batch(15, "succeeded"));
  const runner = createSteamSyncRunner(request, () => now);
  const run = () => runner.run("sync", () => false, vi.fn());
  await expect(run()).rejects.toMatchObject({
    reason: "limited",
    retryAt: 2000,
  });
  await expect(
    runner.run("sync-achievements", () => false, vi.fn()),
  ).rejects.toMatchObject({ reason: "limited" });
  expect(request).toHaveBeenCalledTimes(1);
  now = 2000;
  await expect(run()).resolves.toMatchObject({ state: "finished" });
  expect(retryDeadline("2", 100)).toBe(2100);
  expect(retryDeadline("Thu, 01 Jan 1970 00:00:05 GMT", 100)).toBe(5000);
  expect(retryDeadline(null, 100)).toBe(60100);
});

it("does not claim completion for a changed or non-advancing run", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(batch(10))
    .mockResolvedValueOnce({ ...batch(15, "succeeded"), runId: "different" });
  await expect(
    createSteamSyncRunner(request).run("sync", () => false, vi.fn()),
  ).rejects.toMatchObject({ reason: "stale" });
});

it("uses the owner-authenticated bodyless operation and distinguishes 409, 429 and malformed success", async () => {
  const response = vi
    .fn()
    .mockResolvedValueOnce(Response.json(batch(10)))
    .mockResolvedValueOnce(
      Response.json({ state: "snapshot_changed" }, { status: 409 }),
    )
    .mockResolvedValueOnce(
      Response.json({}, { status: 429, headers: { "Retry-After": "30" } }),
    )
    .mockResolvedValueOnce(Response.json(batch(10, "succeeded")));
  const fetcher = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      expect(url.host).toBe("fixture.invalid");
      expect(url.pathname).toBe("/functions/v1/steam");
      expect([...url.searchParams]).toEqual([["op", "sync"]]);
      expect(init?.method).toBe("POST");
      expect(init?.body).toBeUndefined();
      expect(new Headers(init?.headers).get("authorization")).toBe(
        "Bearer synthetic-owner",
      );
      return response();
    },
  );
  const db = createClient<Database>("https://fixture.invalid", "synthetic", {
    global: { fetch: fetcher },
    accessToken: async () => "synthetic-owner",
  });
  await expect(requestSteamBatch("sync", db)).resolves.toEqual(batch(10));
  await expect(requestSteamBatch("sync", db)).rejects.toMatchObject({
    reason: "snapshot_changed",
  });
  await expect(requestSteamBatch("sync", db)).rejects.toMatchObject({
    reason: "limited",
    retryAt: expect.any(Number),
  });
  await expect(requestSteamBatch("sync", db)).rejects.toMatchObject({
    reason: "failed",
  });
  expect(fetcher).toHaveBeenCalledTimes(4);
});
