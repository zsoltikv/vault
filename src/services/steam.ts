import type { SupabaseClient } from "@supabase/supabase-js";
import { client } from "./client";
import type { Database } from "./database";
import type { GameDetails } from "./igdb";
import { isCurrentAchievementSnapshot, type SteamStatus } from "./steamRows";

type Client = SupabaseClient<Database>;
type PageResult<T> = { data: T[] | null; error: unknown };
async function pages<T>(
  read: (start: number, end: number) => PromiseLike<PageResult<T>>,
) {
  const rows: T[] = [];
  const size = 250;
  for (let start = 0; ; start += size) {
    const page = await read(start, start + size - 1);
    const batch = result(page);
    if (!batch) throw new Error("Steam page was missing");
    rows.push(...batch);
    if (batch.length < size) return rows;
  }
}

function result<T>(response: { data: T; error: unknown }): T {
  if (response.error) throw new Error("Steam data request failed");
  return response.data;
}

async function owner(db: Client | null, signal?: AbortSignal) {
  if (!db) throw new Error("Steam is not configured");
  const check = db.rpc("is_vault_owner");
  if (signal) check.abortSignal(signal);
  if (result(await check) !== true) throw new Error("Owner access required");
  return db;
}

export async function loadSteamOverview(signal: AbortSignal) {
  const db = await owner(client, signal);
  const [library, perfect] = await Promise.all([
    pages((start, end) =>
      db
        .from("steam_library")
        .select("app_id")
        .is("removed_at", null)
        .order("app_id")
        .range(start, end)
        .abortSignal(signal),
    ),
    pages((start, end) =>
      db
        .from("steam_achievement_summary")
        .select("app_id,attempted_at,definitions_at,progress_at,availability")
        .eq("perfect_game", true)
        .order("app_id")
        .range(start, end)
        .abortSignal(signal),
    ).catch(() => null),
  ]);
  const ids = new Set(library.map((row) => row.app_id));
  const activePerfect = perfect?.filter((row) => ids.has(row.app_id));
  return {
    games: ids.size,
    perfect: activePerfect?.length ?? null,
    includesPreviouslyVerified:
      activePerfect?.some((row) => !isCurrentAchievementSnapshot(row)) ?? false,
  };
}

export async function loadSteamCollection(
  signal: AbortSignal,
  dbClient = client,
) {
  const db = await owner(dbClient, signal);
  const [profile, library, recent, syncRun, lastLibrarySuccess, achievements] =
    await Promise.all([
      db
        .from("steam_profile")
        .select(
          "display_name,avatar_url,observed_at,achievement_checkpoint,achievement_sweep_completed_at",
        )
        .abortSignal(signal)
        .maybeSingle()
        .then(result),
      pages((start, end) =>
        db
          .from("steam_library")
          .select(
            "app_id,title,igdb_id,igdb_mapping,status,icon_url,total_minutes,recent_minutes,windows_minutes,linux_minutes,macos_minutes,deck_minutes,last_played_at,first_seen_at,last_seen_at,removed_at",
          )
          .is("removed_at", null)
          .order("app_id")
          .range(start, end)
          .abortSignal(signal),
      ),
      db
        .from("steam_recent_activity")
        .select("observed_at,games")
        .abortSignal(signal)
        .maybeSingle()
        .then(result),
      db
        .from("steam_sync_runs")
        .select(
          "id,state,checkpoint,result_code,started_at,updated_at,finished_at",
        )
        .order("started_at", { ascending: false })
        .order("id")
        .limit(1)
        .abortSignal(signal)
        .maybeSingle()
        .then(result),
      db
        .from("steam_sync_runs")
        .select("finished_at")
        .eq("state", "succeeded")
        .order("finished_at", { ascending: false })
        .limit(1)
        .abortSignal(signal)
        .maybeSingle()
        .then((response) => (response.error ? undefined : response.data)),
      pages((start, end) =>
        db
          .from("steam_achievement_summary")
          .select("*")
          .order("app_id")
          .range(start, end)
          .abortSignal(signal),
      ).catch(() => null),
    ]);
  const ids = [
    ...new Set(
      library.flatMap((row) => (row.igdb_id === null ? [] : [row.igdb_id])),
    ),
  ];
  const metadata = new Map<number, GameDetails>();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const rows = result(
      await db
        .from("igdb_metadata")
        .select("igdb_id,metadata")
        .in("igdb_id", ids.slice(offset, offset + 100))
        .abortSignal(signal),
    );
    if (!rows) throw new Error("Steam metadata page was missing");
    for (const row of rows) metadata.set(row.igdb_id, row.metadata);
  }
  return {
    profile,
    library,
    metadata,
    recent,
    syncRun,
    lastLibrarySuccess,
    achievements,
  };
}

export async function loadSteamTelemetry(
  appId: number,
  signal: AbortSignal,
  dbClient = client,
) {
  const db = await owner(dbClient, signal);
  const [summary, definitions, progress] = await Promise.all([
    db
      .from("steam_achievement_summary")
      .select("*")
      .eq("app_id", appId)
      .abortSignal(signal)
      .maybeSingle()
      .then(result),
    pages((start, end) =>
      db
        .from("steam_achievement_definitions")
        .select(
          "app_id,achievement_key,name,description,hidden,icon_url,locked_icon_url,definition_observed_at,global_percent:global_percent::text,rarity_observed_at",
        )
        .eq("app_id", appId)
        .order("achievement_key")
        .range(start, end)
        .abortSignal(signal),
    ),
    pages((start, end) =>
      db
        .from("steam_achievement_progress")
        .select("*")
        .eq("app_id", appId)
        .order("achievement_key")
        .range(start, end)
        .abortSignal(signal),
    ),
  ]);
  return {
    summary,
    definitions,
    progress,
  };
}

export async function saveSteamStatus(
  appId: number,
  status: SteamStatus,
  dbClient = client,
) {
  const db = await owner(dbClient);
  const saved = result(
    await db
      .from("steam_library")
      .update({ status })
      .eq("app_id", appId)
      .is("removed_at", null)
      .select("app_id,status")
      .single(),
  );
  if (!saved) throw new Error("Steam status update was not confirmed");
  return saved;
}
