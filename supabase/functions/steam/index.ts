import { ownerAuthorization } from "../tmdb/auth.ts";
import { createHandler } from "./handler.ts";
import { steamRuntime, url } from "./runtime.ts";

Deno.serve(
  createHandler({
    ...steamRuntime,
    authorize: ownerAuthorization(url, Deno.env.get("SUPABASE_ANON_KEY")),
  }),
);
