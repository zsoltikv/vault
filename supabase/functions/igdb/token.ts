import { record } from "./normalize.ts";
import { providerJson } from "../_shared/provider-json.ts";

export class TwitchTokenRejected extends Error {
  constructor(
    readonly status: number,
    readonly retryAfter: string | null,
  ) {
    super("Token unavailable");
  }
}

export function twitchTokens(fetcher: typeof fetch, now: () => number) {
  let cached: { token: string; until: number } | undefined;
  let pending: Promise<string> | undefined;
  let retryAt = 0;

  async function acquire(clientId: string, secret: string) {
    const started = now();
    const response = await fetcher("https://id.twitch.tv/oauth2/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: secret,
        grant_type: "client_credentials",
      }),
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      throw new TwitchTokenRejected(
        response.status,
        response.headers.get("Retry-After"),
      );
    }
    const {
      access_token: token,
      expires_in: ttl,
      token_type: type,
    } = record(await providerJson(response, 8192));
    if (
      typeof token !== "string" ||
      !/^[a-zA-Z0-9._~-]{1,2048}$/.test(token) ||
      typeof ttl !== "number" ||
      !Number.isSafeInteger(ttl) ||
      ttl < 1 ||
      typeof type !== "string" ||
      type.toLowerCase() !== "bearer"
    ) {
      throw new Error("Invalid token response");
    }
    const lifetime = Math.min(ttl, 86400) * 1000;
    const until = started + lifetime - Math.min(60000, lifetime / 10);
    if (until <= now()) throw new Error("Token expired");
    cached = { token, until };
    return token;
  }

  return {
    async get(clientId: string, secret: string) {
      if (cached && cached.until > now()) return cached.token;
      if (now() < retryAt) throw new Error("Token unavailable");
      pending ??= acquire(clientId, secret)
        .catch((error: unknown) => {
          retryAt = now() + 10000;
          throw error;
        })
        .finally(() => {
          pending = undefined;
        });
      return pending;
    },
    invalidate(token: string) {
      if (cached?.token === token) cached = undefined;
    },
  };
}
