import { gameReleaseSortKey } from "./gameRelease";
import { compareCollectionTitles } from "./collectionTitle";
import type { GameDetails } from "../../services/igdb";
import type { Entry } from "../../services/database";
import type { TmdbMetadataRow } from "../../services/collection";

export function selectDashboardBackdrop(
  entries: Entry[],
  metadata: TmdbMetadataRow[],
): TmdbMetadataRow | null {
  const metadataByEntry = new Map(
    metadata.map((item) => [item.entry_id, item]),
  );
  const candidates = entries
    .filter((entry) => entry.kind !== "game")
    .slice()
    .sort((a, b) => {
      const watchingPriority =
        Number(b.kind === "tv" && b.status === "Watching") -
        Number(a.kind === "tv" && a.status === "Watching");
      return watchingPriority || b.added_at.localeCompare(a.added_at);
    });

  for (const entry of candidates) {
    const item = metadataByEntry.get(entry.id);
    if (item?.backdrop_path) return item;
  }
  return null;
}

export function sortManualGames(
  entries: Entry[],
  sort: string,
  metadata: ReadonlyMap<string, GameDetails | undefined>,
) {
  // Stable sorts keep the query's added_at / entry ID order for ties.
  if (sort === "Title")
    entries.sort((a, b) => compareCollectionTitles(a.title, b.title));
  if (sort === "Release date") {
    entries.sort((a, b) =>
      gameReleaseSortKey(metadata.get(b.id)).localeCompare(
        gameReleaseSortKey(metadata.get(a.id)),
      ),
    );
  }
}
