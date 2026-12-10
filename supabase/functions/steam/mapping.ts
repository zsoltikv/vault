import { details, record } from "../igdb/normalize.ts";
import { providerJson } from "../_shared/provider-json.ts";
import { retryDelay } from "../_shared/retry-after.ts";
import { twitchTokens, TwitchTokenRejected } from "../igdb/token.ts";
import type { GameDetails } from "../igdb/contracts.ts";
import {
  type PersistCooldown,
  SteamNotConfigured,
  SteamRateLimit,
} from "./client.ts";

const steamSource = 1;
const detailFields =
  "id,name,first_release_date,cover.image_id,summary,artworks.image_id,genres.name,platforms.name,external_games.external_game_source,external_games.uid";

const validId = (id: unknown): id is number =>
  typeof id === "number" &&
  Number.isSafeInteger(id) &&
  id > 0 &&
  id <= 999999999999999;

type Mapping =
  | { mapping: "matched"; igdb_id: number; metadata: GameDetails }
  | { mapping: "missing" | "ambiguous"; igdb_id: null; metadata: null };

export function createSteamMapper(
  credentials: () => {
    clientId?: string | undefined;
    secret?: string | undefined;
  },
  fetcher: typeof fetch,
  now = Date.now,
) {
  const tokens = twitchTokens(fetcher, now);
  let sourceUntil = 0;
  let retryAt = 0;
  let sent: number[] = [];
  async function query(
    path: "external_game_sources" | "external_games" | "games",
    body: string,
    limit: number,
    persistCooldown?: PersistCooldown,
  ) {
    if (retryAt > now())
      throw new SteamRateLimit(Math.ceil((retryAt - now()) / 1000));
    const { clientId, secret } = credentials();
    if (!clientId || !secret) throw new SteamNotConfigured();
    const token = await tokens
      .get(clientId, secret)
      .catch(async (error: unknown) => {
        if (error instanceof TwitchTokenRejected) {
          if (error.status === 429) {
            const delay = retryDelay(error.retryAfter, now());
            await persistCooldown?.(delay);
            throw new SteamRateLimit(delay);
          }
          if ([400, 401, 403].includes(error.status))
            throw new SteamNotConfigured();
        }
        throw error;
      });
    const started = now();
    if (retryAt > started)
      throw new SteamRateLimit(Math.ceil((retryAt - started) / 1000));
    sent = sent.filter((at) => started - at < 60000);
    if (sent.length >= 40)
      throw new SteamRateLimit(Math.ceil((sent[0]! + 60000 - started) / 1000));
    if (sent.filter((at) => started - at < 1000).length >= 4)
      throw new SteamRateLimit(1);
    sent.push(started);
    const response = await fetcher("https://api.igdb.com/v4/" + path, {
      method: "POST",
      headers: {
        "Client-ID": clientId,
        Authorization: "Bearer " + token,
        "Content-Type": "text/plain",
      },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      if (response.status === 401 || response.status === 403) {
        tokens.invalidate(token);
        throw new SteamNotConfigured();
      }
      if (response.status === 429) {
        const delay = retryDelay(response.headers.get("Retry-After"), now());
        retryAt = Math.max(retryAt, now() + delay * 1000);
        await persistCooldown?.(delay);
        throw new SteamRateLimit(delay);
      }
      throw new Error("IGDB unavailable");
    }
    const rows = await providerJson(response, 512 * 1024);
    if (!Array.isArray(rows) || rows.length > limit)
      throw new Error("Invalid IGDB response");
    return (rows as unknown[]).map(record);
  }

  return async (
    appIds: readonly number[],
    persistCooldown?: PersistCooldown,
  ): Promise<Map<number, Mapping>> => {
    if (
      !appIds.length ||
      appIds.length > 10 ||
      appIds.some((id) => !validId(id) || id > 4294967295)
    )
      throw new Error("Invalid AppIDs");
    if (sourceUntil <= now()) {
      const [source] = await query(
        "external_game_sources",
        `fields id,name; where id = ${steamSource}; limit 2;`,
        1,
        persistCooldown,
      );
      if (source?.id !== steamSource || source.name !== "Steam")
        throw new Error("Unexpected IGDB source");
      sourceUntil = now() + 3600000;
    }
    const matches = new Map(
      appIds.map((id) => [String(id), new Set<number>()]),
    );
    const external = await query(
      "external_games",
      `fields uid,external_game_source,game; where external_game_source = ${steamSource} & uid = (${appIds.map((id) => '"' + id + '"').join(",")}); limit 500;`,
      499, // An exactly full result might be truncated; do not infer missing/unique matches.
      persistCooldown,
    );
    for (const row of external) {
      const match =
        typeof row.uid === "string" ? matches.get(row.uid) : undefined;
      if (
        row.external_game_source !== steamSource ||
        !match ||
        !validId(row.game)
      )
        throw new Error("Invalid IGDB match");
      match.add(row.game);
    }

    const unique = new Set<number>();
    for (const ids of matches.values()) {
      if (ids.size === 1) unique.add([...ids][0]!);
    }
    const catalog = new Map<number, GameDetails>();
    if (unique.size) {
      const rows = await query(
        "games",
        `fields ${detailFields}; where id = (${[...unique].join(",")}); limit ${unique.size + 1};`,
        unique.size,
        persistCooldown,
      );
      for (const row of rows) {
        const game = details(row);
        if (!unique.has(game.id) || catalog.has(game.id))
          throw new Error("Unexpected IGDB game");
        catalog.set(game.id, game);
      }
      if (catalog.size !== unique.size)
        throw new Error("Incomplete IGDB details");
    }

    const result = new Map<number, Mapping>();
    for (const [appId, ids] of matches) {
      if (ids.size !== 1) {
        result.set(Number(appId), {
          mapping: ids.size ? "ambiguous" : "missing",
          igdb_id: null,
          metadata: null,
        });
      } else {
        const id = [...ids][0]!;
        result.set(Number(appId), {
          mapping: "matched",
          igdb_id: id,
          metadata: catalog.get(id)!,
        });
      }
    }
    return result;
  };
}
