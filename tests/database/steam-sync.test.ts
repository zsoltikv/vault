import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createHandler } from "../../supabase/functions/steam/handler";
import { createSteamMapper } from "../../supabase/functions/steam/mapping";
import type { SteamSync } from "../../supabase/functions/steam/sync";
import { ownerAuthorization } from "../../supabase/functions/tmdb/auth";

const db = new PGlite();
const steamId = "10000000000000001";
const owner = "00000000-0000-4000-8000-000000000001";
const hash = "a".repeat(40);
const icon = (id: number) =>
  `https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/${id}/${hash}.jpg`;
const queryRole = <T>(role: string, sql: string, args: unknown[] = []) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role " + role);
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
      owner,
    ]);
    return (await tx.query<T>(sql, args)).rows;
  });
type Args = Parameters<SteamSync["rpc"]>[0];
type SyncResult = {
  state?: string;
  runId: string;
  lease: string;
  cursor: number;
  processed: number;
};
const rpc = async (args: Args, role = "service_role") => {
  const [row] = await queryRole<{ result: SyncResult }>(
    role,
    "select public.steam_library_sync($1,$2,$3,$4,$5,$6,$7,$8) as result",
    [
      args.p_action,
      args.p_steam_id,
      args.p_run ?? null,
      args.p_lease ?? null,
      args.p_cursor ?? null,
      args.p_snapshot ?? null,
      args.p_total ?? null,
      args.p_batch ? JSON.stringify(args.p_batch) : null,
    ],
  );
  return row!.result;
};

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create table auth.identities(user_id uuid references auth.users, provider text, provider_id text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
  for (const migration of [
    "202612050001_private_core",
    "202612060001_tmdb_metadata",
    "202612080001_collection_contexts",
    "202612080002_igdb_metadata",
    "202612080003_steam_architecture",
    "202612080004_steam_library_sync",
    "202612080005_steam_playtime_activity",
  ])
    await db.exec(
      await readFile(`supabase/migrations/${migration}.sql`, "utf8"),
    );
  await db.exec(`insert into vault_private.owner_identity(github_id) values ('101');
    begin; insert into auth.users values ('${owner}');
    insert into auth.identities values ('${owner}','github','101'); commit;`);
  await queryRole(
    "authenticated",
    `select public.add_collection_entry('game','Manual fixture','Playing','igdb','51');
    `.trim(),
  );
  await queryRole(
    "authenticated",
    `with entry as (
      insert into collection_entries (kind, title, status, primary_provider, primary_external_id, collection_context)
      select 'game', context || ' fixture', 'Backlog', 'igdb', '51', context
        from (values ('steam'), ('xbox')) as platform(context)
      returning id,kind,collection_context
    )
    insert into external_identifiers (entry_id,kind,collection_context,provider,external_id)
    select id,kind,collection_context,'igdb','51' from entry`,
  );
}, 30000);
beforeEach(async () => {
  await db.exec(
    "truncate public.steam_profile cascade; delete from public.igdb_metadata",
  );
});
afterAll(() => db.close());

const claim = { p_action: "claim", p_steam_id: steamId } as const;
const missing = (app_id: number) => ({ app_id, mapping: "missing" });
const commit = (run: SyncResult, batch: unknown[], total = 1): Args => ({
  p_action: "commit",
  p_steam_id: steamId,
  p_run: run.runId,
  p_lease: run.lease,
  p_cursor: run.cursor,
  p_batch: batch,
  p_snapshot: "b".repeat(64),
  p_total: total,
});

it("limits RPC access to the server role and fences competing, stale and wrong-account writes", async () => {
  await expect(rpc(claim, "anon")).rejects.toThrow(/permission denied/);
  await expect(rpc(claim, "authenticated")).rejects.toThrow(
    /permission denied/,
  );
  const claims = await Promise.all([rpc(claim), rpc(claim)]);
  expect(claims.filter((result) => result.state === "busy")).toEqual([
    { state: "busy" },
  ]);
  const first = claims.find((result) => result.lease)!;
  await db.query(
    "update steam_sync_runs set checkpoint = jsonb_set(checkpoint, '{leaseUntil}', to_jsonb(now() - interval '1 second'))",
  );
  const second = await rpc(claim);
  expect(second.runId).toBe(first.runId);
  expect(second.lease).not.toBe(first.lease);
  const batch = [missing(1)];
  expect(await rpc(commit(first, batch))).toEqual({ state: "stale" });
  expect(await rpc({ ...commit(second, batch), p_cursor: 1 })).toEqual({
    state: "stale",
  });
  expect(
    await rpc({ ...commit(second, batch), p_steam_id: "10000000000000002" }),
  ).toEqual({ state: "stale" });
  expect(await rpc(commit(second, batch))).toMatchObject({
    state: "succeeded",
    processed: 1,
  });
  expect(await rpc(commit(second, batch))).toEqual({ state: "stale" });
  await expect(
    queryRole("authenticated", "update steam_library set icon_url = null"),
  ).rejects.toThrow(/permission denied/);
});

