import { createClient } from "@supabase/supabase-js";
import { ownerAuthorization } from "../tmdb/auth.ts";
import { createHandler } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL");

Deno.serve(
  createHandler({
    authorize: ownerAuthorization(url, Deno.env.get("SUPABASE_ANON_KEY")),
    credentials: () => ({
      clientId: Deno.env.get("IGDB_CLIENT_ID"),
      secret: Deno.env.get("IGDB_CLIENT_SECRET"),
    }),
    fetch,
    async persist(game, observedAt) {
      const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (!url || !key) throw new Error("Persistence unavailable");
      const client = createClient(url, key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });
      const { error } = await client
        .rpc("save_igdb_metadata", {
          p_id: game.id,
          p_metadata: game,
          p_observed_at: observedAt,
        })
        .abortSignal(AbortSignal.timeout(5000));
      if (error) throw new Error("Persistence unavailable");
    },
  }),
);
