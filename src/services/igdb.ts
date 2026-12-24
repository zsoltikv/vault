import { FunctionsHttpError } from "@supabase/supabase-js";
import { client } from "./client";
import {
  addConsoleGame,
  removeManualGame,
  updateConsoleGame,
  type GameEntry,
} from "./collection";
import type { ConsoleMembership } from "./consoleArchive";
import type {
  GameDetails,
  GameSearchPage,
} from "../../supabase/functions/igdb/contracts";

export {
  gameImageUrl,
  isGameImageId,
} from "../../supabase/functions/igdb/contracts";
export type {
  GameDetails,
  GameRelease,
  GameSearchPage,
  GameSummary,
} from "../../supabase/functions/igdb/contracts";

export class IgdbError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfter: number | null = null,
  ) {
    super("IGDB catalog request failed");
  }
}

async function request<T>(
  params: Record<string, string>,
  method: "GET" | "POST",
  signal?: AbortSignal,
): Promise<T> {
  if (!client) throw new IgdbError(503);
  const { data, error } = await client.functions.invoke<T>(
    "igdb?" + new URLSearchParams(params),
    { method, ...(signal ? { signal } : {}) },
  );
  if (error instanceof FunctionsHttpError) {
    const response: Response = error.context;
    throw new IgdbError(
      response.status,
      Number(response.headers.get("retry-after")) || null,
    );
  }
  if (error || !data) throw new IgdbError(502);
  return data;
}

export function searchGames(query: string, page = 1, signal?: AbortSignal) {
  return request<GameSearchPage>(
    { op: "search", query, page: String(page) },
    "GET",
    signal,
  );
}

export function gameDetails(id: number, signal?: AbortSignal) {
  return request<GameDetails>({ op: "details", id: String(id) }, "GET", signal);
}

export function refreshGameMetadata(id: number, signal?: AbortSignal) {
  return request<GameDetails>(
    { op: "refresh", id: String(id) },
    "POST",
    signal,
  );
}

export async function savedGameMetadata(id: number, signal?: AbortSignal) {
  if (!client) throw new IgdbError(503);
  const query = client
    .from("igdb_metadata")
    .select("metadata,observed_at")
    .eq("igdb_id", id);
  const { data, error, status } = await (
    signal ? query.abortSignal(signal) : query
  ).maybeSingle();
  if (error) throw new IgdbError(status || 502);
  return data;
}

export async function addGame(id: number, platforms: ConsoleMembership) {
  if (!client) throw new IgdbError(503);
  // Only the owner-authorized Edge Function can create missing catalog data.
  // Commit metadata first: a failed add can leave reusable metadata, never an
  // incomplete collection entry.
  const saved = await savedGameMetadata(id);
  const game = saved?.metadata ?? (await refreshGameMetadata(id));
  if (game.id !== id) throw new IgdbError(502);
  return addConsoleGame(client, game, platforms);
}

export async function setConsoleMembership(
  entry: GameEntry,
  platforms: ConsoleMembership,
) {
  if (!client) throw new IgdbError(503);
  return updateConsoleGame(client, entry, platforms);
}

export async function removeGame(id: string) {
  if (!client) throw new IgdbError(503);
  return removeManualGame(client, id);
}
