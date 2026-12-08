import { FunctionsHttpError } from "@supabase/supabase-js";
import { client } from "./client";
import type {
  GameDetails,
  GameSearchPage,
} from "../../supabase/functions/igdb/contracts";

export { gameImageUrl } from "../../supabase/functions/igdb/contracts";
export type {
  ExternalGame,
  GameDetails,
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
