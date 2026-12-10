import { createClient } from "@supabase/supabase-js";
import { createSteamMapper } from "./mapping.ts";
import type { Persistence } from "./gate.ts";

export const url = Deno.env.get("SUPABASE_URL");

export function persistence(functionName: string): Persistence {
  return async (args) => {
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

export const steamRuntime = {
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
  achievementRpc: persistence("steam_achievement_sync"),
  gate: {
    claim: persistence("steam_sync_gate_claim"),
    finish: persistence("steam_sync_gate_finish"),
    cooldown: persistence("steam_sync_gate_cooldown"),
    batch: persistence("steam_sync_gated_batch"),
  },
  fetch,
};
