export const steamStatuses = [
  "Unassigned",
  "Wishlist",
  "Backlog",
  "Playing",
  "Completed",
] as const;
export type SteamStatus = (typeof steamStatuses)[number];

type Unavailable = "unknown" | "unsupported" | "failed" | "incomplete";
type AchievementAvailability = Unavailable | "empty" | "complete";
type StatAvailability = Unavailable | "successful";
type Checkpoint = { cursor: number; processed: number };
type Sweep = Checkpoint & { runId: string; upperApp: number };

export type SteamLibraryRow = {
  app_id: number;
  title: string | null;
  igdb_id: number | null;
  igdb_mapping: "unresolved" | "missing" | "ambiguous" | "matched";
  status: SteamStatus;
  icon_url: string | null;
  total_minutes: number | null;
  recent_minutes: number | null;
  windows_minutes: number | null;
  linux_minutes: number | null;
  macos_minutes: number | null;
  deck_minutes: number | null;
  last_played_at: string | null;
  first_seen_at: string;
  last_seen_at: string;
  removed_at: string | null;
};
type KeyedAchievement = { app_id: number; achievement_key: string };
type KeyedStat = { app_id: number; stat_key: string; observed_at: string };
type Description = { name: string | null; description: string | null };
type AchievementObservation = {
  app_id: number;
  attempted_at: string;
  definitions_at: string | null;
  progress_at: string | null;
  availability: Record<
    "schema" | "progress" | "rarity",
    AchievementAvailability
  >;
};
export type SteamAchievementSummary = AchievementObservation & {
  achievement_total: number | null;
  unlocked_count: number | null;
  completion_percent: number | null;
  perfect_game: boolean | null;
};
export type SteamRows = {
  steam_profile: {
    display_name: string | null;
    avatar_url: string | null;
    observed_at: string;
    achievement_checkpoint: Sweep | null;
    stats_checkpoint: Sweep | null;
    achievement_sweep_completed_at: string | null;
    stats_sweep_completed_at: string | null;
  };
  steam_library: SteamLibraryRow;
  steam_recent_activity: {
    observed_at: string;
    games: {
      appId: number;
      title: string | null;
      recentMinutes: number | null;
      lastPlayedUnixSeconds: number | null;
    }[];
  };
  steam_sync_runs: {
    id: string;
    state: "running" | "succeeded" | "partial" | "failed";
    checkpoint: (Checkpoint & { total?: number }) | null;
    result_code: string | null;
    started_at: string;
    updated_at: string;
    finished_at: string | null;
  };
  steam_achievement_definitions: KeyedAchievement &
    Description & {
      icon_url: string | null;
      locked_icon_url: string | null;
      hidden: boolean | null;
      definition_observed_at: string | null;
      global_percent: number | null;
      rarity_observed_at: string | null;
    };
  steam_achievement_progress: KeyedAchievement & {
    unlocked: boolean;
    unlocked_at: string | null;
    observed_at: string;
  };
  steam_stat_definitions: KeyedStat & Description;
  steam_stat_observations: {
    app_id: number;
    attempted_at: string;
    availability: Record<"definitions" | "values", StatAvailability>;
  };
  steam_player_stats: KeyedStat & { value: number };
};
