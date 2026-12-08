import {
  type AppRpc,
  observe,
  settleObservations,
  syncSavedApp,
} from "./achievement-sync.ts";
import type { createSteamClient, steamCredentials } from "./client.ts";

type Outcome = Awaited<ReturnType<typeof observe>>;
export type StatsRpc = AppRpc<{ definitions: Outcome; values: Outcome }>;

export const syncSteamStats = (
  steam: ReturnType<typeof createSteamClient>,
  credentials: Parameters<typeof steamCredentials>[0],
  rpc: StatsRpc,
) =>
  syncSavedApp(credentials, rpc, async (appId, fresh) => {
    const [definitions, values] = await settleObservations([
      observe(
        steam
          .read({ op: "statDefinitions", appId }, fresh)
          .then((data) => data.stats),
      ),
      observe(
        steam
          .read({ op: "statValues", appId }, fresh)
          .then((data) => data.stats),
      ),
    ]);
    return { definitions: definitions!, values: values! };
  });
