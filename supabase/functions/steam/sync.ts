import { record } from "../igdb/normalize.ts";
import {
  createSteamClient,
  type PersistCooldown,
  steamCredentials,
  SteamRateLimit,
  SteamNotConfigured,
} from "./client.ts";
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
  p_batch?:
    | unknown[]
    | {
        entries: unknown[];
        recent?: unknown[];
        profile?: { display_name: string | null; avatar_url: string | null };
      };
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
  persistCooldown?: PersistCooldown,
) {
  const { steamId64: account } = steamCredentials(credentials);

  const claim = record(
    await dep.rpc({ p_action: "claim", p_steam_id: account }),
  );
  if (claim.state === "busy" || claim.state === "stale")
    return { state: claim.state };
  const { runId, lease, cursor, snapshot, processed } = claim;
  if (
    typeof runId !== "string" ||
    typeof lease !== "string" ||
    !isCursor(cursor) ||
    !isCursor(processed)
  )
    throw new Error("Invalid sync claim");

  const run = {
    p_steam_id: account,
    p_run: runId,
    p_lease: lease,
    p_cursor: cursor,
  };
  try {
    const { games, count } = await steam.read(
      { op: "library" },
      { lease },
      persistCooldown,
    );
    if (count === null || count !== games.length)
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
    let recent: unknown[] | undefined;
    let profile:
      { display_name: string | null; avatar_url: string | null } | undefined;
    if (snapshot === undefined || snapshot === hash) {
      if (count !== 0 && !next.length) throw new Error("Invalid sync cursor");
      const mappings = next.length
        ? await dep.map(
            next.map(({ appId }) => appId),
            persistCooldown,
          )
        : null;
      for (const game of next) {
        const { appId, title, iconUrl } = game;
        const mapping = mappings?.get(appId);
        if (!mapping) throw new Error("Incomplete IGDB mapping");
        batch.push({
          app_id: appId,
          title: title?.replaceAll("\u0000", "").trim() || null,
          icon_url: iconUrl,
          total_minutes: game.totalMinutes,
          recent_minutes: game.recentMinutes,
          windows_minutes: game.windowsMinutes,
          linux_minutes: game.linuxMinutes,
          macos_minutes: game.macosMinutes,
          deck_minutes: game.deckMinutes,
          last_played_seconds: game.lastPlayedUnixSeconds || null,
          ...mapping,
        });
      }
      if (processed + next.length === count) {
        const activity = await steam.read(
          { op: "recent" },
          { lease },
          persistCooldown,
        );
        if (activity.count === null || activity.count !== activity.games.length)
          throw new Error("Incomplete Steam activity");
        recent = activity.games.map((game) => ({
          app_id: game.appId,
          title: game.title?.replaceAll("\u0000", "").trim() || null,
          recent_minutes: game.recentMinutes,
          last_played_seconds: game.lastPlayedUnixSeconds || null,
        }));
        // Profile metadata is optional; a private or failed profile read must
        // not discard a valid library/activity batch or erase saved metadata.
        try {
          const observed = await steam.read(
            { op: "profile" },
            { lease },
            persistCooldown,
          );
          profile = {
            display_name: observed.displayName,
            avatar_url: observed.avatarUrl,
          };
        } catch (error) {
          if (
            error instanceof SteamRateLimit ||
            error instanceof SteamNotConfigured
          )
            throw error;
        }
      }
    }
    const result = record(
      await dep.rpc({
        ...run,
        p_action: "commit",
        p_snapshot: hash,
        p_total: count,
        p_batch: {
          entries: batch,
          ...(recent === undefined ? {} : { recent }),
          ...(profile === undefined ? {} : { profile }),
        },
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
