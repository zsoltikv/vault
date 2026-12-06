import { ownerAuthorization } from "./auth.ts";
import { createHandler } from "./handler.ts";

Deno.serve(
  createHandler({
    token: () => Deno.env.get("TMDB_READ_ACCESS_TOKEN"),
    fetch,
    authorize: ownerAuthorization(
      Deno.env.get("SUPABASE_URL"),
      Deno.env.get("SUPABASE_ANON_KEY"),
    ),
  }),
);
