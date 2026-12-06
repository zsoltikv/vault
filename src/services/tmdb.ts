import { FunctionsHttpError } from "@supabase/supabase-js";
import { client } from "./client";
import type { MediaState } from "./database";
import {
  imagePath,
  type Details,
  type SearchPage,
  type Kind,
} from "../../supabase/functions/tmdb/contracts";
export type {
  Details,
  SearchPage,
  Kind,
  Season,
} from "../../supabase/functions/tmdb/contracts";

export class CatalogError extends Error {
  constructor(
    readonly code:
      | "configuration"
      | "session"
      | "denied"
      | "limited"
      | "duplicate"
      | "unavailable",
    readonly retryAfter: number | null = null,
  ) {
    super(code);
  }
}
function db() {
  if (!client) throw new CatalogError("configuration");
  return client;
}
async function request<T>(
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<T> {
  const { data, error } = await db().functions.invoke<T>(
    "tmdb?" + new URLSearchParams(params),
    { method: "GET", ...(signal ? { signal } : {}) },
  );
  if (error instanceof FunctionsHttpError) {
    const response: Response = error.context;
    throw new CatalogError(
      response.status === 401
        ? "session"
        : response.status === 403
          ? "denied"
          : response.status === 429
            ? "limited"
            : "unavailable",
      Number(response.headers.get("retry-after")) || null,
    );
  }
  if (error || !data) throw new CatalogError("unavailable");
  return data;
}
export function searchMovies(query: string, page = 1, signal?: AbortSignal) {
  return request<SearchPage>(
    { op: "search", kind: "movie", query, page: String(page) },
    signal,
  );
}
export function searchShows(query: string, page = 1, signal?: AbortSignal) {
  return request<SearchPage>(
    { op: "search", kind: "tv", query, page: String(page) },
    signal,
  );
}
export function mediaDetails(kind: Kind, id: number, signal?: AbortSignal) {
  return request<Details>({ op: "details", kind, id: String(id) }, signal);
}
export function imageUrl(
  path: string | null,
  size: "w185" | "w500" | "w780" | "original" = "w500",
) {
  const safe = imagePath(path);
  return safe ? "https://image.tmdb.org/t/p/" + size + safe : null;
}
async function save(details: Details, status: string | null) {
  const { data, error } = await db().rpc("save_tmdb_details", {
    p_details: details,
    p_status: status,
  });
  if (error?.code === "23505") throw new CatalogError("duplicate");
  if (error) throw error;
  return data;
}
export type ScreenState = Extract<MediaState, { kind: Kind }>;
export function addMedia(details: Details, state: ScreenState) {
  if (details.kind !== state.kind) throw new Error("Media kind mismatch");
  return save(details, state.status);
}
export function refreshMedia(details: Details) {
  return save(details, null);
}
export async function updateStatus(id: string, state: ScreenState) {
  const { error } = await db()
    .from("collection_entries")
    .update({ status: state.status })
    .eq("kind", state.kind)
    .eq("id", id)
    .select("id")
    .single();
  if (error) throw error;
}
export async function setSeasonWatched(
  id: string,
  season: number,
  watched: boolean,
) {
  const { error } = await db()
    .from("season_progress")
    .upsert(
      { entry_id: id, season_number: season, watched },
      { onConflict: "entry_id,season_number" },
    );
  if (error) throw error;
}
export async function removeMedia(id: string, kind: Kind) {
  const { error } = await db()
    .from("collection_entries")
    .delete()
    .eq("id", id)
    .eq("kind", kind)
    .select("id")
    .single();
  if (error) throw error;
}
