import { useEffect, useState } from "react";
import {
  gameDetails,
  IgdbError,
  type GameDetails,
  type GameSummary,
} from "../../services/igdb";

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

export function isDuplicateGame(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  );
}

export function gameMutationError(error: unknown) {
  if (isDuplicateGame(error))
    return "This game is already in Xbox / PlayStation.";
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "PGRST116"
  )
    return "This title has changed. Reload the archive before editing it again.";
  if (typeof error === "object" && error !== null && "status" in error) {
    if (error.status === 401)
      return "Your session has expired. Sign in again to manage Xbox / PlayStation.";
    if (error.status === 403)
      return "Owner authorization is required to manage Xbox / PlayStation.";
  }
  if (error instanceof IgdbError)
    return "Could not save IGDB metadata. No game was added. Try again.";
  return "Could not confirm the change to Xbox / PlayStation. Try again.";
}

type DetailOutcome =
  | { kind: "ready"; details: GameDetails }
  | { kind: "unavailable" | "error"; message: string };

export function useGameDetails(id: number | null) {
  const [result, setResult] = useState<{
    id: number;
    outcome: DetailOutcome;
  } | null>(null);

  useEffect(() => {
    if (id === null) return;
    const requestedId = id;
    const controller = new AbortController();
    function settle(outcome: DetailOutcome) {
      if (!controller.signal.aborted) setResult({ id: requestedId, outcome });
    }

    gameDetails(id, controller.signal).then(
      (details) => {
        if (details.id === id) settle({ kind: "ready", details });
        else
          settle({
            kind: "error",
            message:
              "IGDB returned a different game. Return to results and try again.",
          });
      },
      (error: unknown) => {
        if (error instanceof IgdbError && error.status === 404) {
          settle({
            kind: "unavailable",
            message: "This game is no longer available in the IGDB catalog.",
          });
        } else {
          settle({ kind: "error", message: gameDetailError(error) });
        }
      },
    );
    return () => controller.abort();
  }, [id]);

  return result?.id === id ? result.outcome : null;
}

function gameDetailError(error: unknown): string {
  if (error instanceof IgdbError) {
    switch (error.status) {
      case 401:
        return "Your session has expired. Sign in again to view game details.";
      case 403:
        return "Owner authorization is required to view game details.";
      case 429:
        return gameSearchError(error);
    }
  }
  return "Game details are temporarily unavailable. Try again later.";
}
