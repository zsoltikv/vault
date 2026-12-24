import type { Job } from "./releases.ts";
import { providerJson } from "../_shared/provider-json.ts";
import { record } from "../igdb/normalize.ts";
import {
  pushEndpoint,
  pushKey,
  type Claim,
  type Outcome,
  type Vapid,
} from "./delivery.ts";

const origins = new Set([
  "https://zsoltikv.github.io",
  "http://localhost:5173",
]);
const uuid = (value: unknown) =>
  typeof value === "string" &&
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

type Dependencies = {
  authorize: (jwt: string) => Promise<number>;
  stagingOrigin?: string;
  config: () => Vapid | null;
  releaseSecret?: () => string | undefined;
  observe?: (job: Job) => Promise<unknown>;
  retrySecret: () => string | undefined;
  rpc: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  send: (claim: Claim, config: Vapid) => Promise<Outcome>;
  now?: () => number;
};

async function signedTick(
  request: Request,
  secret: string | undefined,
  now: number,
  purpose = "vault-push-retry:",
) {
  const time = request.headers.get("x-vault-push-time");
  const sig = request.headers.get("x-vault-push-signature");
  if (
    !secret ||
    !/^[a-f0-9]{64}$/.test(secret) ||
    !time ||
    !/^\d{10}$/.test(time) ||
    !sig ||
    !/^[a-f0-9]{64}$/.test(sig) ||
    Math.abs(now - Number(time) * 1000) > 120_000
  )
    return null;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const bytes = Uint8Array.from(sig.match(/../g)!, (byte) =>
    Number.parseInt(byte, 16),
  );
  return (await crypto.subtle.verify(
    "HMAC",
    key,
    bytes,
    encoder.encode(purpose + time),
  ))
    ? Number(time)
    : null;
}

