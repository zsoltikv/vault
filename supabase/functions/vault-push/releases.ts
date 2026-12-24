import { observeReleases } from "../_shared/release-monitor.ts";
import { providerJson } from "../_shared/provider-json.ts";
import { retryDelay } from "../_shared/retry-after.ts";
import { record } from "../igdb/normalize.ts";
import { igdbPost } from "../igdb/request.ts";
import { fetchReleaseDates } from "../igdb/release-dates.ts";
import { twitchTokens, TwitchTokenRejected } from "../igdb/token.ts";
import type { GameRelease } from "../igdb/contracts.ts";

export type Job = {
  ticket: string;
  game: number;
  app: number | null;
  title: string | null;
  platform: number;
  fact: GameRelease | null;
  previousAt: number | null;
  at: number;
};
class Limited extends Error {
  delay = 600;
}
function reject(reason: string): never {
  throw new Error(reason);
}
const label = (s: unknown) =>
  typeof s === "string" ? s.normalize("NFC").trim().toLowerCase() : "";
const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
function matchesStore(raw: unknown, job: Job, day: string) {
  const result = record(record(raw)[String(job.app)]);
  const app = record(result.data);
  const date = record(app.release_date);
  const [y, m, d] = day.split("-").map(Number);
  const month = months[m! - 1];
  return (
    result.success === true &&
    app.type === "game" &&
    app.steam_appid === job.app &&
    label(app.name) === label(job.title) &&
    record(app.platforms).windows === true &&
    date.coming_soon === true &&
    typeof date.date === "string" &&
    [d + " " + month + ", " + y, month + " " + d + ", " + y].includes(
      String(date.date),
    )
  );
}