it("rolls back library, catalog and cursor together and preserves statuses and omitted fields on retry", async () => {
  const run = await rpc(claim);
  const mapped = {
    app_id: 1,
    title: "Steam title",
    icon_url: icon(1),
    mapping: "matched",
    igdb_id: 51,
    metadata: { id: 51, title: "Canonical title" },
  };
  await expect(
    rpc(commit(run, [mapped, { ...missing(2), icon_url: icon(1) }], 2)),
  ).rejects.toThrow(/check constraint/);
  expect((await db.query("select app_id from steam_library")).rows).toEqual([]);
  expect((await db.query("select igdb_id from igdb_metadata")).rows).toEqual(
    [],
  );
  expect(
    (
      await db.query(
        "select checkpoint->>'cursor' as cursor from steam_sync_runs",
      )
    ).rows,
  ).toEqual([{ cursor: "0" }]);
  expect(await rpc(commit(run, [mapped], 2))).toMatchObject({
    state: "running",
    processed: 1,
  });
  const resumed = await rpc(claim);
  expect(resumed).toMatchObject({ runId: run.runId, cursor: 1, processed: 1 });
  expect(await rpc(commit(resumed, [missing(2)], 2))).toMatchObject({
    state: "succeeded",
    processed: 2,
  });
  await queryRole(
    "authenticated",
    "update steam_library set status='Playing' where app_id=1",
  );
  await rpc(commit(await rpc(claim), [missing(1)]));
  expect(
    await queryRole(
      "authenticated",
      "select app_id,title,icon_url,igdb_id,status from steam_library order by app_id",
    ),
  ).toEqual([
    {
      app_id: 1,
      title: "Steam title",
      icon_url: icon(1),
      igdb_id: 51,
      status: "Playing",
    },
    {
      app_id: 2,
      title: null,
      icon_url: null,
      igdb_id: null,
      status: "Unassigned",
    },
  ]);
});

function setupEdge() {
  let now = 1760000000000;
  let ids = Array.from({ length: 12 }, (_, i) => i + 1);
  let malformedSource = false;
  let malformedExternal = false;
  let activity: unknown = {
    total_count: 1,
    games: [{ appid: 900, playtime_2weeks: 0 }],
  };
  const upstream = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    switch (url.pathname) {
      case "/IPlayerService/GetOwnedGames/v1/":
        return Response.json({
          response: {
            game_count: ids.length,
            games: [...ids].reverse().map((id) => ({
              appid: id,
              name: "Steam " + id,
              img_icon_url: hash,
              ...(id === 1
                ? {
                    playtime_forever: 0,
                    playtime_2weeks: 5,
                    playtime_windows_forever: 12,
                    playtime_linux_forever: 0,
                    playtime_mac_forever: 3,
                    playtime_deck_forever: 7,
                    rtime_last_played: 1700000000,
                  }
                : { rtime_last_played: 0 }),
            })),
          },
        });
      case "/IPlayerService/GetRecentlyPlayedGames/v1/":
        return activity === null
          ? new Response(null, { status: 503 })
          : Response.json({ response: activity });
      case "/oauth2/token":
        return Response.json({
          access_token: "mock-token",
          expires_in: 3600,
          token_type: "bearer",
        });
      case "/v4/external_game_sources":
        return Response.json([
          { id: 1, name: malformedSource ? "Not Steam" : "Steam" },
        ]);
      case "/v4/external_games": {
        expect(String(init?.body)).toContain("external_game_source = 1");
        const selected = [...String(init?.body).matchAll(/"(\d+)"/g)].map(
          (match) => Number(match[1]),
        );
        const matches = [
          [1, 51],
          [2, 51],
          [3, 52],
          [3, 53],
          [11, 51],
        ];
        return Response.json(
          matches
            .filter(([id]) => selected.includes(id!))
            .map(([id, game]) => ({
              uid: malformedExternal ? "0" + id : String(id),
              external_game_source: 1,
              game,
            })),
        );
      }
      case "/v4/games":
        return Response.json([{ id: 51, name: "Canonical 51" }]);
      default:
        throw new Error("Unexpected request");
    }
  });
  const auth = vi.fn<typeof fetch>(async (input, init) => {
    const token = new Headers(init?.headers).get("authorization");
    if (String(input).endsWith("/auth/v1/user")) {
      if (token === "Bearer invalid")
        return Response.json({ message: "Invalid" }, { status: 401 });
      return Response.json({
        id: owner,
        is_anonymous: token === "Bearer anon",
      });
    }
    return Response.json(token === "Bearer owner");
  });
  const write = vi.fn((args: Args) => rpc(args));
  const handle = createHandler({
    authorize: ownerAuthorization(
      "https://fixture.supabase.co",
      "fixture-key",
      auth,
    ),
    credentials: () => ({ apiKey: "c".repeat(32), steamId64: steamId }),
    fetch: upstream,
    now: () => now,
    sync: {
      map: createSteamMapper(
        () => ({ clientId: "fixture", secret: "fixture" }),
        upstream,
        () => now,
      ),
      rpc: write,
    },
  });
  return {
    run: (token = "owner", query = "op=sync") => {
      now += 1000;
      return handle(
        new Request("https://edge.invalid/steam?" + query, {
          method: "POST",
          headers: token ? { Authorization: "Bearer " + token } : {},
        }),
      );
    },
    upstream,
    write,
    setActivity: (value: unknown) => {
      activity = value;
    },
    setIds: (value: number[]) => {
      ids = value;
      now += 301000;
    },
    badSource: (value: boolean) => {
      malformedSource = value;
    },
    badExternal: (value: boolean) => {
      malformedExternal = value;
    },
  };
}

