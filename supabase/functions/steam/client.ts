import { providerJson } from "../igdb/provider-json.ts";
import {
  SteamAchievementsUnsupported,
  exactDecimal,
  SteamDataUnavailable,
  steamReaders,
} from "./normalize.ts";

const endpoints = {
  statValues: ["ISteamUserStats/GetUserStatsForGame/v2/", "steamid", 300],
  statDefinitions: ["ISteamUserStats/GetSchemaForGame/v2/", null, 3600],
  profile: ["ISteamUser/GetPlayerSummaries/v2/", "steamids", 300],
  library: ["IPlayerService/GetOwnedGames/v1/", "steamid", 300],
  recent: ["IPlayerService/GetRecentlyPlayedGames/v1/", "steamid", 60],
  achievements: ["ISteamUserStats/GetPlayerAchievements/v1/", "steamid", 300],
  schema: ["ISteamUserStats/GetSchemaForGame/v2/", null, 3600],
  rarity: [
    "ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/",
    null,
    3600,
  ],
  stats: ["ISteamUserStats/GetUserStatsForGame/v2/", "steamid", 300],
} as const;

type Operation = keyof typeof endpoints;
type Data = ReturnType<(typeof steamReaders)[Operation]>;
type Target =
  | { op: "profile" | "library" | "recent" }
  | {
      op:
        | "achievements"
        | "schema"
        | "rarity"
        | "stats"
        | "statValues"
        | "statDefinitions";
      appId: number;
    };

export function steamTarget(params: URLSearchParams): Target | null {
  const op = params.get("op");
  if (params.getAll("op").length !== 1) return null;
  switch (op) {
    case "profile":
    case "library":
    case "recent":
      return params.size === 1 ? { op } : null;
    case "achievements":
    case "schema":
    case "rarity":
    case "stats": {
      const id = params.get("appId") ?? "";
      const appId = Number(id);
      return params.size === 2 &&
        /^[1-9]\d{0,9}$/.test(id) &&
        appId <= 4294967295
        ? { op, appId }
        : null;
    }
    default:
      return null;
  }
}

export class SteamRateLimit extends Error {
  constructor(readonly retryAfter: number) {
    super("Steam rate limit reached");
  }
}

export class SteamNotConfigured extends Error {}

export class SteamRequestFailed extends Error {
  constructor(readonly timedOut: boolean) {
    super(timedOut ? "Steam request timed out" : "Steam service unavailable");
  }
}

type Dependencies = {
  credentials: () => {
    apiKey?: string | undefined;
    steamId64?: string | undefined;
  };
  fetch: typeof fetch;
  now?: () => number;
};

export function steamCredentials(credentials: Dependencies["credentials"]) {
  const { apiKey, steamId64 } = credentials();
  if (
    !apiKey ||
    !/^[a-f0-9]{32}$/i.test(apiKey) ||
    !steamId64 ||
    !/^[1-9]\d{16}$/.test(steamId64)
  )
    throw new SteamNotConfigured();
  return { apiKey, steamId64 };
}

// Keep the original JSON numeric lexeme; converting through Number rounds it.
function exactStatJson(json: string): unknown {
  return JSON.parse(
    json,
    (key: string, value: unknown, context?: { source: string }) => {
      if (key !== "value" || typeof value !== "number") return value;
      if (!context?.source) throw new Error("Exact numbers unavailable");
      return { [exactDecimal]: context.source };
    },
  ) as unknown;
}

const cacheBudget = 2 * 1024 * 1024; // JSON characters per warm worker.
const maxResponseBytes = 4 * 1024 * 1024;

function retryDelay(value: string | null, now: number) {
  const delay =
    value && /^\d+$/.test(value)
      ? Number(value)
      : (Date.parse(value ?? "") - now) / 1000;
  return Number.isNaN(delay)
    ? 60
    : Math.min(3600, Math.max(1, Math.ceil(delay)));
}

