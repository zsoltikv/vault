import { expect, it, vi } from "vitest";
import { createHandler } from "../../supabase/functions/igdb/handler";
import { gameImageUrl } from "../../supabase/functions/igdb/contracts";
import { ownerAuthorization } from "../../supabase/functions/tmdb/auth";

const game = {
  id: 7,
  name: "Synthetic game",
  first_release_date: 86400,
  release_dates: [],
  cover: { image_id: "co123" },
  artworks: [{ image_id: "//invalid" }, { image_id: "ar123" }],
  genres: [{ name: "Puzzle" }, { name: "Puzzle" }],
  platforms: [{ name: "PC" }],
  external_games: [
    { external_game_source: 1, uid: "42" },
    { external_game_source: 1, uid: "42" },
    { external_game_source: 2, uid: "42" },
    { category: 1, uid: "99" },
  ],
};
const releaseRecord = {
  id: 12,
  game: 7,
  date_format: { id: 91, format: "YYYY MMMM DD" },
  date: 86400,
  platform: 6,
  release_region: 8,
};

function setup() {
  let time = 1700000000000;
  let tokens = 0;
  const advance = (ms: number) => {
    time += ms;
  };
  const oauth = vi.fn(async () =>
    Response.json({
      access_token: `synthetic-token-${++tokens}`,
      expires_in: 60,
      token_type: "bearer",
    }),
  );
  const games = vi.fn<typeof fetch>(async () => Response.json([game]));
  const releases = vi.fn<typeof fetch>(async () =>
    Response.json([releaseRecord]),
  );
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    if (url === "https://id.twitch.tv/oauth2/token") return oauth();
    if (url === "https://api.igdb.com/v4/games") return games(url, init);
    if (url === "https://api.igdb.com/v4/release_dates")
      return releases(url, init);
    throw new Error("Unexpected endpoint");
  });
  const auth = vi.fn<typeof fetch>(async (url, init) => {
    const bearer = new Headers(init?.headers).get("authorization");
    if (String(url).endsWith("/auth/v1/user")) {
      return bearer === "Bearer invalid"
        ? Response.json({ message: "Invalid session" }, { status: 401 })
        : Response.json({
            id: "synthetic",
            is_anonymous: bearer === "Bearer anonymous",
          });
    }
    if (!String(url).endsWith("/rpc/is_vault_owner"))
      throw new Error("Unexpected auth endpoint");
    return Response.json(bearer === "Bearer owner");
  });
  const persist = vi.fn<(game: unknown, date: string) => Promise<void>>(
    async () => {},
  );
  const handle = createHandler({
    authorize: ownerAuthorization(
      "https://fixture.supabase.co",
      "synthetic-key",
      auth,
    ),
    credentials: () => ({
      clientId: "synthetic-id",
      secret: "synthetic-secret",
    }),
    persist,
    fetch: fetcher,
    now: () => time,
  });
  const run = (params = "op=details&id=7", jwt = "owner", method = "GET") =>
    handle(
      new Request("https://edge.invalid/igdb?" + params, {
        method,
        headers: jwt ? { Authorization: "Bearer " + jwt } : {},
      }),
    );
  return { run, oauth, fetcher, games, releases, persist, advance };
}

