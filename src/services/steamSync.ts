import { FunctionsHttpError } from "@supabase/supabase-js";
import { client } from "./client";

export type SteamSyncOperation = "sync" | "sync-achievements" | "sync-stats";
export type SteamBatch = {
  state: "running" | "succeeded";
  processed: number;
  runId?: string;
  total?: number;
  appId?: number;
  availability?: Record<string, string>;
};

export class SteamSyncError extends Error {
  constructor(
    readonly reason:
      | "busy"
      | "stale"
      | "snapshot_changed"
      | "limited"
      | "unavailable"
      | "owner"
      | "failed",
    readonly retryAt = 0,
  ) {
    super("Steam synchronization: " + reason);
  }
}

function counter(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function retryDeadline(value: string | null, now: number) {
  if (value !== null && /^\d+$/.test(value)) {
    const delay = Number(value) * 1000;
    if (Number.isSafeInteger(delay)) return now + delay;
  }
  const timestamp = value === null ? NaN : Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(now, timestamp) : now + 60_000;
}

export async function requestSteamBatch(
  operation: SteamSyncOperation,
  db = client,
): Promise<SteamBatch> {
  if (!db) throw new SteamSyncError("unavailable");
  const { data, error } = await db.functions.invoke<SteamBatch>(
    "steam?op=" + operation,
    { method: "POST" },
  );
  if (error instanceof FunctionsHttpError) {
    const response: Response = error.context;
    if (response.status === 429)
      throw new SteamSyncError(
        "limited",
        retryDeadline(response.headers.get("Retry-After"), Date.now()),
      );
    if (response.status === 409) {
      const conflict: unknown = await response.json().catch(() => null);
      const state =
        conflict && typeof conflict === "object" && "state" in conflict
          ? conflict.state
          : null;
      if (state === "stale" || state === "snapshot_changed")
        throw new SteamSyncError(state);
      throw new SteamSyncError("busy");
    }
    if (response.status === 401 || response.status === 403)
      throw new SteamSyncError("owner");
    if (response.status === 404 || response.status === 503)
      throw new SteamSyncError("unavailable");
  }
  if (
    error ||
    !data ||
    !counter(data.processed) ||
    (data.state !== "running" && data.state !== "succeeded")
  )
    throw new SteamSyncError("failed");
  if (operation === "sync") {
    if (
      typeof data.runId !== "string" ||
      !counter(data.total) ||
      data.processed === 0 ||
      (data.state === "running"
        ? data.processed >= data.total
        : data.processed !== data.total)
    )
      throw new SteamSyncError("failed");
  } else if (data.processed > 0) {
    if (
      typeof data.runId !== "string" ||
      !counter(data.appId) ||
      data.appId === 0 ||
      data.appId > 4294967295 ||
      !data.availability ||
      typeof data.availability !== "object" ||
      Array.isArray(data.availability)
    )
      throw new SteamSyncError("failed");
    const keys =
      operation === "sync-achievements"
        ? ["schema", "progress", "rarity"]
        : ["definitions", "values"];
    if (
      !keys.every((key) =>
        [
          "complete",
          "empty",
          "successful",
          "incomplete",
          "unknown",
          "unsupported",
          "failed",
        ].includes(data.availability?.[key] ?? ""),
      )
    )
      throw new SteamSyncError("failed");
  } else if (data.state !== "succeeded") {
    throw new SteamSyncError("failed");
  }
  return data;
}

export function createSteamSyncRunner(
  request = requestSteamBatch,
  now = Date.now,
) {
  let active = false;
  let retryAt = 0;
  return {
    get retryAt() {
      return retryAt;
    },
    async run(
      operation: SteamSyncOperation,
      stopped: () => boolean,
      onBatch: (batch: SteamBatch) => void,
    ) {
      if (active) throw new SteamSyncError("busy");
      if (now() < retryAt) throw new SteamSyncError("limited", retryAt);
      active = true;
      try {
        let previous: SteamBatch | undefined;
        while (!stopped()) {
          const batch = await request(operation);
          // Never continue a replacement run or loop without advancing.
          if (
            previous &&
            (batch.runId !== previous.runId ||
              batch.processed <= previous.processed)
          )
            throw new SteamSyncError("stale");
          onBatch(batch);
          if (batch.state === "succeeded")
            return { state: "finished", batch } as const;
          previous = batch;
        }
        return { state: "paused", batch: previous } as const;
      } catch (error) {
        if (error instanceof SteamSyncError && error.reason === "limited")
          retryAt = Math.max(retryAt, error.retryAt);
        throw error;
      } finally {
        active = false;
      }
    },
  };
}

export const steamSyncRunner = createSteamSyncRunner();
