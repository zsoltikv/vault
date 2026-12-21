import { expect, it, vi } from "vitest";
import {
  postPush,
  pushEndpoint,
} from "../../supabase/functions/vault-push/delivery";
import { createPushHandler } from "../../supabase/functions/vault-push/handler";

const id = "10000000-0000-4000-8000-000000000001";
const endpoint = "https://fcm.googleapis.com/fcm/send/synthetic";
const claim = { id, claim: id, endpoint, p256dh: "", auth: "", ttl: 60 };
const config = {
  publicKey: "fixture-public",
  privateKey: "fixture-private",
  subject: "mailto:fixture@example.com",
};

it("requires owner access and does not send while disabled", async () => {
  const authorize = vi.fn(async () => 403);
  const rpc = vi.fn();
  const send = vi.fn();
  const request = () =>
    new Request("https://edge.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer fixture" },
      body: JSON.stringify({ action: "test", id, device: id }),
    });
  const handler = createPushHandler({
    authorize,
    rpc,
    send,
    config: () => null,
    retrySecret: () => undefined,
  });
  expect((await handler(request())).status).toBe(403);
  authorize.mockResolvedValue(200);
  expect((await handler(request())).status).toBe(503);
  expect(rpc).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it("uses the stored claim and never exposes provider keys or errors", async () => {
  const rpc = vi
    .fn()
    .mockResolvedValueOnce("queued")
    .mockResolvedValueOnce({ id, claim: id })
    .mockResolvedValueOnce(claim)
    .mockResolvedValueOnce("accepted");
  const send = vi.fn().mockResolvedValue({ result: "accepted" });
  const result = await createPushHandler({
    authorize: async () => 200,
    rpc,
    send,
    config: () => config,
    retrySecret: () => undefined,
  })(
    new Request("https://edge.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer fixture" },
      body: JSON.stringify({
        action: "test",
        id,
        device: id,
        endpoint: "https://invalid.example/",
      }),
    }),
  );
  expect(await result.json()).toEqual({ state: "accepted" });
  expect(result.headers.get("Cache-Control")).toBe("no-store");
  expect(send).toHaveBeenCalledExactlyOnceWith(claim, config);
  expect(rpc).toHaveBeenNthCalledWith(3, "vault_push_start", {
    p_id: id,
    p_claim: id,
    p_key: config.publicKey,
  });
  expect(rpc).toHaveBeenLastCalledWith("vault_push_finish", {
    p_id: id,
    p_claim: id,
    p_result: "accepted",
    p_retry_seconds: 0,
  });
});

it.each([
  "https://fcm.googleapis.com.example/fcm/send/synthetic",
  "https://fcm.googleapis.com@invalid.example/path",
  "https://127.0.0.1/path",
  "https://fcm.googleapis.com:444/path",
  "http://fcm.googleapis.com/path",
])("rejects an untrusted push endpoint %s", (value) => {
  expect(pushEndpoint(value)).toBe(false);
});

it.each([
  [201, { result: "accepted" }],
  [410, { result: "gone" }],
  [429, { result: "retry", delay: 120 }],
  [503, { result: "unconfirmed", delay: 120 }],
  [502, { result: "unconfirmed" }],
])(
  "classifies a provider %i without following redirects",
  async (status, outcome) => {
    const transport = vi.fn<typeof fetch>(
      async () =>
        new Response(null, {
          status,
          headers:
            status === 429 || status === 503 ? { "Retry-After": "120" } : {},
        }),
    );
    expect(
      await postPush(
        claim,
        () => ({ headers: {}, body: "synthetic" }),
        transport,
      ),
    ).toEqual(outcome);
    expect(transport).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      expect.objectContaining({ redirect: "error" }),
    );
  },
);

it("accepts only a fresh signed retry tick and never enqueues from the retry path", async () => {
  const { createHmac } = await import("node:crypto");
  const now = 1760000000000;
  const secret = "a".repeat(64);
  const stamp = String(now / 1000);
  const signature = createHmac("sha256", secret)
    .update("vault-push-retry:" + stamp)
    .digest("hex");
  const rpc = vi.fn().mockResolvedValue(null);
  const retry = createPushHandler({
    authorize: async () => 403,
    rpc,
    send: vi.fn(),
    config: () => config,
    retrySecret: () => secret,
    now: () => now,
  });
  const request = (time: string, sig: string, origin?: string) =>
    new Request("https://edge.invalid/?retry", {
      method: "POST",
      body: "{}",
      headers: {
        "x-vault-push-time": time,
        "x-vault-push-signature": sig,
        ...(origin ? { Origin: origin } : {}),
      },
    });
  expect((await retry(request(stamp, "b".repeat(64)))).status).toBe(401);
  expect(
    (await retry(request(String(now / 1000 - 121), signature))).status,
  ).toBe(401);
  expect(
    (await retry(request(stamp, signature, "https://zsoltikv.github.io")))
      .status,
  ).toBe(400);
  expect(await (await retry(request(stamp, signature))).json()).toEqual({
    state: "idle",
  });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("vault_push_claim", {
    p_key: config.publicKey,
    p_tick: Number(stamp),
  });
});

it("does not call the provider after a reserved test loses start authorization", async () => {
  const rpc = vi
    .fn()
    .mockResolvedValueOnce("queued")
    .mockResolvedValueOnce({ id, claim: id })
    .mockResolvedValueOnce("inactive");
  const send = vi.fn();
  const response = await createPushHandler({
    authorize: async () => 200,
    rpc,
    send,
    config: () => config,
    retrySecret: () => undefined,
  })(
    new Request("https://edge.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer fixture" },
      body: JSON.stringify({ action: "test", id, device: id }),
    }),
  );
  expect(await response.json()).toEqual({ state: "inactive" });
  expect(rpc).toHaveBeenLastCalledWith("vault_push_start", {
    p_id: id,
    p_claim: id,
    p_key: config.publicKey,
  });
  expect(send).not.toHaveBeenCalled();
});
