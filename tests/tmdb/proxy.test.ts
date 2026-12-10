import { it, expect, vi } from "vitest";
import { createHandler } from "../../supabase/functions/tmdb/handler";
import { ownerAuthorization } from "../../supabase/functions/tmdb/auth";
import { imageUrl } from "../../src/services/tmdb";
const path = "https://edge.invalid/tmdb?";
const search = "op=search&kind=movie&query=Example&page=2";
function setup() {
  const api = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      page: 2,
      total_pages: 4,
      results: [{ id: 7, title: "Example", vote_average: 9 }],
    }),
  );
  const auth = vi.fn<typeof fetch>(async (input, init) => {
    const jwt = new Headers(init?.headers).get("authorization");
    if (String(input).endsWith("/auth/v1/user")) {
      if (jwt === "Bearer expired" || jwt === "Bearer invalid")
        return Response.json({ message: "Invalid session" }, { status: 401 });
      return Response.json({
        id: "synthetic",
        is_anonymous: jwt === "Bearer anon-user",
      });
    }
    if (!String(input).endsWith("/rpc/is_vault_owner"))
      throw Error("Unexpected request");
    return Response.json(jwt === "Bearer owner");
  });
  const handle = createHandler({
    fetch: api,
    token: () => "test-only",
    authorize: ownerAuthorization(
      "https://fixture.supabase.co",
      "test-only",
      auth,
    ),
  });
  const run = (params = search, jwt = "owner") =>
    handle(
      new Request(path + params, {
        headers: jwt ? { Authorization: "Bearer " + jwt } : {},
      }),
    );
  return { api, auth, run, handle };
}
it.each([
  ["", 401],
  ["invalid", 401],
  ["expired", 401],
  ["outsider", 403],
  ["anon-user", 403],
] as const)("rejects caller %s before provider lookup", async (jwt, status) => {
  const { api, run } = setup();
  expect((await run(search, jwt)).status).toBe(status);
  expect(api).not.toHaveBeenCalled();
});
it("authorizes even cache hits, pins upstream URL and strips unrelated fields", async () => {
  const { api, run } = setup(),
    res = await run();
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({
    page: 2,
    totalPages: 4,
    results: [{ kind: "movie", id: 7, date: null, poster: null }],
  });
  expect(String(api.mock.calls[0]?.[0])).toBe(
    "https://api.themoviedb.org/3/search/movie?language=en-US&query=Example&page=2&include_adult=false",
  );
  expect(await (await run()).text()).not.toContain("vote_average");
  expect((await run(search, "outsider")).status).toBe(403);
  expect(api).toHaveBeenCalledTimes(1);
});
it.each([
  "op=search&kind=person&query=x",
  "op=details&kind=tv&id=-7",
  "op=search&kind=tv&query=x&page=501",
  "op=search&kind=tv&query=+",
  "op=redirect",
  "op=details&kind=movie&id=4&id=5",
  "op=details&kind=movie&id=4&url=x",
])("rejects invalid parameters: %s", async (params) => {
  const { run, api } = setup();
  expect((await run(params)).status).toBe(400);
  expect(api).not.toHaveBeenCalled();
});
it("normalizes TV season metadata without inventing counts", async () => {
  const { api, run } = setup();
  api.mockResolvedValue(
    Response.json({
      id: 9,
      name: "Series",
      episode_run_time: [43],
      seasons: [{ season_number: 0, name: "Specials" }],
    }),
  );
  const data = await (await run("op=details&kind=tv&id=9")).json();
  expect(data).toMatchObject({
    runtime: 43,
    seasons: [
      { number: 0, name: "Specials", episodeCount: null, poster: null },
    ],
  });
  expect(imageUrl(null)).toBeNull();
  expect(imageUrl("//elsewhere")).toBeNull();
  expect(imageUrl("/poster.jpg")).toBe(
    "https://image.tmdb.org/t/p/w500/poster.jpg",
  );
});
it("sanitizes upstream failures and preserves rate-limit status", async () => {
  const { api, run } = setup();
  api.mockResolvedValueOnce(
    new Response("private", { status: 429, headers: { "retry-after": "9" } }),
  );
  const limited = await run();
  expect(limited.status).toBe(429);
  expect(limited.headers.get("retry-after")).toBe("9");
  expect((await run()).status).toBe(429);
  expect(api).toHaveBeenCalledTimes(1);
  const other = setup();
  other.api
    .mockResolvedValueOnce(new Response(null, { status: 500 }))
    .mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
  expect((await other.run()).status).toBe(502);
  expect((await other.run()).status).toBe(504);
});
it("bounds upstream calls per warm worker", async () => {
  const { api, run } = setup();
  api.mockImplementation(async () => new Response(null, { status: 404 }));
  for (let i = 0; i < 40; i++) expect((await run()).status).toBe(404);
  expect((await run()).status).toBe(429);
  expect(api).toHaveBeenCalledTimes(40);
});
it("reports the effective cooldown when a shorter concurrent 429 arrives later", async () => {
  const { api, run } = setup();
  const clock = vi.spyOn(Date, "now").mockReturnValue(10_000);
  const complete: Array<(response: Response) => void> = [];
  api.mockImplementation(
    () => new Promise((resolve) => complete.push(resolve)),
  );
  const first = run();
  try {
    await vi.waitFor(() => expect(complete).toHaveLength(1));
    const second = run();
    await vi.waitFor(() => expect(complete).toHaveLength(2));
    complete[0]!(
      new Response(null, {
        status: 429,
        headers: { "Retry-After": "30" },
      }),
    );
    const initial = await first;
    expect(initial.status).toBe(429);
    expect(initial.headers.get("Retry-After")).toBe("30");
    clock.mockReturnValue(12_000);
    complete[1]!(
      new Response(null, {
        status: 429,
        headers: { "Retry-After": "3" },
      }),
    );
    for (const response of [await second, await run()]) {
      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toBe("28");
    }
    expect(api).toHaveBeenCalledTimes(2);
  } finally {
    for (const finish of complete) finish(new Response(null, { status: 404 }));
    clock.mockRestore();
  }
});
it("restricts preflight origins", async () => {
  const { handle, auth } = setup();
  for (const [origin, status] of [
    ["https://zsoltikv.github.io", 204],
    ["https://unknown.example", 403],
  ] as const) {
    const r = await handle(
      new Request(path, { method: "OPTIONS", headers: { Origin: origin } }),
    );
    expect(r.status).toBe(status);
  }
  expect(auth).not.toHaveBeenCalled();
});
it("rejects oversized upstream bodies and allows a subsequent healthy response", async () => {
  const { api, run } = setup();
  api.mockResolvedValueOnce(
    Response.json({ overview: "x".repeat(512 * 1024) }),
  );
  expect((await run()).status).toBe(502);
  expect((await run()).status).toBe(200);
});
it("limits concurrent upstream responses and releases slots", async () => {
  const { api, run } = setup();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  api.mockImplementation(async () => {
    await pending;
    return new Response(null, { status: 404 });
  });
  const batch = Array.from({ length: 5 }, () => run());
  try {
    await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(4));
    expect((await Promise.race(batch)).status).toBe(429);
  } finally {
    release();
  }
  expect((await run()).status).toBe(404);
  await Promise.all(batch);
});
it("fails closed when the provider secret is absent", async () => {
  const api = vi.fn<typeof fetch>();
  const handle = createHandler({
    fetch: api,
    token: () => undefined,
    authorize: async () => 200,
  });
  const res = await handle(
    new Request(path + search, { headers: { Authorization: "Bearer owner" } }),
  );
  expect(res.status).toBe(503);
  expect(api).not.toHaveBeenCalled();
});
