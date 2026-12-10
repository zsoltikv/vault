import {
  imagePath,
  type Kind,
  type Summary,
  type Details,
  type SearchPage,
} from "./contracts.ts";
import { providerJson } from "../_shared/provider-json.ts";
import { retryDelay } from "../_shared/retry-after.ts";
type Dependencies = {
  authorize: (jwt: string) => Promise<200 | 401 | 403 | 503>;
  token: () => string | undefined;
  fetch: typeof fetch;
};
const origins = new Set([
  "https://zsoltikv.github.io",
  "http://localhost:5173",
]);
const obj = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const string = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim() : null;
const number = (v: unknown) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
function summary(value: unknown, kind: Kind): Summary {
  const r = obj(value),
    id = number(r.id),
    originalTitle = string(
      kind === "movie" ? r.original_title : r.original_name,
    );
  const title = string(kind === "movie" ? r.title : r.name) ?? originalTitle;
  if (!id || !title) throw Error("Invalid media");
  const rawDate = string(kind === "movie" ? r.release_date : r.first_air_date);
  const date = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
  return {
    kind,
    id,
    title,
    originalTitle,
    date,
    year: date ? Number(date.slice(0, 4)) : null,
    overview: string(r.overview),
    poster: imagePath(r.poster_path),
    backdrop: imagePath(r.backdrop_path),
    genreIds: Array.isArray(r.genre_ids)
      ? r.genre_ids.filter((v): v is number => number(v) !== null)
      : [],
  };
}
function details(value: unknown, kind: Kind): Details {
  const r = obj(value),
    genres = (Array.isArray(r.genres) ? r.genres : []).flatMap((item) => {
      const { id, name } = obj(item);
      return typeof id === "number" && number(id) && typeof name === "string"
        ? [{ id, name }]
        : [];
    });
  const seasons = (
    kind === "tv" && Array.isArray(r.seasons) ? r.seasons : []
  ).flatMap((item) => {
    const s = obj(item),
      n = number(s.season_number);
    return n === null
      ? []
      : [
          {
            number: n,
            name: string(s.name),
            poster: imagePath(s.poster_path),
            episodeCount: number(s.episode_count),
          },
        ];
  });
  const runtime = number(
    kind === "tv" && Array.isArray(r.episode_run_time)
      ? r.episode_run_time[0]
      : r.runtime,
  );
  return {
    ...summary(r, kind),
    genreIds: genres.map((g) => g.id),
    genres,
    seasons,
    runtime: runtime || null,
  };
}
function upstream(params: URLSearchParams) {
  const op = params.get("op"),
    kind = params.get("kind");
  if (kind !== "movie" && kind !== "tv") return null;
  const allowed =
    op === "search" ? ["op", "kind", "query", "page"] : ["op", "kind", "id"];
  if (
    [...params.keys()].some(
      (k) => !allowed.includes(k) || params.getAll(k).length !== 1,
    )
  )
    return null;
  const url = new URL("https://api.themoviedb.org/3/");
  url.searchParams.set("language", "en-US");
  if (op === "details") {
    const id = params.get("id") ?? "";
    if (!/^[1-9]\d{0,8}$/.test(id)) return null;
    url.pathname += kind + "/" + id;
  } else if (op === "search") {
    const q = params.get("query")?.trim(),
      p = params.get("page") ?? "1";
    if (
      !q ||
      q.length > 150 ||
      /[\p{Cc}]/u.test(q) ||
      !/^\d{1,3}$/.test(p) ||
      Number(p) < 1 ||
      Number(p) > 500
    )
      return null;
    url.pathname += "search/" + kind;
    url.searchParams.set("query", q);
    url.searchParams.set("page", String(Number(p)));
    url.searchParams.set("include_adult", "false");
  } else return null;
  return { url, kind, op } as const;
}
export function createHandler(dep: Dependencies) {
  const cache = new Map<
    string,
    { until: number; data: Details | SearchPage }
  >();
  let windowEnd = 0,
    used = 0;
  let upstreamResume = 0;
  let inFlight = 0;
  return async (req: Request) => {
    const origin = req.headers.get("origin");
    const headers = new Headers({
      Vary: "Origin",
      "Cache-Control": "no-store",
    });
    const reply = (status: number, error: string) =>
      Response.json({ error }, { status, headers });
    if (origin && !origins.has(origin)) return reply(403, "Origin not allowed");
    if (origin) headers.set("Access-Control-Allow-Origin", origin);
    headers.set(
      "Access-Control-Allow-Headers",
      "authorization, apikey, x-client-info, content-type",
    );
    headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
    headers.set("Access-Control-Expose-Headers", "Retry-After");
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers });
    if (req.method !== "GET") return reply(405, "Method not allowed");
    const jwt = req.headers
      .get("authorization")
      ?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!jwt || jwt.length > 8192) return reply(401, "Session required");
    let access;
    try {
      access = await dep.authorize(jwt);
    } catch {
      return reply(503, "Authorization unavailable");
    }
    if (access !== 200)
      return reply(
        access,
        access === 403
          ? "Owner access required"
          : access === 401
            ? "Invalid session"
            : "Authorization unavailable",
      );
    if (req.url.length > 2500) return reply(400, "Request too long");
    const target = upstream(new URL(req.url).searchParams);
    if (!target) return reply(400, "Unsupported request");
    const token = dep.token();
    if (!token) return reply(503, "TMDB not configured");
    const now = Date.now(),
      key = target.url.href,
      cached = cache.get(key);
    if (cached && cached.until > now)
      return Response.json(cached.data, { headers });
    if (now < upstreamResume) {
      headers.set(
        "Retry-After",
        String(Math.ceil((upstreamResume - now) / 1000)),
      );
      return reply(429, "TMDB rate limit reached");
    }
    if (now >= windowEnd) {
      windowEnd = now + 60000;
      used = 0;
    }
    if (inFlight >= 4) {
      headers.set("Retry-After", "1");
      return reply(429, "Rate limit reached");
    }
    if (used >= 40) {
      headers.set("Retry-After", String(Math.ceil((windowEnd - now) / 1000)));
      return reply(429, "Rate limit reached");
    }
    used++;
    inFlight++;
    try {
      const res = await dep.fetch(target.url, {
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) void res.body?.cancel().catch(() => undefined);
      if (res.status === 429) {
        const received = Date.now();
        const delay = retryDelay(
          res.headers.get("retry-after"),
          received,
          3600,
        );
        upstreamResume = Math.max(upstreamResume, received + 1000 * delay);
        headers.set(
          "Retry-After",
          String(Math.ceil((upstreamResume - received) / 1000)),
        );
        return reply(429, "TMDB rate limit reached");
      }
      if (res.status === 404) return reply(404, "Title unavailable");
      if (!res.ok) return reply(502, "Catalog unavailable");
      const r = obj(await providerJson(res, 512 * 1024));
      let data: Details | SearchPage;
      if (target.op === "details") {
        data = details(r, target.kind);
        if (String(data.id) !== target.url.pathname.split("/").pop())
          throw Error("Unexpected ID");
      } else {
        if (
          !Array.isArray(r.results) ||
          r.results.length > 20 ||
          !number(r.page) ||
          number(r.total_pages) === null
        )
          throw Error("Invalid page");
        data = {
          page: Number(r.page),
          totalPages: Math.min(Number(r.total_pages), 500),
          results: r.results.map((item) => summary(item, target.kind)),
        };
      }
      if (cache.size >= 100) cache.delete(cache.keys().next().value!);
      cache.set(key, { data, until: now + 300000 });
      return Response.json(data, { headers });
    } catch (e) {
      return reply(
        e instanceof Error && ["TimeoutError", "AbortError"].includes(e.name)
          ? 504
          : 502,
        "Catalog unavailable",
      );
    } finally {
      inFlight--;
    }
  };
}
