import { setTimeout as delay } from "node:timers/promises";
import { twitchTokens } from "../../supabase/functions/igdb/token.ts";
import { igdbPost } from "../../supabase/functions/igdb/request.ts";
import { providerJson } from "../../supabase/functions/_shared/provider-json.ts";
import { record } from "../../supabase/functions/igdb/normalize.ts";
import { fetchReleaseDates } from "../../supabase/functions/igdb/release-dates.ts";
import { freeze } from "./batch.ts";

// No search, caller-supplied queries, or arbitrary game IDs.
export const pilotIds = Object.freeze([1942, 1020, 7346]);

export function pilotReader(
  clientId: string,
  secret: string,
  fetcher: typeof fetch,
  report: (path: string, status: number) => void,
) {
  if (
    !clientId ||
    !secret ||
    pilotIds.length > 10 ||
    new Set(pilotIds).size !== pilotIds.length
  )
    throw new Error("invalid-pilot");
  const tokens = twitchTokens(fetcher, Date.now);
  let next = 0;
  let busy = false;
  return async (gameId: number) => {
    if (busy || !pilotIds.includes(gameId)) throw new Error("outside-pilot");
    busy = true;
    try {
      const token = await tokens.get(clientId, secret);
      async function query(
        path: "games" | "release_dates",
        body: string,
        limit: number,
      ) {
        // One serial stream, under both catalog dispatch limits; never auto-retry.
        if (next > Date.now()) await delay(next - Date.now());
        next = Date.now() + 1600;
        const response = await igdbPost(fetcher, clientId, token, path, body);
        report(path, response.status);
        if (!response.ok) {
          await response.body?.cancel();
          throw new Error("igdb-unavailable");
        }
        const data = await providerJson(response, 512 * 1024);
        if (!Array.isArray(data) || data.length > limit)
          throw new Error("invalid-response");
        return data.map(record);
      }
      const observedAt = Date.now();
      const [game] = await query(
        "games",
        `fields id,release_dates; where id = ${gameId}; limit 1;`,
        1,
      );
      if (game?.id !== gameId || !Array.isArray(game.release_dates))
        throw new Error("incomplete");
      const references = game.release_dates;
      const rows = await fetchReleaseDates(gameId, references, (body, limit) =>
        query("release_dates", body, limit),
      );
      return freeze({
        source: "igdb",
        gameId,
        observedAt,
        status: "complete",
        references,
        rows,
      });
    } finally {
      busy = false;
    }
  };
}
