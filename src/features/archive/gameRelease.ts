import type { GameSummary } from "../../services/igdb";

type ReleaseFields = Pick<GameSummary, "release" | "releasedAt">;

export function gameReleaseYear(game?: ReleaseFields | null) {
  if (game?.release) return game.release.value?.slice(0, 4);
  // A legacy timestamp can supply a year, but never a verified day.
  return game?.releasedAt?.match(/^[0-9]{4}(?=-)/)?.[0];
}

export function gameReleaseSortKey(game?: ReleaseFields) {
  const release = game?.release;
  if (!release || release.precision === "tbd")
    return gameReleaseYear(game) ?? "";
  if (release.precision === "quarter") {
    const month = (Number(release.value.at(-1)) - 1) * 3 + 1;
    return `${release.value.slice(0, 4)}-${String(month).padStart(2, "0")}`;
  }
  return release.value;
}

export function formatGameRelease(game: ReleaseFields) {
  const release = game.release;
  if (!release || release.precision === "tbd")
    return gameReleaseYear(game) ?? "TBA";
  if (release.precision === "year") return release.value;
  if (release.precision === "quarter")
    return `${release.value.slice(5)} ${release.value.slice(0, 4)}`;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    ...(release.precision === "day" && { day: "numeric" }),
  }).format(new Date(release.value));
}
