import {
  type AchievementRpc,
  syncSteamAchievements,
} from "./achievement-sync.ts";
import {
  createSteamClient,
  SteamNotConfigured,
  SteamRateLimit,
  SteamRequestFailed,
  steamTarget,
} from "./client.ts";
import { syncSteamStats, type StatsRpc } from "./stats-sync.ts";
import { SteamDataUnavailable } from "./normalize.ts";
import { syncSteamLibrary, type SteamSync } from "./sync.ts";

type Dependencies = Parameters<typeof createSteamClient>[0] & {
  sync?: SteamSync;
  statsRpc?: StatsRpc;
  achievementRpc?: AchievementRpc;
  authorize: (jwt: string) => Promise<200 | 401 | 403 | 503>;
};

const origins = new Set([
  "https://zsoltikv.github.io",
  "http://localhost:5173",
]);

async function hasEmptyBody(req: Request): Promise<boolean> {
  if (req.body === null) return true;
  if (req.body.locked) return false;

  const reader = req.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return true;
      if (value.byteLength > 0) {
        void reader.cancel().catch(() => undefined);
        return false;
      }
    }
  } catch {
    return false;
  } finally {
    reader.releaseLock();
  }
}

export function createHandler(dep: Dependencies) {
  const steam = createSteamClient(dep);
  return async (req: Request) => {
    const origin = req.headers.get("origin");
    const headers = new Headers({
      Vary: "Origin",
      "Cache-Control": "no-store",
    });
    const error = (status: number, message: string) =>
      Response.json({ error: message }, { status, headers });

    if (origin && !origins.has(origin)) return error(403, "Origin not allowed");
    if (origin) headers.set("Access-Control-Allow-Origin", origin);
    headers.set(
      "Access-Control-Allow-Headers",
      "authorization, apikey, x-client-info, content-type",
    );
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Expose-Headers", "Retry-After");
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers });
    if (req.method !== "GET" && req.method !== "POST")
      return error(405, "Method not allowed");

    const jwt = req.headers
      .get("authorization")
      ?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!jwt || jwt.length > 8192) return error(401, "Session required");
    try {
      const access = await dep.authorize(jwt);
      if (access === 401) return error(401, "Invalid session");
      if (access === 403) return error(403, "Owner access required");
      if (access !== 200) return error(503, "Authorization unavailable");
    } catch {
      return error(503, "Authorization unavailable");
    }

    const params = new URL(req.url).searchParams;
    const postOperation =
      req.method === "POST" &&
      req.url.length <= 512 &&
      params.size === 1 &&
      (await hasEmptyBody(req))
        ? params.get("op")
        : null;
    const sync = postOperation === "sync";
    const achievements = postOperation === "sync-achievements";
    const stats = postOperation === "sync-stats";
    if (req.method === "POST" && !sync && !achievements && !stats)
      return error(405, "Method not allowed");
    if (
      (sync && !dep.sync) ||
      (achievements && !dep.achievementRpc) ||
      (stats && !dep.statsRpc)
    )
      return error(503, "Steam synchronization unavailable");
    const target = req.url.length <= 512 && steamTarget(params);
    if (!target && !sync && !achievements && !stats)
      return error(400, "Unsupported request");
    try {
      if (stats && dep.statsRpc) {
        const result = await syncSteamStats(
          steam,
          dep.credentials,
          dep.statsRpc,
        );
        return Response.json(result, {
          headers,
          status:
            result.state === "busy" || result.state === "stale" ? 409 : 200,
        });
      }
      if (achievements && dep.achievementRpc) {
        const result = await syncSteamAchievements(
          steam,
          dep.credentials,
          dep.achievementRpc,
        );
        const conflict = result.state === "busy" || result.state === "stale";
        return Response.json(result, { headers, status: conflict ? 409 : 200 });
      }
      if (sync && dep.sync) {
        const result = await syncSteamLibrary(steam, dep.credentials, dep.sync);
        const conflict =
          result.state === "busy" ||
          result.state === "stale" ||
          result.state === "snapshot_changed";
        return Response.json(result, { headers, status: conflict ? 409 : 200 });
      }
      if (!target) return error(400, "Unsupported request");
      return Response.json(await steam.read(target), { headers });
    } catch (cause) {
      if (cause instanceof SteamNotConfigured)
        return error(503, "Steam not configured");
      if (cause instanceof SteamDataUnavailable)
        return error(404, "Steam data unavailable or private");
      if (cause instanceof SteamRateLimit) {
        headers.set("Retry-After", String(cause.retryAfter));
        return error(
          429,
          sync || achievements || stats
            ? "Synchronization rate limit reached"
            : "Steam rate limit reached",
        );
      }
      if (cause instanceof SteamRequestFailed && cause.timedOut)
        return error(504, "Steam request timed out");
      return error(
        502,
        sync || achievements || stats
          ? "Steam synchronization unavailable"
          : "Steam service unavailable",
      );
    }
  };
}
