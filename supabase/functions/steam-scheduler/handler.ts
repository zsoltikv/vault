import { syncSteamAchievements } from "../steam/achievement-sync.ts";
import {
  createSteamClient,
  SteamNotConfigured,
  SteamRateLimit,
} from "../steam/client.ts";
import { runGated, type Gate } from "../steam/gate.ts";
import { syncSteamLibrary, type SteamSync } from "../steam/sync.ts";

type Dependencies = Parameters<typeof createSteamClient>[0] & {
  secret: () => string | undefined;
  gate: Gate;
  sync: Pick<SteamSync, "map">;
};

const encoder = new TextEncoder();

async function authenticated(
  secret: string | undefined,
  request: Request,
  now: number,
) {
  const timestamp = request.headers.get("x-steam-scheduler-time");
  const signature = request.headers.get("x-steam-scheduler-signature");
  if (
    !secret ||
    !/^[a-f0-9]{64}$/.test(secret) ||
    !timestamp ||
    !/^\d{10}$/.test(timestamp) ||
    !signature ||
    !/^[a-f0-9]{64}$/.test(signature) ||
    Math.abs(now - Number(timestamp) * 1000) > 120_000
  )
    return null;
  const bytes = Uint8Array.from(signature.match(/../g)!, (byte) =>
    Number.parseInt(byte, 16),
  );
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    bytes,
    encoder.encode("vault-steam-scheduler:" + timestamp),
  );
  return valid ? Number(timestamp) : null;
}

// pg_net sends an empty JSON object. Reject every other payload without buffering it.
async function emptyPayload(request: Request) {
  if (!request.body) return true;
  const reader = request.body.getReader();
  const emptyObject = [123, 125];
  let length = 0;
  try {
    for (let chunk = 0; chunk < 3; chunk++) {
      const { done, value } = await reader.read();
      if (done) return length === 2;
      for (const byte of value) {
        if (byte !== emptyObject[length++]) {
          void reader.cancel().catch(() => undefined);
          return false;
        }
      }
    }
    void reader.cancel().catch(() => undefined);
    return false;
  } catch {
    return false;
  } finally {
    reader.releaseLock();
  }
}

export function createScheduler(dependencies: Dependencies) {
  const steam = createSteamClient(dependencies);
  return async (request: Request) => {
    const headers = new Headers({ "Cache-Control": "no-store" });
    const reply = (state: string, status = 200) =>
      Response.json({ state }, { status, headers });

    if (request.method !== "POST") return reply("method_not_allowed", 405);
    const signedAt = await authenticated(
      dependencies.secret(),
      request,
      (dependencies.now ?? Date.now)(),
    );
    if (signedAt === null) return reply("unauthorized", 401);
    if (new URL(request.url).search || !(await emptyPayload(request)))
      return reply("invalid_request", 400);

    try {
      const result = await runGated<{ state: string; processed?: number }>(
        dependencies.gate,
        "automatic",
        dependencies.credentials().steamId64 ?? "",
        (operation, failures, rpc, persistCooldown) =>
          operation === "library"
            ? syncSteamLibrary(
                steam,
                dependencies.credentials,
                {
                  ...dependencies.sync,
                  rpc,
                },
                persistCooldown,
              )
            : syncSteamAchievements(
                steam,
                dependencies.credentials,
                rpc,
                failures < 3,
                persistCooldown,
              ),
        signedAt,
      );
      return reply(
        result.state,
        result.state === "stale" || result.state === "replay" ? 409 : 200,
      );
    } catch (error) {
      if (error instanceof SteamRateLimit) {
        headers.set("Retry-After", String(error.retryAfter));
        return reply("cooldown", 429);
      }
      if (error instanceof SteamNotConfigured)
        return reply("configuration", 503);
      return reply("unavailable", 502);
    }
  };
}
