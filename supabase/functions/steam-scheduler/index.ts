import { createScheduler } from "./handler.ts";
import { steamRuntime } from "../steam/runtime.ts";

Deno.serve(
  createScheduler({
    ...steamRuntime,
    secret: () => Deno.env.get("STEAM_SCHEDULER_SECRET"),
  }),
);
