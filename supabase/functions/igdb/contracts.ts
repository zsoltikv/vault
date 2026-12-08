export interface ExternalGame {
  sourceId: number;
  uid: string;
}

export interface GameSummary {
  id: number;
  title: string;
  releasedAt: string | null;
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

export function gameImageUrl(id: string | null, size: "cover_big" | "720p") {
  return id && /^[a-zA-Z0-9_]{1,64}$/.test(id)
    ? `https://images.igdb.com/igdb/image/upload/t_${size}/${id}.jpg`
    : null;
}
