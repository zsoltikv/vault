import { compareCollectionTitles } from "../archive/collectionTitle";
import type { loadSteamCollection } from "../../services/steam";
import type { SteamLibraryRow, SteamStatus } from "../../services/steamRows";

export type SteamShelfData = Awaited<ReturnType<typeof loadSteamCollection>>;
export const steamSorts = [
  "Title",
  "Playtime",
  "Last played",
  "Achievement completion",
] as const;
export type SteamSort = (typeof steamSorts)[number];

function knownTitle(
  game: SteamLibraryRow,
  metadata: SteamShelfData["metadata"],
) {
  return (
    game.title ??
    (game.igdb_id === null ? undefined : metadata.get(game.igdb_id)?.title)
  );
}

export function steamTitle(
  game: SteamLibraryRow,
  metadata: SteamShelfData["metadata"],
) {
  return knownTitle(game, metadata) ?? "Untitled Steam game";
}

function descending(a: number | null, b: number | null) {
  if (a === null) return b === null ? 0 : 1;
  return b === null ? -1 : b - a;
}

export function steamShelf(
  data: SteamShelfData,
  query: string,
  filter: SteamStatus | "All",
  sort: SteamSort,
) {
  const text = query.trim().toLocaleLowerCase("en");
  const summaries = new Map(
    data.achievements?.map((row) => [row.app_id, row.completion_percent]),
  );
  const title = (row: SteamLibraryRow) => steamTitle(row, data.metadata);
  const sortTitle = (row: SteamLibraryRow) =>
    knownTitle(row, data.metadata) ?? "Steam App " + row.app_id;
  return data.library
    .filter(
      (row) =>
        (filter === "All" || row.status === filter) &&
        (title(row).toLocaleLowerCase("en").includes(text) ||
          sortTitle(row).toLocaleLowerCase("en").includes(text) ||
          String(row.app_id).includes(text) ||
          (row.igdb_id !== null &&
            data.metadata
              .get(row.igdb_id)
              ?.title.toLocaleLowerCase("en")
              .includes(text))),
    )
    .sort((a, b) => {
      let order = 0;
      switch (sort) {
        case "Playtime":
          order = descending(a.total_minutes, b.total_minutes);
          break;
        case "Last played":
          order = descending(
            a.last_played_at === null ? null : Date.parse(a.last_played_at),
            b.last_played_at === null ? null : Date.parse(b.last_played_at),
          );
          break;
        case "Achievement completion":
          order = descending(
            summaries.get(a.app_id) ?? null,
            summaries.get(b.app_id) ?? null,
          );
          break;
      }
      return (
        order ||
        compareCollectionTitles(title(a), title(b)) ||
        a.app_id - b.app_id
      );
    });
}
