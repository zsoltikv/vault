import { expect, it, vi } from "vitest";
import { ownerAuthorization } from "../../supabase/functions/tmdb/auth";
import { createHandler } from "../../supabase/functions/steam/handler";

const apiKey = "f".repeat(32);
const steamId64 = "9".repeat(17);
const hash = "a".repeat(40);
const profile = {
  response: {
    players: [
      {
        steamid: steamId64,
        personaname: "Fixture",
        avatarfull: `https://avatars.steamstatic.com/${hash}_full.jpg`,
        profileurl: `https://steamcommunity.com/profiles/${steamId64}`,
      },
    ],
  },
};
const fixtures: Record<string, unknown> = {
  GetPlayerSummaries: profile,
  GetOwnedGames: {
    response: {
      game_count: 1,
      games: [
        {
          appid: 42,
          name: "Fixture game",
          img_icon_url: hash,
          playtime_forever: 0,
          playtime_linux_forever: 4,
          rtime_last_played: 0,
        },
      ],
    },
  },
  GetRecentlyPlayedGames: { response: { total_count: 0 } },
  GetPlayerAchievements: {
    playerstats: {
      steamID: steamId64,
      success: true,
      achievements: [
        { apiname: "locked", achieved: 0, unlocktime: 0 },
        { apiname: "unlocked", achieved: 1, unlocktime: 100 },
        { apiname: "unknown_time", achieved: 1 },
      ],
    },
  },
  GetSchemaForGame: {
    game: {
      gameName: "Fixture game",
      availableGameStats: {
        achievements: [
          {
            name: "locked",
            hidden: 0,
            icon: `https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/42/${hash}.jpg`,
            icongray: "https://wrong.invalid/unsafe.jpg?token=hidden",
          },
        ],
        stats: [{ name: "score" }],
      },
    },
  },
  GetGlobalAchievementPercentagesForApp: {
    achievementpercentages: {
      achievements: [{ name: "locked", percent: "0.0" }, { name: "unknown" }],
    },
  },
  GetUserStatsForGame: {
    playerstats: {
      steamID: steamId64,
      stats: [
        { name: "score", value: 0 },
        { name: "delta", value: -1.5 },
        { name: "unknown" },
      ],
    },
  },
};

function setup() {
  let time = 1700000000000;
  const upstream = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    const fixture = fixtures[url.pathname.split("/")[2] ?? ""];
    if (url.origin !== "https://api.steampowered.com" || !fixture)
      throw new Error("Unexpected provider endpoint");
    return Response.json(fixture);
  });
  const auth = vi.fn<typeof fetch>(async (url, init) => {
    const token = new Headers(init?.headers).get("authorization");
    if (String(url).endsWith("/auth/v1/user")) {
      return token === "Bearer invalid"
        ? Response.json(
            { message: `raw security error ${apiKey}` },
            { status: 401 },
          )
        : Response.json({
            id: "fixture-user",
            is_anonymous: token === "Bearer anonymous",
          });
    }
    if (!String(url).endsWith("/rpc/is_vault_owner"))
      throw new Error("Unexpected auth endpoint");
    return Response.json(token === "Bearer owner");
  });
  const credentials = vi.fn((): { apiKey?: string; steamId64?: string } => ({
    apiKey,
    steamId64,
  }));
  const handle = createHandler({
    authorize: ownerAuthorization(
      "https://fixture.supabase.co",
      "fixture-key",
      auth,
    ),
    credentials,
    fetch: upstream,
    now: () => time,
  });
  const run = (query = "op=profile", token = "owner", method = "GET") =>
    handle(
      new Request("https://edge.invalid/steam?" + query, {
        method,
        headers: token ? { Authorization: "Bearer " + token } : {},
      }),
    );
  return {
    run,
    auth,
    credentials,
    upstream,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

it("validates the JWT and owner before touching Steam secrets, upstream or a warm cache", async () => {
  const { run, auth, credentials, upstream } = setup();
  expect((await run(undefined, "")).status).toBe(401);
  expect(auth).not.toHaveBeenCalled();
  const invalid = await run(undefined, "invalid");
  expect(invalid.status).toBe(401);
  expect(await invalid.json()).toEqual({ error: "Invalid session" });
  expect((await run(undefined, "anonymous")).status).toBe(403);
  expect((await run(undefined, "outsider")).status).toBe(403);
  expect(credentials).not.toHaveBeenCalled();
  expect(upstream).not.toHaveBeenCalled();
  const allowed = await run();
  expect(allowed.status).toBe(200);
  expect(allowed.headers.get("Cache-Control")).toBe("no-store");
  expect(await allowed.json()).toEqual({
    displayName: "Fixture",
    avatarUrl: `https://avatars.steamstatic.com/${hash}_full.jpg`,
  });
  expect((await run(undefined, "outsider")).status).toBe(403);
  expect(credentials).toHaveBeenCalledTimes(1);
  expect((await run()).status).toBe(200);
  expect(upstream).toHaveBeenCalledTimes(1);
});

it("accepts only read operations and strict AppIDs, never an account or endpoint override", async () => {
  const { run, credentials, upstream } = setup();
  for (const query of [
    "",
    "op=unknown",
    "op=profile&op=profile",
    "op=library&steamid=42",
    "op=profile&appId=42",
    "op=stats&appId=42&steamids=42",
    "op=schema&appId=42&url=https://other.invalid",
    "op=rarity&appId=42&appId=43",
    "op=achievements",
    "op=stats&appId=4294967296",
    "op=stats&appId=0",
    "op=stats&appId=01",
    "op=stats&appId=42e0",
    "op=stats&appId=%2B42",
  ])
    expect((await run(query)).status, query).toBe(400);
  expect((await run("op=profile", "owner", "POST")).status).toBe(405);
  expect(credentials).not.toHaveBeenCalled();
  expect(upstream).not.toHaveBeenCalled();
  expect((await run("op=stats&appId=4294967295")).status).toBe(200);
});

it("uses the configured identity, fixed endpoints and allowlisted response fields", async () => {
  const { run, upstream } = setup();
  const ops = [
    "profile",
    "library",
    "recent",
    "achievements",
    "schema",
    "rarity",
    "stats",
  ];
  for (const [index, op] of ops.entries()) {
    const result = await run("op=" + op + (index >= 3 ? "&appId=42" : ""));
    expect(result.status).toBe(200);
    const body = await result.text();
    expect(body).not.toContain(apiKey);
    expect(body).not.toContain(steamId64);
    expect(body).not.toContain("wrong.invalid");
    const [input, init] = upstream.mock.calls[index]!;
    const url = new URL(String(input));
    expect(url.origin).toBe("https://api.steampowered.com");
    expect(url.pathname.split("/")[2]).toBe(Object.keys(fixtures)[index]);
    expect(url.searchParams.has("key")).toBe(false);
    expect(new Headers(init?.headers).get("x-webapi-key")).toBe(
      op === "rarity" ? null : apiKey,
    );
    expect(
      url.searchParams.get(op === "profile" ? "steamids" : "steamid"),
    ).toBe([0, 1, 2, 3, 6].includes(index) ? steamId64 : null);
    expect(url.searchParams.get(op === "rarity" ? "gameid" : "appid")).toBe(
      index >= 3 ? "42" : null,
    );
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).has("authorization")).toBe(false);
  }
  const library = new URL(String(upstream.mock.calls[1]?.[0]));
  expect(library.searchParams.get("include_played_free_games")).toBe("1");
});

