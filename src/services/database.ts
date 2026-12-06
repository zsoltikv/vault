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
};
type Table<Row> = {
  Row: Row;
  Insert: Partial<Row>;
  Update: Partial<Row>;
  Relationships: [];
};
export type Database = {
  public: {
    Tables: {
      collection_entries: Table<Entry>;
      external_identifiers: Table<{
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
      platform_ownership: Table<{
        entry_id: string;
        kind: "game";
        platform: string;
        platform_game_id: string;
        first_imported_at: string;
        last_synced_at: string;
      }>;
    };
    Views: Record<never, never>;
    Functions: {
      is_vault_owner: { Args: Record<never, never>; Returns: boolean };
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
