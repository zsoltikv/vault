import { createClient } from "@supabase/supabase-js";
import { createSteamMapper } from "./mapping.ts";
import { ownerAuthorization } from "../tmdb/auth.ts";
import { createHandler } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL");

function persistence(functionName: string) {
  return async (args: Record<string, unknown>) => {
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) throw new Error("Persistence unavailable");
    const client = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    const { data, error } = await client
      .rpc(functionName, args)
      .abortSignal(AbortSignal.timeout(5000));
    if (error) throw new Error("Persistence unavailable");
    return data as unknown;
  };
}

Deno.serve(
  createHandler({
    authorize: ownerAuthorization(url, Deno.env.get("SUPABASE_ANON_KEY")),
    credentials: () => ({
      apiKey: Deno.env.get("STEAM_WEB_API_KEY"),
      steamId64: Deno.env.get("STEAM_ID64"),
    }),
    sync: {
      map: createSteamMapper(
        () => ({
          clientId: Deno.env.get("IGDB_CLIENT_ID"),
          secret: Deno.env.get("IGDB_CLIENT_SECRET"),
        }),
        fetch,
      ),
      rpc: persistence("steam_library_sync"),
    },
    statsRpc: persistence("steam_stats_sync"),
    achievementRpc: persistence("steam_achievement_sync"),
    fetch,
  }),
);
