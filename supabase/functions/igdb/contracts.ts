export interface ExternalGame {
  sourceId: number;
  uid: string;
}

export type GameRelease = (
  | { precision: "year" | "quarter" | "month" | "day"; value: string }
  | { precision: "tbd"; value: null }
) & { sourceId: number; platformId: number | null; regionId: number | null };

export interface GameSummary {
  id: number;
  title: string;
  releasedAt: string | null;
  release?: GameRelease | null;
  cover: string | null;
}

export interface GameDetails extends GameSummary {
  overview: string | null;
  artwork: string | null;
  genres: string[];
  platforms: string[];
  externalGames: ExternalGame[];
}

export interface GameSearchPage {
  page: number;
  hasMore: boolean;
  results: GameSummary[];
}

type GameImageSize =
  | "cover_small"
  | "cover_small_2x"
  | "cover_big"
  | "cover_big_2x"
  | "720p"
  | "1080p";

const gameImageSizes: ReadonlySet<unknown> = new Set<GameImageSize>([
  "cover_small",
  "cover_small_2x",
  "cover_big",
  "cover_big_2x",
  "720p",
  "1080p",
]);

export function isGameImageId(id: unknown): id is string {
  return typeof id === "string" && /^[a-zA-Z0-9_]{1,64}$/.test(id);
}

export function gameImageUrl(id: unknown, size: GameImageSize) {
  return isGameImageId(id) && gameImageSizes.has(size)
    ? `https://images.igdb.com/igdb/image/upload/t_${size}/${id}.jpg`
    : null;
}
