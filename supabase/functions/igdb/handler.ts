import { igdbPost } from "./request.ts";
import type { GameDetails, GameRelease, GameSearchPage } from "./contracts.ts";
import { details, record, summary } from "./normalize.ts";
import { TwitchTokenRejected, twitchTokens } from "./token.ts";
import { providerJson } from "../_shared/provider-json.ts";
import { retryDelay } from "../_shared/retry-after.ts";
import { fetchReleaseDates, selectReleaseDate } from "./release-dates.ts";

class CatalogRateLimit extends Error {}

type Dependencies = {
  authorize: (jwt: string) => Promise<200 | 401 | 403 | 503>;
  credentials: () => {
    clientId?: string | undefined;
    secret?: string | undefined;
  };
  persist: (game: GameDetails, observedAt: string) => Promise<void>;
  fetch: typeof fetch;
  now?: () => number;
};
const origins = new Set([
  "https://zsoltikv.github.io",
  "http://localhost:5173",
]);
const pageSize = 20;
const summaryFields = "id,name,first_release_date,cover.image_id";
const detailFields =
  summaryFields +
  ",release_dates,summary,artworks.image_id,genres.name,platforms.name,external_games.external_game_source,external_games.uid";

type Target =
  | { body: string; page: number }
  | { body: string; id: number; refresh: boolean };

function query(params: URLSearchParams, method: string): Target | null {
  const operation = params.get("op");
  const search = operation === "search";
  const refresh = operation === "refresh";
  if (
    method !== (refresh ? "POST" : "GET") ||
    (!search && !refresh && operation !== "details")
  )
    return null;
  const allowed = search ? ["op", "query", "page"] : ["op", "id"];
  if (
    [...params.keys()].some(
      (key) => !allowed.includes(key) || params.getAll(key).length !== 1,
    )
  )
    return null;

  if (search) {
    const term = params.get("query")?.trim();
    const page = params.get("page") ?? "1";
    // Do not interpolate characters that can escape an APICalypse string.
    if (
      !term ||
      term.length > 120 ||
      /[";\\\p{Cc}]/u.test(term) ||
      !/^[1-9]\d?$/.test(page) ||
      Number(page) > 25
    )
      return null;
    return {
      body: `search "${term}"; fields ${summaryFields}; limit ${pageSize + 1}; offset ${(Number(page) - 1) * pageSize};`,
      page: Number(page),
    } as const;
  }
  const id = params.get("id") ?? "";
  if (!/^[1-9]\d{0,14}$/.test(id)) return null;
  return {
    body: `fields ${detailFields}; where id = ${id}; limit 1;`,
    id: Number(id),
    refresh,
  } as const;
}

export function createHandler(dep: Dependencies) {
  const now = dep.now ?? Date.now;
  const tokens = twitchTokens(dep.fetch, now);
  const cache = new Map<string, { until: number; data: GameSearchPage }>();
  let attempts: number[] = [];
  let inFlight = 0;
  let resume = 0;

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
    const access = await dep.authorize(jwt).catch(() => 503);
    if (access !== 200)
      return error(
        access,
        access === 401
          ? "Invalid session"
          : access === 403
            ? "Owner access required"
            : "Authorization unavailable",
      );
    const target =
      req.url.length <= 2500 &&
      query(new URL(req.url).searchParams, req.method);
    if (!target) return error(400, "Unsupported request");
    const { clientId, secret } = dep.credentials();
    if (!clientId || !secret) return error(503, "Catalog not configured");

    const limited = (seconds: number) => {
      headers.set("Retry-After", String(seconds));
      return error(429, "Catalog rate limit reached");
    };
    const started = now();
    const cached = cache.get(target.body);
    if (cached && cached.until > started)
      return Response.json(cached.data, { headers });
    if (resume > started) return limited(Math.ceil((resume - started) / 1000));
    if (inFlight >= 4) return limited(1);
    inFlight++;
    try {
      const token = await tokens.get(clientId, secret);
      const sent = now();
      const request = async (
        path: "games" | "release_dates",
        body: string,
        limit: number,
      ) => {
        // Account for actual upstream dispatch times, even after a shared token wait.
        const dispatch = now();
        if (resume > dispatch) throw new CatalogRateLimit();
        attempts = attempts.filter((at) => dispatch - at < 60000);
        if (attempts.length >= 40) {
          resume = attempts[0]! + 60000;
          throw new CatalogRateLimit();
        }
        if (attempts.filter((at) => dispatch - at < 1000).length >= 4)
          throw new CatalogRateLimit();
        attempts.push(dispatch);
        const response = await igdbPost(dep.fetch, clientId, token, path, body);
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          if (response.status === 401) tokens.invalidate(token);
          if (response.status === 429) {
            const received = now();
            const delay = retryDelay(
              response.headers.get("retry-after"),
              received,
              3600,
            );
            resume = Math.max(resume, received + delay * 1000);
            throw new CatalogRateLimit();
          }
          throw new Error("Catalog unavailable");
        }

        const rows = await providerJson(response, 512 * 1024);
        if (!Array.isArray(rows) || rows.length > limit)
          throw new Error("Invalid catalog response");
        return rows.map(record);
      };
      const rows = await request(
        "games",
        target.body,
        "page" in target ? pageSize + 1 : 1,
      );
      if (!("page" in target)) {
        if (!rows.length) return error(404, "Game unavailable");
        const row = rows[0]!;
        if (row.id !== target.id) throw new Error("Unexpected game");
        // A catalog read can still display the legacy year. Never persist
        // a partial observation, or mistake a failed lookup for an empty list.
        let release: GameRelease | null | undefined;
        try {
          const releases = await fetchReleaseDates(
            target.id,
            row.release_dates,
            (body, limit) => request("release_dates", body, limit),
          );
          release = selectReleaseDate(releases);
        } catch (cause) {
          if (target.refresh) throw cause;
        }
        const game = details(row, release);
        if (target.refresh)
          await dep.persist(game, new Date(sent).toISOString());
        return Response.json(game, { headers });
      }
      const data: GameSearchPage = {
        page: target.page,
        hasMore: target.page < 25 && rows.length > pageSize,
        results: rows.slice(0, pageSize).map(summary),
      };
      if (cache.size >= 100) cache.delete(cache.keys().next().value!);
      cache.set(target.body, { until: sent + 300000, data });
      return Response.json(data, { headers });
    } catch (cause) {
      if (cause instanceof CatalogRateLimit)
        return limited(Math.max(1, Math.ceil((resume - now()) / 1000)));
      if (cause instanceof TwitchTokenRejected && cause.status === 429) {
        const received = now();
        const delay = Math.max(
          10,
          retryDelay(cause.retryAfter, received, 3600),
        );
        resume = Math.max(resume, received + delay * 1000);
        return limited(Math.ceil((resume - received) / 1000));
      }
      return error(
        cause instanceof Error &&
          ["TimeoutError", "AbortError"].includes(cause.name)
          ? 504
          : 502,
        "Catalog unavailable",
      );
    } finally {
      inFlight--;
    }
  };
}
