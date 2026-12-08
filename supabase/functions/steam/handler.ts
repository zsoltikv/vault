import {
  createSteamClient,
  SteamNotConfigured,
  SteamRateLimit,
  SteamRequestFailed,
  steamTarget,
} from "./client.ts";
import { SteamDataUnavailable } from "./normalize.ts";

type Dependencies = Parameters<typeof createSteamClient>[0] & {
  authorize: (jwt: string) => Promise<200 | 401 | 403 | 503>;
};

const origins = new Set([
  "https://zsoltikv.github.io",
  "http://localhost:5173",
]);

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
    headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
    headers.set("Access-Control-Expose-Headers", "Retry-After");
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers });
    if (req.method !== "GET") return error(405, "Method not allowed");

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

    const target =
      req.url.length <= 512 && steamTarget(new URL(req.url).searchParams);
    if (!target) return error(400, "Unsupported request");
    try {
      return Response.json(await steam.read(target), { headers });
    } catch (cause) {
      if (cause instanceof SteamNotConfigured)
        return error(503, "Steam not configured");
      if (cause instanceof SteamDataUnavailable)
        return error(404, "Steam data unavailable or private");
      if (cause instanceof SteamRateLimit) {
        headers.set("Retry-After", String(cause.retryAfter));
        return error(429, "Steam rate limit reached");
      }
      if (cause instanceof SteamRequestFailed && cause.timedOut)
        return error(504, "Steam request timed out");
      return error(502, "Steam service unavailable");
    }
  };
}