it("authorizes reads and writes before access to upstream or persistence, including cached search", async () => {
  const { run, fetcher, persist } = setup();
  expect((await run(undefined, "")).status).toBe(401);
  expect((await run(undefined, "invalid")).status).toBe(401);
  expect((await run(undefined, "anonymous")).status).toBe(403);
  expect((await run("op=refresh&id=7", "outsider", "POST")).status).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
  expect(persist).not.toHaveBeenCalled();
  expect((await run("op=search&query=Example")).status).toBe(200);
  expect((await run("op=search&query=Example", "outsider")).status).toBe(403);
  expect((await run("op=search&query=Example")).status).toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it.each([
  "op=search&query=%22%3B",
  "op=search&query=x%5C",
  "op=search&query=%20",
  "op=search&query=x&page=26",
  "op=search&query=x&query=y",
  "op=details&id=7%3B",
  "op=details&id=7&url=elsewhere",
  "op=refresh&id=7",
])("rejects malformed or wrong-method request %s", async (params) => {
  const { run, fetcher } = setup();
  expect((await run(params)).status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});

it("honors a Twitch HTTP-date cooldown without sending game requests", async () => {
  const { run, oauth, games, advance } = setup();
  oauth.mockResolvedValueOnce(
    new Response(null, {
      status: 429,
      headers: { "Retry-After": new Date(1700000090000).toUTCString() },
    }),
  );
  const first = await run();
  expect(first.status).toBe(429);
  expect(first.headers.get("Retry-After")).toBe("90");
  advance(89_000);
  expect((await run()).headers.get("Retry-After")).toBe("1");
  expect(oauth).toHaveBeenCalledTimes(1);
  expect(games).not.toHaveBeenCalled();
  advance(1_000);
  expect((await run()).status).toBe(200);
});

it("coalesces token acquisition, expires early and reacquires after upstream 401", async () => {
  const { run, oauth, fetcher, games, advance } = setup();
  const results = await Promise.all([run(), run(), run()]);
  expect(results.map((result) => result.status)).toEqual([200, 200, 200]);
  expect(oauth).toHaveBeenCalledTimes(1);
  const init = fetcher.mock.calls[0]?.[1];
  expect(String(init?.body)).toBe(
    "client_id=synthetic-id&client_secret=synthetic-secret&grant_type=client_credentials",
  );
  expect(init?.redirect).toBe("error");
  expect(
    new Headers(games.mock.calls[0]?.[1]?.headers).get("authorization"),
  ).toBe("Bearer synthetic-token-1");
  advance(55000);
  games.mockResolvedValueOnce(
    new Response("secret upstream message", { status: 401 }),
  );
  const failed = await run();
  expect(failed.status).toBe(502);
  expect(await failed.text()).not.toContain("secret");
  expect(oauth).toHaveBeenCalledTimes(2);
  expect((await run()).status).toBe(200);
  expect(oauth).toHaveBeenCalledTimes(3);
});

it("does not cache failed token acquisition and uses a bounded cooldown", async () => {
  const { run, oauth, advance, games } = setup();
  oauth.mockResolvedValueOnce(
    Response.json({ access_token: "bad", expires_in: 0 }),
  );
  expect((await run()).status).toBe(502);
  expect((await run()).status).toBe(502);
  expect(oauth).toHaveBeenCalledTimes(1);
  expect(games).not.toHaveBeenCalled();
  advance(10000);
  expect((await run()).status).toBe(200);
});

it("normalizes game metadata and store IDs without treating them as collection aliases", async () => {
  const { run, games, persist, advance } = setup();
  games.mockImplementation(async () =>
    Response.json([{ ...game, release_dates: [12] }]),
  );
  const result = await run();
  const normalized = await result.json();
  expect(normalized).toEqual({
    id: 7,
    title: "Synthetic game",
    releasedAt: "1970-01-02",
    release: {
      precision: "day",
      value: "1970-01-02",
      sourceId: 12,
      platformId: 6,
      regionId: 8,
    },
    cover: "co123",
    overview: null,
    artwork: "ar123",
    genres: ["Puzzle"],
    platforms: ["PC"],
    externalGames: [
      { sourceId: 1, uid: "42" },
      { sourceId: 2, uid: "42" },
    ],
  });
  expect(gameImageUrl(normalized.artwork, "720p")).toContain(
    "/t_720p/ar123.jpg",
  );
  expect(gameImageUrl("//invalid", "cover_big")).toBeNull();
  expect(persist).not.toHaveBeenCalled();
  expect((await run("op=refresh&id=7", "owner", "POST")).status).toBe(200);
  expect(persist).toHaveBeenCalledWith(normalized, "2023-11-14T22:13:20.000Z");
  advance(1000);
  games.mockResolvedValueOnce(Response.json([{ ...game, id: 8 }]));
  expect((await run("op=refresh&id=7", "owner", "POST")).status).toBe(502);
  expect(persist).toHaveBeenCalledTimes(1);
});

it.each([
  ["all references missing", [12, 13], []],
  ["some references missing", [12, 13], [releaseRecord]],
  [
    "an unreferenced record",
    [12],
    [releaseRecord, { ...releaseRecord, id: 13 }],
  ],
  ["a record for another game", [12], [{ ...releaseRecord, game: 8 }]],
  [
    "conflicting duplicates",
    [12],
    [releaseRecord, { ...releaseRecord, date: 172800 }],
  ],
  ["an invalid release date", [12], [{ ...releaseRecord, date: "invalid" }]],
  ["an omitted relationship", undefined, []],
  ["an invalid relationship", null, []],
] as const)(
  "preserves the prior verified release when there is %s",
  async (_label, references, records) => {
    const { run, games, releases, persist } = setup();
    games.mockResolvedValueOnce(
      Response.json([{ ...game, release_dates: [12] }]),
    );
    const refresh = () => run("op=refresh&id=7", "owner", "POST");
    expect((await refresh()).status).toBe(200);
    const verified = persist.mock.calls[0]?.[0];
    expect(verified).toMatchObject({
      release: { precision: "day", value: "1970-01-02" },
    });

    games.mockResolvedValueOnce(
      Response.json([{ ...game, release_dates: references }]),
    );
    releases.mockResolvedValueOnce(Response.json(records));
    expect((await refresh()).status).toBe(502);
    expect(persist).toHaveBeenCalledTimes(1);
    expect(persist.mock.calls[0]?.[0]).toEqual(verified);
  },
);

it("accepts an explicit empty release set", async () => {
  const { run, releases, persist } = setup();
  expect((await run("op=refresh&id=7", "owner", "POST")).status).toBe(200);
  expect(persist).toHaveBeenCalledWith(
    expect.objectContaining({ release: null, releasedAt: null }),
    expect.any(String),
  );
  expect(releases).not.toHaveBeenCalled();
});

it("accepts identical duplicates without losing linked release IDs", async () => {
  const { run, games, releases, persist } = setup();
  games.mockResolvedValueOnce(
    Response.json([{ ...game, release_dates: [12, 13] }]),
  );
  releases.mockResolvedValueOnce(
    Response.json([
      releaseRecord,
      releaseRecord,
      { ...releaseRecord, id: 13, date: 172800 },
    ]),
  );
  expect((await run("op=refresh&id=7", "owner", "POST")).status).toBe(200);
  expect(persist).toHaveBeenCalledWith(
    expect.objectContaining({
      release: expect.objectContaining({ sourceId: 12 }),
    }),
    expect.any(String),
  );
});

it("bounds request frequency, respects upstream cooldown and sanitizes timeouts", async () => {
  const { run, games, advance } = setup();
  for (let i = 0; i < 4; i++) expect((await run()).status).toBe(200);
  expect((await run()).status).toBe(429);
  expect(games).toHaveBeenCalledTimes(4);
  advance(1000);
  games.mockResolvedValueOnce(
    new Response("private", { status: 429, headers: { "Retry-After": "9" } }),
  );
  expect((await run()).headers.get("Retry-After")).toBe("9");
  expect((await run()).status).toBe(429);
  advance(9000);
  games.mockRejectedValueOnce(new DOMException("private", "TimeoutError"));
  const response = await run();
  expect(response.status).toBe(504);
  expect(await response.text()).not.toContain("private");
});

it("paginates bounded search results and rejects oversized provider responses", async () => {
  const { run, games } = setup();
  games.mockResolvedValueOnce(
    Response.json(
      Array.from({ length: 21 }, (_, index) => ({ ...game, id: index + 1 })),
    ),
  );
  const search = await run("op=search&query=Example&page=2");
  const data = await search.json();
  expect(data).toMatchObject({ page: 2, hasMore: true });
  expect(data.results).toHaveLength(20);
  expect(games.mock.calls[0]?.[1]?.body).toContain("limit 21; offset 20;");
  games.mockResolvedValueOnce(new Response("x".repeat(513 * 1024)));
  expect((await run()).status).toBe(502);
});

it.each([
  ["YYYY MMMM DD", "day", "2028-02-29", "2028-02-29"],
  ["YYYY MMMM", "month", "2028-02", null],
  ["YYYY Q1", "quarter", "2028-Q1", null],
  ["YYYY", "year", "2028", null],
  ["TBD", "tbd", null, null],
] as const)(
  "returns and persists %s without inferring a Steam date",
  async (format, precision, value, releasedAt) => {
    const { run, games, releases, persist } = setup();
    games.mockResolvedValueOnce(
      Response.json([{ ...game, release_dates: [12] }]),
    );
    releases.mockResolvedValueOnce(
      Response.json([
        {
          id: 12,
          game: 7,
          date_format: { format },
          y: 2028,
          m: 2,
          d: 29,
          platform: 6,
          release_region: 8,
        },
      ]),
    );
    const response = await run("op=refresh&id=7", "owner", "POST");
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({
      releasedAt,
      release: { precision, value, sourceId: 12, platformId: 6, regionId: 8 },
    });
    expect(persist).toHaveBeenCalledWith(result, expect.any(String));
    expect(releases.mock.calls[0]?.[1]?.body).toContain(
      "date_format.format,date,y,m,d,platform,release_region",
    );
  },
);

it("keeps details readable on missing references but never persists that fallback", async () => {
  const { run, games, releases, persist } = setup();
  games.mockImplementation(async () =>
    Response.json([{ ...game, release_dates: undefined }]),
  );
  const response = await run();
  expect(response.status).toBe(200);
  const fallback = await response.json();
  expect(fallback).toMatchObject({
    title: game.name,
    releasedAt: "1970-01-02",
  });
  expect(fallback).not.toHaveProperty("release");
  expect((await run("op=refresh&id=7", "owner", "POST")).status).toBe(502);
  expect(releases).not.toHaveBeenCalled();
  expect(persist).not.toHaveBeenCalled();
});

it("keeps a release lookup cooldown even when the detail read falls back", async () => {
  const { run, games, releases, persist, advance } = setup();
  games.mockImplementation(async () =>
    Response.json([{ ...game, release_dates: [12] }]),
  );
  releases.mockResolvedValueOnce(
    new Response("private", { status: 429, headers: { "Retry-After": "9" } }),
  );
  const detail = await run();
  expect(detail.status).toBe(200);
  expect(await detail.json()).not.toHaveProperty("release");
  const refresh = () => run("op=refresh&id=7", "owner", "POST");
  const blocked = await refresh();
  expect(blocked.status).toBe(429);
  expect(blocked.headers.get("Retry-After")).toBe("9");
  expect(games).toHaveBeenCalledTimes(1);
  expect(persist).not.toHaveBeenCalled();
  advance(9000);
  expect((await refresh()).status).toBe(200);
  expect(persist).toHaveBeenCalledTimes(1);
});

it("does not fan out search results into release lookups", async () => {
  const { run, games, releases, persist } = setup();
  games.mockResolvedValueOnce(
    Response.json([{ ...game, release_dates: [12] }]),
  );
  const result = await run("op=search&query=Example");
  expect((await result.json()).results[0]).not.toHaveProperty("release");
  expect(releases).not.toHaveBeenCalled();
  expect(persist).not.toHaveBeenCalled();
});
