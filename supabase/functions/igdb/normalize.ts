import type { GameDetails, GameRelease, GameSummary } from "./contracts.ts";

export function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

const array = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];
const label = (value: unknown, max: number) =>
  typeof value === "string"
    ? value.replaceAll("\u0000", "").trim().slice(0, max) || null
    : null;
const id = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const image = (value: unknown) => {
  const imageId = record(value).image_id;
  return typeof imageId === "string" && /^[a-zA-Z0-9_]{1,64}$/.test(imageId)
    ? imageId
    : null;
};

export function summary(value: unknown): GameSummary {
  const row = record(value);
  const title = label(row.name, 300);
  if (!id(row.id) || !title) throw new Error("Invalid game");
  const seconds = row.first_release_date;
  const releasedAt =
    typeof seconds === "number" &&
    Number.isInteger(seconds) &&
    seconds >= -62135596800 &&
    seconds <= 253402300799
      ? new Date(seconds * 1000).toISOString().slice(0, 10)
      : null;
  return { id: row.id, title, releasedAt, cover: image(row.cover) };
}

export function details(
  value: unknown,
  release?: GameRelease | null,
): GameDetails {
  const row = record(value);
  const base = summary(row);
  const names = (value: unknown) => [
    ...new Set(
      array(value)
        .slice(0, 64)
        .map((item) => label(record(item).name, 120))
        .filter((name) => name !== null),
    ),
  ];
  const externalGames = new Map<string, GameDetails["externalGames"][number]>();
  for (const item of array(row.external_games).slice(0, 256)) {
    const { external_game_source: sourceId, uid } = record(item);
    if (
      id(sourceId) &&
      typeof uid === "string" &&
      uid.length <= 160 &&
      uid.trim() === uid &&
      uid.length &&
      !/[\p{Cc}]/u.test(uid)
    ) {
      externalGames.set(`${sourceId}:${uid}`, { sourceId, uid });
    }
  }
  return {
    ...base,
    ...(release !== undefined && {
      release,
      releasedAt: release?.precision === "day" ? release.value : null,
    }),
    overview: label(row.summary, 8000),
    artwork:
      array(row.artworks)
        .slice(0, 32)
        .map(image)
        .find((item) => item !== null) ?? null,
    genres: names(row.genres),
    platforms: names(row.platforms),
    externalGames: [...externalGames.values()],
  };
}