// A client is scoped to the one configured account for the worker lifetime.
export function createSteamClient(dep: Dependencies) {
  const now = dep.now ?? Date.now;
  const cache = new Map<string, { until: number; data: Data; size: number }>();
  const pending = new Map<string, Promise<Data>>();
  let cacheSize = 0;
  let dispatched: number[] = [];
  let resume = 0;

  async function load(target: Target, apiKey: string, steamId64: string) {
    const [path, accountParam] = endpoints[target.op];
    const url = new URL(path, "https://api.steampowered.com/");
    if (accountParam) url.searchParams.set(accountParam, steamId64);
    if ("appId" in target)
      url.searchParams.set(
        target.op === "rarity" ? "gameid" : "appid",
        String(target.appId),
      );
    if (target.op === "library") {
      url.searchParams.set("include_appinfo", "1");
      url.searchParams.set("include_played_free_games", "1");
    }
    if (target.op === "schema" || target.op === "statDefinitions")
      url.searchParams.set("l", "english");

    const headers = new Headers({ Accept: "application/json" });
    if (target.op !== "rarity") headers.set("x-webapi-key", apiKey);
    const response = await dep.fetch(url, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) {
      if (
        (target.op === "achievements" || target.op === "statValues") &&
        response.status === 400
      ) {
        try {
          const body = await providerJson(response, maxResponseBytes);
          steamReaders[target.op](body, steamId64, target.appId);
        } catch (error) {
          if (
            error instanceof SteamAchievementsUnsupported ||
            (error instanceof Error &&
              ["TimeoutError", "AbortError"].includes(error.name))
          )
            throw error;
        }
        throw new SteamDataUnavailable();
      }
      void response.body?.cancel().catch(() => undefined);
      if (response.status === 429) {
        const received = now();
        resume = Math.max(
          resume,
          received +
            retryDelay(response.headers.get("retry-after"), received) * 1000,
        );
        throw new SteamRateLimit(Math.ceil((resume - received) / 1000));
      }
      if (
        response.status === 404 ||
        (accountParam && response.status === 403) ||
        (target.op === "stats" && response.status === 400)
      )
        throw new SteamDataUnavailable();
      throw new Error("Steam request failed");
    }

    return steamReaders[target.op](
      await providerJson(
        response,
        maxResponseBytes,
        target.op === "statValues" ? exactStatJson : undefined,
      ),
      steamId64,
      "appId" in target ? target.appId : undefined,
    );
  }

  function read<T extends Target>(
    target: T,
    refresh?: boolean | { lease: string },
  ): Promise<ReturnType<(typeof steamReaders)[T["op"]]>>;
  async function read(
    target: Target,
    refresh: boolean | { lease: string } = false,
  ): Promise<Data> {
    const { apiKey, steamId64 } = steamCredentials(dep.credentials);

    const started = now();
    const cacheKey =
      "appId" in target ? `${target.op}:${target.appId}` : target.op;
    const cached = cache.get(cacheKey);
    if (!refresh && cached && cached.until > started) return cached.data;
    if (cached) {
      cache.delete(cacheKey);
      cacheSize -= cached.size;
    }
    // Persistence must not reuse a read-only request dispatched before its lease.
    const scope = typeof refresh === "object" ? refresh.lease : "shared";
    const flightKey = refresh ? `fresh:${scope}:${cacheKey}` : cacheKey;
    const active = pending.get(flightKey);
    if (active) return active;
    if (resume > started)
      throw new SteamRateLimit(Math.ceil((resume - started) / 1000));
    if (pending.size >= 4) throw new SteamRateLimit(1);
    dispatched = dispatched.filter((at) => started - at < 60000);
    if (dispatched.length >= 30)
      throw new SteamRateLimit(
        Math.ceil((dispatched[0]! + 60000 - started) / 1000),
      );
    dispatched.push(started);

    const request = load(target, apiKey, steamId64)
      .then((data) => {
        const json = JSON.stringify(data);
        if (
          json.toLowerCase().includes(apiKey.toLowerCase()) ||
          json.includes(steamId64)
        )
          throw new Error("Unexpected sensitive Steam data");
        const size = json.length;
        if (size <= cacheBudget) {
          const until = started + endpoints[target.op][2] * 1000;
          const current = cache.get(cacheKey);
          if (current && current.until > until) return data;
          if (current) {
            cache.delete(cacheKey);
            cacheSize -= current.size;
          }
          while (cache.size >= 32 || cacheSize + size > cacheBudget) {
            const oldest = cache.entries().next().value!;
            cache.delete(oldest[0]);
            cacheSize -= oldest[1].size;
          }
          cache.set(cacheKey, {
            data,
            size,
            until,
          });
          cacheSize += size;
        }
        return data;
      })
      .catch((cause: unknown) => {
        if (
          cause instanceof SteamRateLimit ||
          cause instanceof SteamDataUnavailable
        )
          throw cause;
        throw new SteamRequestFailed(
          cause instanceof Error &&
            ["TimeoutError", "AbortError"].includes(cause.name),
        );
      })
      .finally(() => pending.delete(flightKey));
    pending.set(flightKey, request);
    return request;
  }

  return { read };
}
