import { IgdbError, type GameSummary } from "../../services/igdb";

export function rankGamePage(
  games: readonly GameSummary[],
  query: string,
): GameSummary[] {
  const titleKey = (title: string) =>
    title.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
  const key = titleKey(query);
  const exact: GameSummary[] = [];
  const others: GameSummary[] = [];
  for (const game of games) {
    (titleKey(game.title) === key ? exact : others).push(game);
  }
  return [...exact, ...others];
}

export function gameSearchError(error: unknown): string {
  if (error instanceof IgdbError) {
    switch (error.status) {
      case 400:
        return "Use up to 120 characters without double quotes, semicolons or backslashes.";
      case 401:
        return "Your session has expired. Sign in again to search for games.";
      case 403:
        return "Owner authorization is required to search for games.";
      case 429:
        return error.retryAfter
          ? `IGDB rate limit reached. Try again in ${error.retryAfter}s.`
          : "IGDB rate limit reached. Please wait a moment before trying again.";
    }
  }
  return "Game search is temporarily unavailable. Try again later.";
}
