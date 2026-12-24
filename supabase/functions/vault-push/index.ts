import { releaseReader } from "./releases.ts";
import { createClient } from "@supabase/supabase-js";
import webPush from "web-push";
import { ownerAuthorization } from "../tmdb/auth.ts";
import { postPush, pushKey, pushPayload } from "./delivery.ts";
import { createPushHandler } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const stagingOrigin = Deno.env.get("VAULT_PUSH_STAGING_ORIGIN");
const db =
  url &&
  serviceKey &&
  createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

Deno.serve(
  createPushHandler({
    authorize: ownerAuthorization(url, Deno.env.get("SUPABASE_ANON_KEY")),
    ...(stagingOrigin &&
      /^https:\/\/[a-z0-9.-]+$/.test(stagingOrigin) && { stagingOrigin }),
    config: () => {
      if (Deno.env.get("VAULT_PUSH_ENABLED") !== "true") return null;
      const publicKey = Deno.env.get("VAULT_PUSH_PUBLIC_KEY");
      const privateKey = Deno.env.get("VAULT_PUSH_PRIVATE_KEY");
      const subject = Deno.env.get("VAULT_PUSH_CONTACT");
      if (
        !pushKey(publicKey, 65, true) ||
        !pushKey(privateKey, 32) ||
        !subject ||
        !/^(mailto:|https:\/\/)[^\s]+$/.test(subject)
      )
        return null;
      return { publicKey, privateKey, subject };
    },
    releaseSecret: () =>
      Deno.env.get("VAULT_RELEASE_ENABLED") === "true"
        ? Deno.env.get("VAULT_RELEASE_SECRET")
        : undefined,
    observe: releaseReader(fetch, () => ({
      clientId: Deno.env.get("IGDB_CLIENT_ID"),
      secret: Deno.env.get("IGDB_CLIENT_SECRET"),
      store: Deno.env.get("VAULT_STEAM_STORE_VERIFIED") === "true",
    })),
    retrySecret: () => Deno.env.get("VAULT_PUSH_RETRY_SECRET"),
    async rpc(name, args) {
      if (!db) throw new Error("Push storage unavailable");
      const { data, error } = await db
        .rpc(name, args)
        .abortSignal(AbortSignal.timeout(5000));
      if (error) throw new Error("Push storage unavailable");
      return data;
    },
    send: (claim, config) =>
      postPush(
        claim,
        () => {
          const { headers, body } = webPush.generateRequestDetails(
            {
              endpoint: claim.endpoint,
              keys: { p256dh: claim.p256dh, auth: claim.auth },
            },
            pushPayload(claim),
            {
              vapidDetails: config,
              TTL: claim.ttl,
              contentEncoding: "aes128gcm",
              urgency: "high",
              topic: claim.id.replaceAll("-", ""),
            },
          );
          return { headers, body: body && new Uint8Array(body) };
        },
        fetch,
      ),
  }),
);
