import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Entry } from "./database";
import {
  consoleMembership,
  consoles,
  type ConsoleMembership,
} from "./consoleArchive";
import type { GameDetails } from "./igdb";

type Client = SupabaseClient<Database>;
export const manualContext = "manual" as const;
export type CollectionEntry =
  Database["public"]["Tables"]["collection_entries"]["Row"];
export type GameEntry = Extract<Entry, { kind: "game" }>;
export type Season = Pick<
  Database["public"]["Tables"]["season_progress"]["Row"],
  "entry_id" | "season_number" | "watched"
>;
export type TmdbMetadataRow =
  Database["public"]["Tables"]["tmdb_metadata"]["Row"];
export type ExternalIdentifierRow = Pick<
  Database["public"]["Tables"]["external_identifiers"]["Row"],
  "entry_id" | "kind" | "provider" | "external_id"
>;
export type Access =
  | {
      state: "owner";
      entries: CollectionEntry[];
      seasons: Season[];
      metadata: TmdbMetadataRow[];
      externalMappings: ExternalIdentifierRow[];
      gameMetadata: Map<number, GameDetails> | null;
    }
  | { state: "denied" | "expired" | "error" };
export async function loadArchive(db: Client): Promise<Access> {
  const owner = await db.rpc("is_vault_owner");
  if (owner.error) return { state: owner.status === 401 ? "expired" : "error" };
  if (owner.data !== true) return { state: "denied" };
  const entries: CollectionEntry[] = [];
  const seasons: Season[] = [];
  const metadata: TmdbMetadataRow[] = [];
  const externalMappings: ExternalIdentifierRow[] = [];
  const batch = 250;
  for (let offset = 0; ; offset += batch) {
    const page = await db
      .from("collection_entries")
      .select("*")
      .eq("collection_context", manualContext)
      .order("added_at", { ascending: false })
      .order("id")
      .range(offset, offset + batch - 1);
    if (page.error) return { state: page.status === 401 ? "expired" : "error" };
    entries.push(...page.data);
    if (page.data.length < batch) break;
  }
  if (entries.some((entry) => entry.kind === "tv")) {
    for (let offset = 0; ; offset += batch) {
      const page = await db
        .from("season_progress")
        .select("entry_id,season_number,watched")
        .order("entry_id")
        .order("season_number")
        .range(offset, offset + batch - 1);
      if (page.error)
        return { state: page.status === 401 ? "expired" : "error" };
      seasons.push(...page.data);
      if (page.data.length < batch) break;
    }
  }
  if (entries.length > 0) {
    for (let offset = 0; ; offset += batch) {
      const page = await db
        .from("external_identifiers")
        .select("entry_id,kind,provider,external_id")
        .eq("collection_context", manualContext)
        .order("entry_id")
        .order("provider")
        .range(offset, offset + batch - 1);
      if (page.error)
        return { state: page.status === 401 ? "expired" : "error" };
      externalMappings.push(...page.data);
      if (page.data.length < batch) break;
    }
  }
  if (entries.some((entry) => entry.kind === "movie" || entry.kind === "tv")) {
    for (let offset = 0; ; offset += batch) {
      const page = await db
        .from("tmdb_metadata")
        .select(
          "entry_id,kind,provider,external_id,original_title,release_date,overview,runtime,poster_path,backdrop_path,genres",
        )
        .order("entry_id")
        .range(offset, offset + batch - 1);
      if (page.error)
        return { state: page.status === 401 ? "expired" : "error" };
      metadata.push(...page.data);
      if (page.data.length < batch) break;
    }
  }
  const gameIds = [
    ...new Set(
      entries
        .map(gameCatalogId)
        .concat(
          externalMappings
            .filter(
              (alias) => alias.kind === "game" && alias.provider === "igdb",
            )
            .map((alias) => parseGameId(alias.external_id)),
        )
        .filter((id) => id !== null),
    ),
  ];
  let gameMetadata: Map<number, GameDetails> | null = new Map();
  for (let offset = 0; offset < gameIds.length; offset += 100) {
    const page = await db
      .from("igdb_metadata")
      .select("igdb_id,metadata")
      .in("igdb_id", gameIds.slice(offset, offset + 100));
    if (page.error) {
      if (page.status === 401) return { state: "expired" };
      gameMetadata = null;
      break;
    }
    for (const row of page.data) gameMetadata.set(row.igdb_id, row.metadata);
  }
  return {
    state: "owner",
    entries,
    seasons,
    metadata,
    externalMappings,
    gameMetadata,
  };
}

export function parseGameId(id: string) {
  return /^[1-9]\d{0,14}$/.test(id) ? Number(id) : null;
}

export function gameCatalogId(entry: Entry) {
  return entry.kind === "game" && entry.primary_provider === "igdb"
    ? parseGameId(entry.primary_external_id)
    : null;
}

export async function addConsoleGame(
  db: Client,
  game: GameDetails,
  platforms: ConsoleMembership,
) {
  const { data, error, status } = await db.rpc("add_console_game", {
    p_title: game.title,
    p_igdb_id: game.id,
    p_xbox_status: platforms.xbox_status,
    p_playstation_status: platforms.playstation_status,
  });
  if (error) throw { ...error, status };
  return data;
}

export async function updateConsoleGame(
  db: Client,
  entry: GameEntry,
  platforms: ConsoleMembership,
) {
  let write = db
    .from("collection_entries")
    .update(platforms)
    .eq("kind", "game")
    .eq("collection_context", manualContext)
    .eq("id", entry.id);
  const before = consoleMembership(entry);
  for (const { slot } of consoles) {
    const expected = before[slot];
    write = expected === null ? write.is(slot, null) : write.eq(slot, expected);
  }
  const { error, status } = await write.select("id").single();
  if (error) throw { ...error, status };
}

export async function removeManualGame(db: Client, id: string) {
  const { error, status } = await db
    .from("collection_entries")
    .delete()
    .eq("kind", "game")
    .eq("collection_context", manualContext)
    .eq("id", id)
    .select("id")
    .single();
  if (error) throw { ...error, status };
}