it("keeps explicit zero, locked progress, missing fields and empty lists distinct", async () => {
  const { run, upstream } = setup();
  const json = async (op: string) => (await run("op=" + op)).json();
  expect(await json("library")).toEqual({
    count: 1,
    games: [
      {
        appId: 42,
        title: "Fixture game",
        iconUrl: `https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/42/${hash}.jpg`,
        totalMinutes: 0,
        recentMinutes: null,
        windowsMinutes: null,
        linuxMinutes: 4,
        macosMinutes: null,
        deckMinutes: null,
        lastPlayedUnixSeconds: 0,
      },
    ],
  });
  expect(await json("recent")).toEqual({ count: 0, games: [] });
  expect(await json("achievements&appId=42")).toEqual({
    achievements: [
      { key: "locked", unlocked: false, unlockedAtUnixSeconds: null },
      { key: "unlocked", unlocked: true, unlockedAtUnixSeconds: 100 },
      { key: "unknown_time", unlocked: true, unlockedAtUnixSeconds: null },
    ],
  });
  expect(await json("schema&appId=42")).toEqual({
    title: "Fixture game",
    achievements: [
      {
        key: "locked",
        name: null,
        description: null,
        hidden: false,
        iconUrl: `https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/42/${hash}.jpg`,
        lockedIconUrl: null,
      },
    ],
    stats: [{ key: "score", name: null }],
  });
  expect(await json("rarity&appId=42")).toEqual({
    achievements: [
      { key: "locked", percent: 0 },
      { key: "unknown", percent: null },
    ],
  });
  expect(await json("stats&appId=42")).toEqual({
    stats: [
      { key: "score", value: 0 },
      { key: "delta", value: -1.5 },
      { key: "unknown", value: null },
    ],
  });
  upstream.mockResolvedValueOnce(
    Response.json({ playerstats: { steamID: steamId64 } }),
  );
  expect(await json("stats&appId=43")).toEqual({ stats: null });
});

it("does not mistake privacy or unsupported data for an empty observed library, or cache failures", async () => {
  const { run, upstream } = setup();
  upstream.mockResolvedValueOnce(Response.json({ response: {} }));
  upstream.mockResolvedValueOnce(
    new Response("Private account details", { status: 403 }),
  );
  upstream.mockResolvedValueOnce(
    Response.json({
      playerstats: { success: false, error: "Private account details" },
    }),
  );
  for (const op of ["library", "library", "achievements&appId=42"]) {
    const result = await run("op=" + op);
    expect(result.status).toBe(404);
    expect(await result.json()).toEqual({
      error: "Steam data unavailable or private",
    });
  }
  expect((await run("op=library")).status).toBe(200);
});