it("authorizes then imports bounded batches with exact mappings, idempotency and context isolation", async () => {
  const edge = setupEdge();
  for (const [token, status] of [
    ["", 401],
    ["invalid", 401],
    ["anon", 403],
    ["outsider", 403],
  ] as const) {
    expect((await edge.run(token)).status).toBe(status);
  }
  expect((await edge.run("owner", "op=sync&steamid=42")).status).toBe(405);
  expect(edge.upstream).not.toHaveBeenCalled();
  expect(edge.write).not.toHaveBeenCalled();
  const archive = () =>
    Promise.all(
      ["collection_entries", "external_identifiers", "platform_ownership"].map(
        (table) =>
          queryRole(
            "authenticated",
            `select to_jsonb(row) as data from ${table} row order by data`,
          ),
      ),
    );
  const before = await archive();
  const response = await edge.run();
  expect(response.status).toBe(200);
  const progress = (await response.json()) as { runId: string };
  expect(progress).toEqual({
    state: "running",
    runId: expect.any(String),
    processed: 10,
    total: 12,
  });
  expect(
    (await db.query("select app_id from steam_library")).rows,
  ).toHaveLength(10);
  expect(await (await edge.run()).json()).toEqual({
    state: "succeeded",
    runId: progress.runId,
    processed: 12,
    total: 12,
  });
  const snapshot = () =>
    queryRole(
      "authenticated",
      "select app_id,title,icon_url,igdb_id,igdb_mapping,status,total_minutes from steam_library order by app_id",
    );
  const rows = await snapshot();
  expect(rows).toHaveLength(12);
  expect(rows.slice(0, 4)).toMatchObject([
    {
      app_id: 1,
      title: "Steam 1",
      icon_url: icon(1),
      igdb_id: 51,
      igdb_mapping: "matched",
      status: "Unassigned",
      total_minutes: 0,
    },
    { app_id: 2, igdb_id: 51, igdb_mapping: "matched" },
    { app_id: 3, igdb_id: null, igdb_mapping: "ambiguous" },
    { app_id: 4, igdb_id: null, igdb_mapping: "missing" },
  ]);
  await queryRole(
    "service_role",
    `select public.save_igdb_metadata(51, '{"id":51,"title":"Existing catalog details"}', clock_timestamp())`,
  );
  expect((await edge.run()).status).toBe(200);
  expect((await edge.run()).status).toBe(200);
  expect(await snapshot()).toEqual(rows);
  expect(
    await queryRole(
      "authenticated",
      "select metadata->>'title' as title from igdb_metadata",
    ),
  ).toEqual([{ title: "Existing catalog details" }]);
  expect(await archive()).toEqual(before);
});

it("retains accepted observations across malformed, empty and changed snapshots and resumes safely", async () => {
  const edge = setupEdge();
  edge.badSource(true);
  expect((await edge.run()).status).toBe(502);
  edge.badSource(false);
  expect(await (await edge.run()).json()).toMatchObject({
    state: "running",
    processed: 10,
  });
  const snapshot = () =>
    db.query(
      "select app_id,title,icon_url,igdb_id from steam_library order by app_id",
    );
  const before = (await snapshot()).rows;
  edge.badExternal(true);
  expect((await edge.run()).status).toBe(502);
  expect((await snapshot()).rows).toEqual(before);
  edge.badExternal(false);
  edge.setIds([]);
  expect((await edge.run()).status).toBe(502);
  expect((await snapshot()).rows).toEqual(before);
  edge.setIds([1, 2, 13]);
  const change = await edge.run();
  expect(change.status).toBe(409);
  expect(await change.json()).toEqual({ state: "snapshot_changed" });
  expect((await snapshot()).rows).toEqual(before);
  expect(await (await edge.run()).json()).toMatchObject({
    state: "succeeded",
    total: 3,
  });
  expect((await snapshot()).rows).toHaveLength(11);
});

