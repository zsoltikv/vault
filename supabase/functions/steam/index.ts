import { ownerAuthorization } from "../tmdb/auth.ts";
import { createHandler } from "./handler.ts";

Deno.serve(
  createHandler({
    authorize: ownerAuthorization(
      Deno.env.get("SUPABASE_URL"),
      Deno.env.get("SUPABASE_ANON_KEY"),
    ),
    credentials: () => ({
      apiKey: Deno.env.get("STEAM_WEB_API_KEY"),
      steamId64: Deno.env.get("STEAM_ID64"),
    }),
    fetch,
  }),
);
