import type { ConsoleMembership, ConsoleStatus } from "./consoleArchive";
import type { BackupDocument, RestorePreview } from "./backupContract";
import type { SteamAchievementSummary, SteamRows } from "./steamRows";
import type { Details } from "../../supabase/functions/tmdb/contracts";
import type { GameDetails } from "../../supabase/functions/igdb/contracts";
export type MediaState =
  | { kind: "movie"; status: "Watchlist" | "Watched" }
  | { kind: "tv"; status: "Watchlist" | "Watching" | "Completed" }
  | { kind: "game"; status: "Wishlist" | "Backlog" | "Playing" | "Completed" };

export type Entry = MediaState & {
  id: string;
  title: string;
  added_at: string;
  primary_provider: string;
  primary_external_id: string;
} & Partial<ConsoleMembership>;
type Table<Row> = {
  Row: Row;
  Insert: Partial<Row>;
  Update: Partial<Row>;
  Relationships: [];
};
export type Database = {
  public: {
    Tables: {
      igdb_metadata: Table<{
        igdb_id: number;
        metadata: GameDetails;
        observed_at: string;
      }>;
      collection_entries: Table<
        Entry & ConsoleMembership & { collection_context: "manual" }
      >;
      tmdb_metadata: Table<{
        entry_id: string;
        kind: "movie" | "tv";
        provider: "tmdb";
        external_id: string;
        original_title: string | null;
        release_date: string | null;
        overview: string | null;
        runtime: number | null;
        poster_path: string | null;
        backdrop_path: string | null;
        genres: Details["genres"];
      }>;
      tmdb_seasons: Table<{
        entry_id: string;
        kind: "tv";
        season_number: number;
        name: string | null;
        poster_path: string | null;
        episode_count: number | null;
      }>;
      external_identifiers: Table<{
        collection_context: "manual";
        entry_id: string;
        kind: MediaState["kind"];
        provider: string;
        external_id: string;
      }>;
      season_progress: Table<{
        entry_id: string;
        kind: "tv";
        season_number: number;
        watched: boolean;
      }>;
    } & { [Name in keyof SteamRows]: Table<SteamRows[Name]> };
    Views: {
      steam_achievement_summary: {
        Row: SteamAchievementSummary;
        Relationships: [];
      };
    };
    Functions: {
      release_setting: {
        Args: { p_target: string; p_platform?: number };
        Returns: import("./releaseWatch").Watch;
      };
      export_vault_backup: {
        Args: Record<never, never>;
        Returns: BackupDocument;
      };
      preview_vault_restore: {
        Args: { p_backup: BackupDocument };
        Returns: RestorePreview;
      };
      apply_vault_restore: {
        Args: { p_backup: BackupDocument; p_revision: string };
        Returns: RestorePreview;
      };
      save_tmdb_details: {
        Args: { p_details: Details; p_status: string | null };
        Returns: string;
      };
      is_vault_owner: { Args: Record<never, never>; Returns: boolean };
      add_console_game: {
        Args: {
          p_title: string;
          p_igdb_id: number;
          p_xbox_status: ConsoleStatus | null;
          p_playstation_status: ConsoleStatus | null;
        };
        Returns: string;
      };
      add_collection_entry: {
        Args: {
          p_kind: MediaState["kind"];
          p_title: string;
          p_status: MediaState["status"];
          p_provider: string;
          p_external_id: string;
        };
        Returns: string;
      };
    };
    Enums: { media_kind: MediaState["kind"] };
    CompositeTypes: Record<never, never>;
  };
};
