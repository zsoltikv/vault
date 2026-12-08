import type {
  ExternalIdentifierRow,
  Season as ProgressSeason,
} from "../../services/collection";
import type { Entry } from "../../services/database";
import {
  CatalogError,
  type SearchPage,
  type Kind,
  type Season as CatalogSeason,
} from "../../services/tmdb";

export type SearchCategory = "all" | Kind | "game";

export function findArchiveMatch(
  entries: Entry[],
  externalMappings: ExternalIdentifierRow[],
  kind: Kind,
  tmdbId: number,
): Entry | null {
  const externalId = String(tmdbId);
  const byPrimary = entries.find(
    (e) =>
      e.kind === kind &&
      e.primary_provider === "tmdb" &&
      e.primary_external_id === externalId,
  );
  if (byPrimary) return byPrimary;

  const mapping = externalMappings.find(
    (m) =>
      m.kind === kind && m.provider === "tmdb" && m.external_id === externalId,
  );
  if (!mapping) return null;
  return (
    entries.find((e) => e.id === mapping.entry_id && e.kind === kind) ?? null
  );
}

export function catalogErrorMessage(error: unknown): string {
  if (error instanceof CatalogError) {
    switch (error.code) {
      case "duplicate":
        return "This title is already in your archive.";
      case "limited":
        return error.retryAfter
          ? `TMDB rate limit reached. Try again in ${error.retryAfter}s.`
          : "TMDB rate limit reached. Please wait a moment before trying again.";
      case "session":
        return "Your session has expired. Sign in again to access the TMDB catalog.";
      case "denied":
        return "Owner authorization is required to access the TMDB catalog.";
      case "configuration":
        return "TMDB catalog is not configured in this environment.";
      case "unavailable":
      default:
        return "TMDB catalog is temporarily unavailable. Try again later.";
    }
  }
  return "TMDB catalog is temporarily unavailable. Try again later.";
}

export function mutationErrorMessage(error: unknown): string {
  if (error instanceof CatalogError) {
    return catalogErrorMessage(error);
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "23505"
  ) {
    return "This title is already in your archive.";
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    (error as { status?: unknown }).status === 401
  ) {
    return "Your session has expired. Sign in again to update your archive.";
  }
  return "Unable to update your archive right now. Try again.";
}

export function mergeSearchPages(
  movies: SearchPage | null,
  shows: SearchPage | null,
  page: number,
): SearchPage {
  const movieResults = movies?.results ?? [];
  const showResults = shows?.results ?? [];
  const results = [];
  const maxLen = Math.max(movieResults.length, showResults.length);
  for (let i = 0; i < maxLen; i++) {
    const m = movieResults[i];
    if (m) results.push(m);
    const s = showResults[i];
    if (s) results.push(s);
  }
  const totalPages = Math.max(movies?.totalPages ?? 0, shows?.totalPages ?? 0);
  return {
    page,
    totalPages,
    results,
  };
}

export function summarizeSeasonProgress(
  catalogSeasons: CatalogSeason[],
  progressRows: ProgressSeason[],
) {
  const watchedSet = new Set(
    progressRows.filter((r) => r.watched).map((r) => r.season_number),
  );
  const regular = catalogSeasons.filter((s) => s.number > 0);
  const specials = catalogSeasons.filter((s) => s.number === 0);
  const regularWatched = regular.filter((s) => watchedSet.has(s.number)).length;
  const specialsWatched = specials.filter((s) =>
    watchedSet.has(s.number),
  ).length;
  return {
    regular,
    specials,
    regularWatched,
    regularTotal: regular.length,
    specialsWatched,
    specialsTotal: specials.length,
    watchedSet,
  };
}