it("sanitizes credentials, sensitive URLs and malformed or failed upstream responses", async () => {
  const { run, upstream, credentials } = setup();
  credentials.mockReturnValueOnce({ apiKey });
  expect((await run()).status).toBe(503);
  expect(upstream).not.toHaveBeenCalled();
  upstream.mockRejectedValueOnce(
    new Error(
      `https://api.steampowered.com/?key=${apiKey}&steamid=${steamId64}`,
    ),
  );
  upstream.mockResolvedValueOnce(new Response(apiKey, { status: 401 }));
  upstream.mockResolvedValueOnce(new Response(apiKey, { status: 503 }));
  upstream.mockResolvedValueOnce(new Response("<not-json>"));
  upstream.mockResolvedValueOnce(new Response(" ".repeat(4 * 1024 * 1024 + 1)));
  upstream.mockResolvedValueOnce(
    Response.json({ response: { players: [{ steamid: "wrong" }] } }),
  );
  upstream.mockResolvedValueOnce(
    Response.json({
      response: { players: [{ steamid: steamId64, personaname: apiKey }] },
    }),
  );
  upstream.mockResolvedValueOnce(
    Response.json({ response: { game_count: 2, games: [{ appid: 42 }] } }),
  );
  for (const op of [...Array<string>(7).fill("profile"), "library"]) {
    const result = await run("op=" + op);
    expect(result.status).toBe(502);
    expect(await result.json()).toEqual({ error: "Steam service unavailable" });
  }
  expect((await run()).status).toBe(200);
});

it("sets a deadline covering upstream fetch and body reading and sanitizes timeout errors", async () => {
  const { run, upstream } = setup();
  const deadline = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const nativeTimeout = timeout.getMockImplementation();
  timeout.mockImplementation((ms) =>
    ms === 6000
      ? deadline.signal
      : (nativeTimeout?.(ms) ?? new AbortController().signal),
  );
  upstream.mockImplementationOnce(
    async (_input, init) =>
      new Response(
        new ReadableStream({
          start(controller) {
            init?.signal?.addEventListener("abort", () =>
              controller.error(init.signal?.reason),
            );
            controller.enqueue(new TextEncoder().encode('{"response":'));
            deadline.abort(new DOMException(apiKey, "TimeoutError"));
          },
        }),
      ),
  );
  try {
    const result = await run();
    expect(timeout).toHaveBeenCalledWith(6000);
    expect(result.status).toBe(504);
    expect(await result.json()).toEqual({ error: "Steam request timed out" });
    expect((await run()).status).toBe(200);
  } finally {
    timeout.mockRestore();
  }
});

it("coalesces requests, expires cached data and honors upstream cooldown without retrying", async () => {
  const { run, upstream, advance } = setup();
  expect(
    (await Promise.all([run(), run()])).map((result) => result.status),
  ).toEqual([200, 200]);
  expect(upstream).toHaveBeenCalledTimes(1);
  advance(300000);
  upstream.mockResolvedValueOnce(
    new Response(apiKey, {
      status: 429,
      headers: {
        "Retry-After": new Date(1700000315000).toUTCString(),
      },
    }),
  );
  const limited = await run();
  expect(limited.status).toBe(429);
  expect(limited.headers.get("Retry-After")).toBe("15");
  expect(await limited.json()).toEqual({ error: "Steam rate limit reached" });
  const other = await run("op=library");
  expect(other.status).toBe(429);
  expect(upstream).toHaveBeenCalledTimes(2);
  advance(15000);
  expect((await run()).status).toBe(200);
});

it("caps distinct concurrent requests and total dispatches in the rolling minute", async () => {
  const { run, upstream, advance } = setup();
  const release: Array<(response: Response) => void> = [];
  let started!: () => void;
  const fourStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  for (let i = 0; i < 4; i++)
    upstream.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          release.push(resolve);
          if (release.length === 4) started();
        }),
    );
  const calls = Array.from({ length: 4 }, (_, i) =>
    run("op=stats&appId=" + (i + 1)),
  );
  await fourStarted;
  expect((await run("op=stats&appId=5")).status).toBe(429);
  for (const finish of release)
    finish(Response.json(fixtures.GetUserStatsForGame));
  await Promise.all(calls);
  for (let id = 5; id <= 30; id++)
    expect((await run("op=stats&appId=" + id)).status).toBe(200);
  const limited = await run("op=stats&appId=31");
  expect(limited.status).toBe(429);
  expect(limited.headers.get("Retry-After")).toBe("60");
  expect(upstream).toHaveBeenCalledTimes(30);
  advance(60000);
  expect((await run("op=stats&appId=31")).status).toBe(200);
});
