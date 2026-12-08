import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, MediaState, Entry } from "./database";
type Client = SupabaseClient<Database>;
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
      entries: Entry[];
      seasons: Season[];
      metadata: TmdbMetadataRow[];
      externalMappings: ExternalIdentifierRow[];
    }
  | { state: "denied" | "expired" | "error" };
export async function loadArchive(db: Client): Promise<Access> {
  const owner = await db.rpc("is_vault_owner");
  if (owner.error) return { state: owner.status === 401 ? "expired" : "error" };
  if (owner.data !== true) return { state: "denied" };
  const entries: Entry[] = [];
  const seasons: Season[] = [];
  const metadata: TmdbMetadataRow[] = [];
  const externalMappings: ExternalIdentifierRow[] = [];
  const batch = 250;
  for (let offset = 0; ; offset += batch) {
    const page = await db
      .from("collection_entries")
      .select("*")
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
  return { state: "owner", entries, seasons, metadata, externalMappings };
}

export async function addEntry(
  db: Client,
  entry: MediaState & { title: string; provider: string; externalId: string },
) {
  const { data, error } = await db.rpc("add_collection_entry", {
    p_kind: entry.kind,
    p_status: entry.status,
    p_title: entry.title,
    p_provider: entry.provider,
    p_external_id: entry.externalId,
  });
  if (error) throw error;
  return data;
}
