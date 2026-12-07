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