export function createPushHandler(dep: Dependencies) {
  const now = dep.now ?? Date.now;
  async function deliver(config: Vapid, args: Record<string, unknown>) {
    const reservation = (await dep.rpc("vault_push_claim", {
      p_key: config.publicKey,
      ...args,
    })) as Pick<Claim, "id" | "claim"> | null;
    if (!reservation) return null;
    const claim = (await dep.rpc("vault_push_start", {
      p_id: reservation.id,
      p_claim: reservation.claim,
      p_key: config.publicKey,
    })) as Claim | string | null;
    if (!claim || typeof claim === "string") return claim ?? "inactive";
    const outcome =
      claim.payload && !dep.releaseSecret?.()
        ? { result: "failed" as const }
        : await dep.send(claim, config);
    return await dep.rpc("vault_push_finish", {
      p_id: claim.id,
      p_claim: claim.claim,
      p_result: outcome.result,
      p_retry_seconds: "delay" in outcome ? (outcome.delay ?? 0) : 0,
    });
  }

  return async (request: Request) => {
    const origin = request.headers.get("origin");
    const headers = new Headers({
      Vary: "Origin",
      "Cache-Control": "no-store",
    });
    const reply = (value: object, status = 200) =>
      Response.json(value, { status, headers });

    if (origin && !origins.has(origin) && origin !== dep.stagingOrigin)
      return reply({ state: "forbidden" }, 403);
    if (origin) headers.set("Access-Control-Allow-Origin", origin);
    headers.set(
      "Access-Control-Allow-Headers",
      "authorization, apikey, x-client-info, content-type",
    );
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    if (request.method === "OPTIONS")
      return new Response(null, { status: 204, headers });
    if (request.method !== "POST")
      return reply({ state: "method_not_allowed" }, 405);

    try {
      const search = new URL(request.url).search;
      if (search === "?release") {
        if (origin || !dep.observe) return reply({ state: "disabled" }, 403);
        const tick = await signedTick(
          request,
          dep.releaseSecret?.(),
          now(),
          "vault-release:",
        );
        if (tick === null) return reply({ state: "unauthorized" }, 401);
        const config = dep.config();
        if (!config) return reply({ state: "disabled" }, 503);
        const started = now();
        let after: string | undefined;
        let queued = 0,
          checked = 0,
          state = "idle";
        while (checked < 3 && now() - started < 30000) {
          const job = (await dep.rpc("release_take", {
            p_tick: tick,
            ...(after ? { p_after: after } : {}),
          })) as Job | null;
          if (!job) break;
          if (after) await new Promise((resolve) => setTimeout(resolve, 350));
          const result = record(await dep.observe(job));
          const applied = (await dep.rpc("release_apply", {
            p_ticket: job.ticket,
            p_result: { ...result, key: config.publicKey },
          })) as { ids: string[]; state: string };
          checked++;
          state = applied.state;
          queued += applied.ids.length;
          for (const id of applied.ids)
            await deliver(config, { p_request: id });
          if (state !== "processed") break;
          after = job.ticket;
        }
        return reply({ state, checked, queued });
      }
      if (search === "?retry") {
        if (origin) return reply({ state: "invalid" }, 400);
        const tick = await signedTick(request, dep.retrySecret(), now());
        if (tick === null) return reply({ state: "unauthorized" }, 401);
        if (request.body) {
          try {
            const body = await providerJson(new Response(request.body), 8);
            if (
              !body ||
              typeof body !== "object" ||
              Array.isArray(body) ||
              Object.keys(body).length
            )
              return reply({ state: "invalid" }, 400);
          } catch {
            return reply({ state: "invalid" }, 400);
          }
        }
        const config = dep.config();
        if (!config) return reply({ state: "disabled" }, 503);
        return reply({
          state: (await deliver(config, { p_tick: tick })) ?? "idle",
        });
      }
      if (search) return reply({ state: "invalid" }, 400);

      const bearer = request.headers
        .get("authorization")
        ?.match(/^Bearer (\S+)$/i)?.[1];
      if (!bearer || bearer.length > 8192)
        return reply({ state: "unauthorized" }, 401);
      const access = await dep.authorize(bearer);
      if (access !== 200) return reply({ state: "unavailable" }, access);
      let body;
      try {
        body = record(await providerJson(new Response(request.body), 4096));
      } catch {
        return reply({ state: "invalid" }, 400);
      }
      const config = dep.config();
      const { action, endpoint } = body;
      if (action === "config") {
        if (!config) return reply({ key: null });
        const { epoch } = record(
          await dep.rpc("vault_push_device", {
            p_action: "registration_epoch",
            p_endpoint: null,
          }),
        );
        return reply({ key: config.publicKey, epoch });
      }
      if (action === "test") {
        if (!config) return reply({ state: "disabled" }, 503);
        if (!uuid(body.device) || !uuid(body.id))
          return reply({ state: "invalid" }, 400);
        const state = await dep.rpc("vault_push_enqueue", {
          p_device: body.device,
          p_request: body.id,
          p_key: config.publicKey,
        });
        if (state !== "queued") return reply({ state });
        return reply({
          state: (await deliver(config, { p_request: body.id })) ?? state,
        });
      }
      if (!pushEndpoint(endpoint)) return reply({ state: "invalid" }, 400);
      if (action === "status" || action === "disable") {
        return reply(
          record(
            await dep.rpc("vault_push_device", {
              p_action: action,
              p_endpoint: endpoint,
            }),
          ),
        );
      }
      if (action !== "subscribe") return reply({ state: "invalid" }, 400);
      if (!config) return reply({ state: "disabled" }, 503);
      const { key, p256dh, auth, expires, epoch } = body;
      if (
        key !== config.publicKey ||
        !uuid(epoch) ||
        !pushKey(p256dh, 65, true) ||
        !pushKey(auth, 16) ||
        (expires !== null &&
          (typeof expires !== "number" ||
            !Number.isSafeInteger(expires) ||
            expires <= now() ||
            expires > 253402300799999))
      )
        return reply({ state: "invalid" }, 400);
      return reply(
        record(
          await dep.rpc("vault_push_device", {
            p_action: action,
            p_endpoint: endpoint,
            p_p256dh: p256dh,
            p_auth: auth,
            p_vapid_key: key,
            p_epoch: epoch,
            p_expires_at:
              expires === null ? null : new Date(expires).toISOString(),
          }),
        ),
      );
    } catch {
      return reply({ state: "unavailable" }, 503);
    }
  };
}
