import { record } from "../igdb/normalize.ts";
import {
  type createSteamClient,
  type PersistCooldown,
  steamCredentials,
  SteamRateLimit,
  SteamNotConfigured,
  SteamRequestFailed,
} from "./client.ts";
import {
  SteamAchievementsUnsupported,
  SteamDataUnavailable,
} from "./normalize.ts";

type Client = ReturnType<typeof createSteamClient>;
type Outcome = "unknown" | "unsupported" | "failed" | unknown[];
type Batch = Record<"schema" | "progress" | "rarity", Outcome>;
type RpcArgs<B> = {
  p_action: "claim" | "release" | "commit";
  p_steam_id: string;
  p_run?: string;
  p_lease?: string;
  p_app_id?: number;
  p_batch?: B;
};
export type AppRpc<B> = (args: RpcArgs<B>) => Promise<unknown>;
export type AchievementRpc = AppRpc<Batch>;

export async function observe(
  request: Promise<unknown[] | null>,
  retryTransient = false,
): Promise<Outcome> {
  try {
    const rows = await request;
    if (rows === null) return "unknown";
    // Keep database requests bounded independently of the upstream body limit.
    if (new TextEncoder().encode(JSON.stringify(rows)).length > 512 * 1024)
      return "failed";
    return rows;
  } catch (error) {
    if (
      error instanceof SteamRateLimit ||
      error instanceof SteamNotConfigured ||
      (retryTransient && error instanceof SteamRequestFailed)
    )
      throw error;
    if (error instanceof SteamAchievementsUnsupported) return "unsupported";
    if (error instanceof SteamDataUnavailable) return "unknown";
    return "failed";
  }
}

export async function syncSavedApp<B>(
  credentials: Parameters<typeof steamCredentials>[0],
  rpc: AppRpc<B>,
  load: (appId: number, fresh: { lease: string }) => Promise<B>,
) {
  const { steamId64: account } = steamCredentials(credentials);
  const claim = record(await rpc({ p_action: "claim", p_steam_id: account }));
  if (claim.state === "busy" || claim.state === "stale")
    return { state: claim.state };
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
    throw new Error("Invalid Steam app sync claim");

  const run = {
    p_steam_id: account,
    p_run: runId,
    p_lease: lease,
    p_app_id: appId,
  };
  try {
    const p_batch = await load(appId, { lease });
    const result = record(
      await rpc({
        ...run,
        p_action: "commit",
        p_batch,
      }),
    );
    if (result.state === "stale") return { state: "stale" } as const;
    if (
      (result.state !== "running" && result.state !== "succeeded") ||
      result.processed !== processed + 1
    )
      throw new Error("Invalid Steam app sync result");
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

export const syncSteamAchievements = (
  steam: Client,
  credentials: Parameters<typeof steamCredentials>[0],
  rpc: AchievementRpc,
  retryTransient = false,
  persistCooldown?: PersistCooldown,
) =>
  syncSavedApp(credentials, rpc, async (appId, fresh) => {
    const values = await settleObservations([
      observe(
        steam
          .read({ op: "schema", appId }, fresh, persistCooldown)
          .then((data) => data.achievements),
        retryTransient,
      ),
      observe(
        steam
          .read({ op: "achievements", appId }, fresh, persistCooldown)
          .then((data) => data.achievements),
        retryTransient,
      ),
      observe(
        steam
          .read({ op: "rarity", appId }, fresh, persistCooldown)
          .then((data) => data.achievements),
        retryTransient,
      ),
    ]);
    return { schema: values[0]!, progress: values[1]!, rarity: values[2]! };
  });

export async function settleObservations(
  requests: readonly Promise<Outcome>[],
) {
  // Finish all reads before releasing a rate-limited lease.
  const results = await Promise.allSettled(requests);
  const retryAfter = Math.max(
    0,
    ...results.map((result) =>
      result.status === "rejected" && result.reason instanceof SteamRateLimit
        ? result.reason.retryAfter
        : 0,
    ),
  );
  if (retryAfter) throw new SteamRateLimit(retryAfter);
  const configuration = results.find(
    (result) =>
      result.status === "rejected" &&
      result.reason instanceof SteamNotConfigured,
  );
  if (configuration?.status === "rejected") throw configuration.reason;
  return results.map((result) => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
}
