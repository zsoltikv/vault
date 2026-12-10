import { createScheduler } from "./handler.ts";
import { persistence, steamRuntime } from "../steam/runtime.ts";

Deno.serve(
  createScheduler({
    ...steamRuntime,
    gate: {
      ...steamRuntime.gate,
      claim: persistence("steam_scheduler_claim_tick"),
    },
    secret: () => Deno.env.get("STEAM_SCHEDULER_SECRET"),
  }),
);
