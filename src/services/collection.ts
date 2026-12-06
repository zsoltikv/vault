import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, MediaState } from "./database";
type Client = SupabaseClient<Database>;
export type Access =
  | { state: "owner"; titles: string[] }
  | { state: "denied" | "expired" | "error" };
export async function loadArchive(db: Client): Promise<Access> {
  const owner = await db.rpc("is_vault_owner");
  if (owner.error) return { state: owner.status === 401 ? "expired" : "error" };
  if (owner.data !== true) return { state: "denied" };
  // This is a preview, not a full export. RLS independently guards the SELECT.
  const entries = await db
    .from("collection_entries")
    .select("title")
    .order("added_at", { ascending: false })
    .order("id")
    .limit(3);
  if (entries.error)
    return { state: entries.status === 401 ? "expired" : "error" };
  return { state: "owner", titles: entries.data.map((row) => row.title) };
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
