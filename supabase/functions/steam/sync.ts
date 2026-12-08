import { record } from "../igdb/normalize.ts";
import { createSteamClient, SteamNotConfigured } from "./client.ts";
import type { createSteamMapper } from "./mapping.ts";

type Client = ReturnType<typeof createSteamClient>;
type RpcArgs = {
  p_action: "claim" | "release" | "commit";
  p_steam_id: string;
  p_run?: string;
  p_lease?: string;
  p_cursor?: number;
  p_snapshot?: string;
  p_total?: number;
  p_batch?: unknown[];
};

export type SteamSync = {
  rpc: (args: RpcArgs) => Promise<unknown>;
  map: ReturnType<typeof createSteamMapper>;
};

const isCursor = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 4294967295;

export async function syncSteamLibrary(
  steam: Client,
  credentials: Parameters<typeof createSteamClient>[0]["credentials"],
  dep: SteamSync,
) {
  const { apiKey, steamId64: account } = credentials();
  if (
    !apiKey ||
    !/^[a-f0-9]{32}$/i.test(apiKey) ||
    !account ||
    !/^[1-9]\d{16}$/.test(account)
  )
    throw new SteamNotConfigured();

  const claim = record(
    await dep.rpc({ p_action: "claim", p_steam_id: account }),
  );
  if (claim.state === "busy") return { state: "busy" } as const;
  const { runId, lease, cursor, snapshot } = claim;
  if (
    typeof runId !== "string" ||
    typeof lease !== "string" ||
    !isCursor(cursor)
  )
    throw new Error("Invalid sync claim");

  const run = {
    p_steam_id: account,
    p_run: runId,
    p_lease: lease,
    p_cursor: cursor,
  };
  try {
    const { games, count } = await steam.read({ op: "library" }, cursor === 0);
    if (!count || count !== games.length)
      throw new Error("Incomplete Steam library");
    const sorted = [...games].sort((a, b) => a.appId - b.appId);
    const input = new TextEncoder().encode(
      sorted.map(({ appId }) => appId).join(","),
    );
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
    const hash = Array.from(digest, (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    const next = sorted.filter(({ appId }) => appId > cursor).slice(0, 10);
    const batch = [];
    if (snapshot === undefined || snapshot === hash) {
      if (!next.length) throw new Error("Invalid sync cursor");
      const mappings = await dep.map(next.map(({ appId }) => appId));
      for (const { appId, title, iconUrl } of next) {
        const mapping = mappings.get(appId);
        if (!mapping) throw new Error("Incomplete IGDB mapping");
        batch.push({
          app_id: appId,
          title: title?.replaceAll("\u0000", "").trim() || null,
          icon_url: iconUrl,
          ...mapping,
        });
      }
    }
    const result = record(
      await dep.rpc({
        ...run,
        p_action: "commit",
        p_snapshot: hash,
        p_total: count,
        p_batch: batch,
      }),
    );
    if (result.state === "stale" || result.state === "snapshot_changed")
      return { state: result.state };
    if (
      (result.state !== "running" && result.state !== "succeeded") ||
      result.runId !== runId ||
      !isCursor(result.processed) ||
      result.total !== count
    )
      throw new Error("Invalid sync result");
    return {
      state: result.state,
      runId,
      processed: result.processed,
      total: count,
    };
  } catch (error) {
    // If release fails or the worker dies, the database lease expires instead.
    await dep.rpc({ ...run, p_action: "release" }).catch(() => undefined);
    throw error;
  }
}