// One server-controlled target per lease. The Steam Store endpoint is optional;
// no store permission, generic PC data or a coarse/ambiguous date means no write.
export function releaseReader(
  fetcher: typeof fetch,
  credentials: () => {
    clientId?: string | undefined;
    secret?: string | undefined;
    store: boolean;
  },
) {
  const tokens = twitchTokens(fetcher, Date.now);
  return async (job: Job) => {
    try {
      const { game, app, platform, title, at, fact } = job;
      if (!title || !Number.isSafeInteger(game) || game < 1)
        return { reason: "identity" };
      const { clientId, secret, store } = credentials();
      if (
        app !== null &&
        (!store || !Number.isSafeInteger(app) || app < 1 || platform !== 6)
      )
        return { reason: "store" };
      if (!clientId || !secret) return { reason: "provider" };
      const token = await tokens.get(clientId, secret);
      async function json(response: Response) {
        if (!response.ok) {
          await response.body?.cancel();
          if (response.status === 401) tokens.invalidate(token);
          if (response.status === 429)
            throw Object.assign(new Limited(), {
              delay: retryDelay(
                response.headers.get("retry-after"),
                Date.now(),
                86400,
              ),
            });
          reject("provider");
        }
        return providerJson(response, 512 * 1024);
      }
      let sent = false;
      async function query(
        path: "games" | "release_dates" | "external_games",
        body: string,
        limit: number,
      ) {
        if (sent) await new Promise((resolve) => setTimeout(resolve, 350));
        sent = true;
        const data = await json(
          await igdbPost(fetcher, clientId!, token, path, body),
        );
        if (!Array.isArray(data) || data.length > limit) reject("incomplete");
        return data.map(record);
      }
      const [info] = await query(
        "games",
        `fields id,name,version_parent,version_title,release_dates,external_games.external_game_source,external_games.uid; where id = ${game}; limit 1;`,
        1,
      );
      if (
        info?.id !== game ||
        !label(title) ||
        label(info.name) !== label(title)
      )
        reject("edition");
      // Never promote a parent game's date to an edition, or vice versa.
      if (
        (info.version_parent !== undefined ||
          info.version_title !== undefined) &&
        (!Number.isSafeInteger(info.version_parent) ||
          !label(info.version_title) ||
          !label(title).includes(label(info.version_title)))
      )
        reject("edition");
      if (app !== null) {
        const links = Array.isArray(info.external_games)
          ? info.external_games
              .map(record)
              .filter((x) => x.external_game_source === 1)
          : [];
        if (links.length !== 1 || links[0]?.uid !== String(app))
          reject("edition");
        // Recheck the reverse mapping; the last library sync may be stale.
        const reverse = await query(
          "external_games",
          `fields external_game_source,uid,game; where external_game_source = 1 & uid = "${app}"; limit 2;`,
          2,
        );
        if (
          reverse.length !== 1 ||
          reverse[0]?.game !== game ||
          reverse[0].external_game_source !== 1 ||
          reverse[0].uid !== String(app)
        )
          reject("edition");
      }
      const rows = await fetchReleaseDates(
        game,
        info.release_dates,
        (body, limit) => query("release_dates", body, limit),
        true,
      );
      // The reference table is authoritative, not the deprecated region enum.
      const regions = new Map<number, string>();
      for (const row of rows) {
        const region = record(row.release_region);
        const name = label(region.region);
        if (
          typeof region.id !== "number" ||
          !name ||
          (regions.has(region.id) && regions.get(region.id) !== name)
        )
          reject("incomplete");
        regions.set(region.id, name);
        row.release_region = region.id;
        // Never confirm a target date when its release status is absent.
        if (
          row.platform === platform &&
          ["europe", "worldwide"].includes(name) &&
          !label(record(row.status).name)
        )
          reject("incomplete");
        if (
          row.platform === platform &&
          ["europe", "worldwide"].includes(name) &&
          row.status !== undefined &&
          !["full release", "released", "normal"].includes(
            label(record(row.status).name),
          )
        )
          reject("edition");
      }
      const input = {
        source: "igdb",
        gameId: game,
        observedAt: at,
        status: "complete",
        references: info.release_dates,
        rows,
      } as const;
      const full = observeReleases(null, input);
      if (!full.ok) reject("incomplete");
      const relevant = full.state.records.filter(
        (x) => x.platformId === platform,
      );
      if (relevant.some((x) => x.regionId === null)) reject("incomplete");
      const candidates = relevant.filter((x) =>
        ["europe", "worldwide"].includes(regions.get(x.regionId!) ?? ""),
      );
      const selected =
        candidates.find((x) => regions.get(x.regionId!) === "europe") ??
        candidates[0];
      if (
        !selected ||
        selected.precision !== "day" ||
        candidates.some(
          (x) => x.precision !== "day" || x.value !== selected.value,
        ) ||
        candidates.filter(
          (x) => regions.get(x.regionId!) === regions.get(selected.regionId!),
        ).length !== 1
      )
        reject("conflict");
      if (
        fact &&
        (fact.sourceId !== selected.sourceId ||
          fact.regionId !== selected.regionId ||
          fact.platformId !== platform)
      )
        reject("conflict");
      if (app !== null) {
        const response = await fetcher(
          `https://store.steampowered.com/api/appdetails?appids=${app}&cc=hu&l=english`,
          { redirect: "error", signal: AbortSignal.timeout(6000) },
        );
        if (!matchesStore(await json(response), job, selected.value!))
          reject("store");
      }
      if (fact && !Number.isSafeInteger(job.previousAt)) reject("conflict");
      const result = observeReleases(
        fact
          ? {
              source: "igdb",
              gameId: game,
              observedAt: job.previousAt!,
              records: [fact],
              events: [],
            }
          : null,
        {
          ...input,
          references: [selected.sourceId],
          rows: rows.filter((r) => r.id === selected.sourceId),
        },
      );
      if (!result.ok || result.changes.length > 1) reject("conflict");
      return {
        title,
        app,
        at,
        region: regions.get(selected.regionId!),
        fact: selected,
        event: result.changes[0],
      };
    } catch (error) {
      if (error instanceof Limited)
        return { reason: "limited", delay: error.delay };
      if (error instanceof TwitchTokenRejected && error.status === 429)
        return {
          reason: "limited",
          delay: retryDelay(error.retryAfter, Date.now(), 86400),
        };
      const message = error instanceof Error ? error.message : "";
      return {
        reason: ["edition", "store", "conflict", "provider"].includes(message)
          ? message
          : "incomplete",
      };
    }
  };
}
