import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, test, vi } from "vitest";

const scope = "https://example.test/vault/";
const asset = scope + "assets/index-hash.js";
const prefix = `vault-shell:${scope}:`;
const worker = readFileSync(
  new URL("../../pwa/worker.js", import.meta.url),
  "utf8",
);

function harness() {
  const handlers = new Map<string, (event: unknown) => void>();
  const addAll = vi.fn().mockResolvedValue(undefined);
  const old = prefix + "previous";
  const foreign = "vault-shell:https://example.test/other/:older";
  const current = prefix + "current";
  const caches = {
    open: vi.fn().mockResolvedValue({ addAll }),
    match: vi.fn().mockResolvedValue(undefined),
    keys: vi.fn().mockResolvedValue([old, current, foreign]),
    delete: vi.fn().mockResolvedValue(true),
  };
  const self = {
    registration: { scope },
    clients: { claim: vi.fn() },
    skipWaiting: vi.fn(),
    addEventListener: (name: string, handler: (event: unknown) => void) =>
      handlers.set(name, handler),
  };
  const fetch = vi.fn();
  runInNewContext(worker, {
    self,
    caches,
    fetch,
    URL,
    Request,
    Response,
    shell: { version: "current", assets: ["assets/index-hash.js"] },
  });
  const lifetime = (name: string) => {
    const waitUntil = vi.fn<(promise: Promise<void>) => void>();
    handlers.get(name)!({ waitUntil });
    return waitUntil.mock.calls[0]![0];
  };
  const dispatchFetch = (
    url: string,
    options: {
      mode?: string;
      destination?: string;
      method?: string;
      headers?: HeadersInit;
    } = {},
  ) => {
    const respondWith = vi.fn<(promise: Promise<Response>) => void>();
    handlers.get("fetch")!({
      request: {
        url,
        mode: "navigate",
        method: "GET",
        ...options,
        headers: new Headers(options.headers),
      },
      respondWith,
    });
    return respondWith.mock.calls[0]?.[0];
  };
  return { lifetime, dispatchFetch, caches, addAll, self, fetch, old, current };
}

test("precaches only build assets anonymously and waits until natural activation to retire old releases", async () => {
  const { lifetime, caches, addAll, self, current, old } = harness();
  await lifetime("install");
  expect(caches.open).toHaveBeenCalledWith(current);
  const requests: Request[] = addAll.mock.calls[0]![0];
  expect(requests.map((request) => request.url)).toEqual([asset]);
  expect(requests[0]).toMatchObject({
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
  });
  expect(self.skipWaiting).not.toHaveBeenCalled();
  expect(caches.delete).not.toHaveBeenCalled();
  expect(self.clients.claim).not.toHaveBeenCalled();
  await lifetime("activate");
  expect(caches.delete.mock.calls).toEqual([[old]]);
  expect(self.clients.claim).toHaveBeenCalledOnce();
});

test("an unsuccessful install discards only its failed cache", async () => {
  const { lifetime, caches, addAll, self, current } = harness();
  addAll.mockRejectedValueOnce(new Error("network"));
  await expect(lifetime("install")).rejects.toThrow("network");
  expect(caches.delete.mock.calls).toEqual([[current]]);
  expect(self.skipWaiting).not.toHaveBeenCalled();
});

test("loads fresh HTML online, serves a public offline notice and leaves other requests alone", async () => {
  const { dispatchFetch, caches, fetch, current } = harness();
  for (const url of [
    scope + "?code=fixture-only",
    scope + "?error=access_denied",
    scope + "private",
    "https://fixture.supabase.co/rest/v1/collection_entries",
    "https://provider.test/image.jpg",
  ]) {
    expect(dispatchFetch(url)).toBeUndefined();
  }
  expect(dispatchFetch(scope, { method: "POST" })).toBeUndefined();
  const script = { mode: "cors", destination: "script" };
  expect(dispatchFetch(asset + "?key=fixture", script)).toBeUndefined();
  expect(
    dispatchFetch(asset, {
      ...script,
      headers: { authorization: "Bearer fixture" },
    }),
  ).toBeUndefined();
  expect(
    dispatchFetch(asset, { ...script, headers: { apikey: "fixture" } }),
  ).toBeUndefined();
  expect(
    dispatchFetch(scope + "assets/new-release.js", script),
  ).toBeUndefined();
  expect(dispatchFetch(asset, { mode: "cors" })).toBeUndefined();
  expect(caches.match).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();

  const fresh = new Response("new document");
  fetch.mockResolvedValueOnce(fresh);
  expect(await dispatchFetch(scope)).toBe(fresh);
  expect(fetch).toHaveBeenCalledWith(expect.objectContaining({ url: scope }), {
    cache: "no-cache",
  });
  fetch.mockRejectedValueOnce(new Error("offline"));
  const fallback = await dispatchFetch(scope);
  expect(await fallback?.text()).toContain("needs a connection");
  expect(fallback?.headers.get("Cache-Control")).toBe("no-store");
  expect(caches.open).not.toHaveBeenCalled();

  const cached = new Response("script");
  caches.match.mockResolvedValueOnce(cached);
  expect(await dispatchFetch(asset, script)).toBe(cached);
  expect(caches.match).toHaveBeenCalledWith(
    expect.objectContaining({ url: asset }),
    { cacheName: current },
  );
  fetch.mockResolvedValueOnce(fresh);
  expect(await dispatchFetch(asset, script)).toBe(fresh);
});