it("commits normalized playtime and authoritative recent activity without inferring status or membership", async () => {
  const edge = setupEdge();
  edge.setIds([1, 2]);
  const sync = async () => (await edge.run()).status;
  expect(await sync()).toBe(200);
  const library = () =>
    queryRole(
      "authenticated",
      "select app_id,total_minutes,recent_minutes,windows_minutes,linux_minutes,macos_minutes,deck_minutes,extract(epoch from last_played_at)::bigint as last_played,status from steam_library order by app_id",
    );
  expect(await library()).toEqual([
    {
      app_id: 1,
      total_minutes: 0,
      recent_minutes: 5,
      windows_minutes: 12,
      linux_minutes: 0,
      macos_minutes: 3,
      deck_minutes: 7,
      last_played: 1700000000,
      status: "Unassigned",
    },
    {
      app_id: 2,
      total_minutes: null,
      recent_minutes: null,
      windows_minutes: null,
      linux_minutes: null,
      macos_minutes: null,
      deck_minutes: null,
      last_played: null,
      status: "Unassigned",
    },
  ]);
  const recent = () =>
    queryRole(
      "authenticated",
      "select games,observed_at from steam_recent_activity",
    );
  const baseline = await recent();
  expect(baseline).toEqual([
    {
      games: [
        {
          appId: 900,
          title: null,
          recentMinutes: 0,
          lastPlayedUnixSeconds: null,
        },
      ],
      observed_at: expect.any(Date),
    },
  ]);
  await queryRole(
    "authenticated",
    "update steam_library set status='Completed' where app_id=1",
  );
  const preserved = await library();
  for (const invalid of [
    null,
    {},
    { games: [] },
    { total_count: 1, games: [] },
  ]) {
    edge.setActivity(invalid);
    expect(await sync()).toBeGreaterThanOrEqual(400);
    expect(await recent()).toEqual(baseline);
    expect(await library()).toEqual(preserved);
  }
  edge.setActivity({ total_count: 0 });
  expect(await sync()).toBe(200);
  expect(await recent()).toEqual([
    { games: [], observed_at: expect.any(Date) },
  ]);
  expect(await library()).toEqual(preserved);
  expect(await sync()).toBe(200);
  expect(await library()).toEqual(preserved);
});

it("rolls back telemetry and checkpoint on invalid or stale activity and keeps known values on omission", async () => {
  const run = await rpc(claim);
  const writes = (
    active: SyncResult,
    total: number | null,
    seconds: number | null,
    recent: unknown[],
  ) => ({
    ...commit(active, []),
    p_batch: {
      entries: [
        { ...missing(1), total_minutes: total, last_played_seconds: seconds },
      ],
      recent,
    },
  });
  const read = () =>
    queryRole(
      "authenticated",
      "select total_minutes, extract(epoch from last_played_at)::bigint as last_played from steam_library",
    );
  await expect(
    rpc({ ...commit(run, []), p_batch: { entries: [missing(1)] } }),
  ).rejects.toThrow(/Missing recent activity/);
  await expect(
    rpc(writes(run, 10, 1700000000, [{ app_id: 1 }, { app_id: 1 }])),
  ).rejects.toThrow(/Invalid recent activity/);
  expect(await read()).toEqual([]);
  expect(
    (
      await db.query(
        "select checkpoint->>'cursor' as cursor from steam_sync_runs",
      )
    ).rows,
  ).toEqual([{ cursor: "0" }]);
  await rpc(writes(run, 10, 1700000000, []));
  await db.query(
    "update steam_recent_activity set observed_at = clock_timestamp() + interval '1 day'",
  );
  const retry = await rpc(claim);
  await expect(rpc(writes(retry, 0, 0, []))).rejects.toThrow(
    /Stale recent activity/,
  );
  expect(await read()).toEqual([
    { total_minutes: 10, last_played: 1700000000 },
  ]);
  await db.query(
    "update steam_recent_activity set observed_at = clock_timestamp() - interval '1 day'",
  );
  await rpc(writes(retry, null, 0, []));
  expect(await read()).toEqual([
    { total_minutes: 10, last_played: 1700000000 },
  ]);
  await expect(
    queryRole("authenticated", "update steam_recent_activity set games='[]'"),
  ).rejects.toThrow(/permission denied/);
  await expect(
    queryRole("anon", "select games from steam_recent_activity"),
  ).rejects.toThrow(/permission denied/);
  const outside = await db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    return (await tx.query("select games from steam_recent_activity")).rows;
  });
  expect(outside).toEqual([]);
});
