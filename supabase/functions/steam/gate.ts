import { record } from "../igdb/normalize.ts";
import {
  type PersistCooldown,
  SteamNotConfigured,
  SteamRateLimit,
} from "./client.ts";

export type Operation = "library" | "achievements";
export type Persistence = (args: Record<string, unknown>) => Promise<unknown>;
export type Gate = {
  claim: Persistence;
  finish: Persistence;
  batch: Persistence;
  cooldown: Persistence;
};

export async function runGated<T extends { state: string; processed?: number }>(
  gate: Gate,
  mode: Operation | "automatic",
  account: string,
  execute: (
    operation: Operation,
    failures: number,
    rpc: Persistence,
    persistCooldown: PersistCooldown,
  ) => Promise<T>,
  signedAt?: number,
) {
  const claim = record(
    await gate.claim(
      signedAt === undefined
        ? { p_mode: mode, p_steam_id: account }
        : { p_steam_id: account, p_signed_at: signedAt },
    ),
  );
  if (claim.state === "cooldown" && typeof claim.retryAfter === "number")
    throw new SteamRateLimit(claim.retryAfter);
  if (
    claim.state === "disabled" ||
    claim.state === "idle" ||
    claim.state === "busy" ||
    claim.state === "replay"
  )
    return { state: claim.state };
  if (
    claim.state !== "claimed" ||
    typeof claim.lease !== "string" ||
    typeof claim.failures !== "number" ||
    (claim.operation !== "library" && claim.operation !== "achievements")
  )
    throw new Error("Invalid synchronization gate claim");

  const finish = async (result: string, retry = 0) => {
    const args = {
      p_lease: claim.lease,
      p_result: result,
      p_retry_seconds: retry,
    };
    // A response may be lost after the write. Repeating with the same fence is safe.
    const accepted = await gate.finish(args).catch(() => gate.finish(args));
    if (typeof accepted !== "boolean")
      throw new Error("Invalid synchronization finalization");
    return accepted;
  };
  let result: T;
  try {
    result = await execute(
      claim.operation,
      claim.failures,
      (args) => {
        const batch = { ...args, p_gate: claim.lease };
        const request = gate.batch(batch);
        // Re-read the stored reply if the database accepted it before the
        // transport failed. The same outer lease can advance at most once.
        return args.p_action === "release"
          ? request
          : request.catch(() => gate.batch(batch));
      },
      async (seconds) => {
        const args = { p_lease: claim.lease, p_retry_seconds: seconds };
        await gate
          .cooldown(args)
          .catch(() => gate.cooldown(args))
          .catch(() => undefined);
      },
    );
  } catch (error) {
    await finish(
      error instanceof SteamRateLimit
        ? "rate_limited"
        : error instanceof SteamNotConfigured
          ? "configuration"
          : "transient",
      error instanceof SteamRateLimit ? error.retryAfter : 0,
    ).catch(() => undefined);
    throw error;
  }
  const accepted = await finish(
    claim.operation === "achievements" &&
      result.state === "succeeded" &&
      result.processed === 0
      ? "empty"
      : result.state,
  );
  return accepted ? result : { state: "stale" as const };
}
