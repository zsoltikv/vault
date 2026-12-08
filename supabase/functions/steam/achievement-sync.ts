import { record } from "../igdb/normalize.ts";
import {
  type createSteamClient,
  steamCredentials,
  SteamRateLimit,
} from "./client.ts";
import {
  SteamAchievementsUnsupported,
  SteamDataUnavailable,
} from "./normalize.ts";

type Client = ReturnType<typeof createSteamClient>;
type Outcome = "unknown" | "unsupported" | "failed" | unknown[];
type Batch = Record<"schema" | "progress" | "rarity", Outcome>;
type RpcArgs = {
  p_action: "claim" | "release" | "commit";
  p_steam_id: string;
  p_run?: string;
  p_lease?: string;
  p_app_id?: number;
  p_batch?: Batch;
};
export type AchievementRpc = (args: RpcArgs) => Promise<unknown>;

async function observe(
  request: Promise<{ achievements: unknown[] | null }>,
): Promise<Outcome> {
  try {
    const { achievements } = await request;
    if (achievements === null) return "unknown";
    // Keep database requests bounded independently of the upstream body limit.
    if (
      new TextEncoder().encode(JSON.stringify(achievements)).length >
      512 * 1024
    )
      return "failed";
    return achievements;
  } catch (error) {
    if (error instanceof SteamRateLimit) throw error;
    if (error instanceof SteamAchievementsUnsupported) return "unsupported";
    if (error instanceof SteamDataUnavailable) return "unknown";
    return "failed";
  }
}

export async function syncSteamAchievements(
  steam: Client,
  credentials: Parameters<typeof steamCredentials>[0],
  rpc: AchievementRpc,
) {
  const { steamId64: account } = steamCredentials(credentials);
  const claim = record(await rpc({ p_action: "claim", p_steam_id: account }));
  if (claim.state === "busy") return { state: "busy" } as const;
  if (claim.state === "succeeded") return { state: "succeeded", processed: 0 };
  const { runId, lease, appId, processed } = claim;
  if (
    typeof runId !== "string" ||
    typeof lease !== "string" ||
    typeof appId !== "number" ||
    !Number.isInteger(appId) ||
    appId < 1 ||
    appId > 4294967295 ||
    typeof processed !== "number" ||
    !Number.isSafeInteger(processed) ||
    processed < 0
  )
    throw new Error("Invalid achievement sync claim");

  const run = {
    p_steam_id: account,
    p_run: runId,
    p_lease: lease,
    p_app_id: appId,
  };
  try {
    const fresh = { lease };
    // Wait for all reads before releasing a rate-limited lease.
    const [schema, progress, rarity] = await Promise.allSettled([
      observe(steam.read({ op: "schema", appId }, fresh)),
      observe(steam.read({ op: "achievements", appId }, fresh)),
      observe(steam.read({ op: "rarity", appId }, fresh)),
    ]);
    const value = (result: PromiseSettledResult<Outcome>) => {
      if (result.status === "rejected") throw result.reason;
      return result.value;
    };
    const result = record(
      await rpc({
        ...run,
        p_action: "commit",
        p_batch: {
          schema: value(schema),
          progress: value(progress),
          rarity: value(rarity),
        },
      }),
    );
    if (result.state === "stale") return { state: "stale" } as const;
    if (
      (result.state !== "running" && result.state !== "succeeded") ||
      result.processed !== processed + 1
    )
      throw new Error("Invalid achievement sync result");
    return {
      state: result.state,
      runId,
      appId,
      processed: result.processed,
      availability: result.availability,
    };
  } catch (error) {
    await rpc({ ...run, p_action: "release" }).catch(() => undefined);
    throw error;
  }
}
