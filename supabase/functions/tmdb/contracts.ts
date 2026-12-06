export type Kind = "movie" | "tv";
export type Summary = {
  kind: Kind;
  id: number;
  title: string;
  originalTitle: string | null;
  date: string | null;
  year: number | null;
  overview: string | null;
  poster: string | null;
  backdrop: string | null;
  genreIds: number[];
};
export type Season = {
  number: number;
  name: string | null;
  poster: string | null;
  episodeCount: number | null;
};
export type Details = Summary & {
  genres: { id: number; name: string }[];
  runtime: number | null;
  seasons: Season[];
};
export type SearchPage = {
  page: number;
  totalPages: number;
  results: Summary[];
};
export function imagePath(value: unknown): string | null {
  return typeof value === "string" &&
    /^\/[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(value)
    ? value
    : null;
}
