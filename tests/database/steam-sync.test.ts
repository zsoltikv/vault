import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createHandler as createIgdbHandler } from "../../supabase/functions/igdb/handler";
import type { AchievementRpc } from "../../supabase/functions/steam/achievement-sync";
import { createScheduler } from "../../supabase/functions/steam-scheduler/handler";
import type { Gate } from "../../supabase/functions/steam/gate";
import { createHandler } from "../../supabase/functions/steam/handler";
import { createSteamMapper } from "../../supabase/functions/steam/mapping";
import type { SteamSync } from "../../supabase/functions/steam/sync";
import { ownerAuthorization } from "../../supabase/functions/tmdb/auth";

const db = new PGlite({ extensions: { pgcrypto } });
const steamId = "10000000000000001";
const owner = "00000000-0000-4000-8000-000000000001";
const hash = "a".repeat(40);
const icon = (id: number) =>
  `https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/${id}/${hash}.jpg`;
const queryRole = <T>(
  role: string,
  sql: string,
  args: unknown[] = [],
  subject = owner,
) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role " + role);
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
      subject,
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
    "202612080006_steam_achievement_sync",
    "202612080007_steam_stats_sync",
    "202612090008_steam_profile_and_sweep_history",
  ])
    await db.exec(
      await readFile(`supabase/migrations/${migration}.sql`, "utf8"),
    );
  await db.exec(`
    insert into steam_profile (steam_id, observed_at, stats_checkpoint, stats_sweep_completed_at)
      values ('${steamId}', now(), '{"processed":1}', now());
    insert into steam_library (app_id, steam_id, total_minutes, status)
      values (42, '${steamId}', 120, 'Playing');
    insert into steam_stat_definitions (app_id, stat_key, observed_at)
      values (42, 'score', now());
    insert into steam_player_stats values (42, 'score', 5, now());
    insert into steam_stat_observations values (42, now(), '{}');
  `);
  const libraryBefore = await db.query("select * from steam_library");
  await db.exec(
    await readFile(
      "supabase/migrations/202612090009_remove_steam_personal_statistics.sql",
      "utf8",
    ),
  );
  expect((await db.query("select * from steam_library")).rows).toEqual(
    libraryBefore.rows,
  );
  await db.exec(
    await readFile(
      "supabase/migrations/202612090010_steam_scheduler.sql",
      "utf8",
    ),
  );
  expect((await db.query("select * from steam_library")).rows).toEqual(
    libraryBefore.rows,
  );
  await db.exec(
    await readFile(
      "supabase/migrations/202612100012_scheduler_tick_replay.sql",
      "utf8",
    ),
  );
  for (const migration of [
    "202612100011_archive_backup",
    "202612130013_console_archive",
    "202612130014_steam_ignored_status",
  ])
    await db.exec(
      await readFile(`supabase/migrations/${migration}.sql`, "utf8"),
    );
  expect((await db.query("select * from steam_library")).rows).toEqual(
    libraryBefore.rows,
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
  schedulerTime = Math.floor(Date.now() / 1000) * 1000;
  await db.exec(
    "truncate public.steam_profile cascade; delete from public.igdb_metadata; truncate vault_private.steam_schedule; insert into vault_private.steam_schedule default values",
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

it("removes the dedicated statistics schema after upgrading a populated database", async () => {
  const { rows } = await db.query(`
    select to_regclass('public.steam_player_stats') as values_table,
      to_regclass('public.steam_stat_definitions') as definitions_table,
      to_regclass('public.steam_stat_observations') as observations_table,
      to_regprocedure('public.steam_stats_sync(text,text,uuid,uuid,bigint,jsonb)') as rpc
  `);
  expect(rows).toEqual([
    {
      values_table: null,
      definitions_table: null,
      observations_table: null,
      rpc: null,
    },
  ]);
  const columns = await db.query(`
    select column_name from information_schema.columns
    where table_schema = 'public' and table_name = 'steam_profile'
      and column_name in ('stats_checkpoint', 'stats_sweep_completed_at')
  `);
  expect(columns.rows).toEqual([]);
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

const gate: Gate = {
  cooldown: async ({ p_lease, p_retry_seconds }) =>
    (
      await queryRole<{ result: boolean }>(
        "service_role",
        "select steam_sync_gate_cooldown($1,$2) as result",
        [p_lease, p_retry_seconds],
      )
    )[0]!.result,
  batch: async (args) =>
    (
      await queryRole<{ result: unknown }>(
        "service_role",
        "select steam_sync_gated_batch(p_gate => $1, p_action => $2, p_steam_id => $3, p_run => $4, p_lease => $5, p_cursor => $6, p_snapshot => $7, p_total => $8, p_batch => $9, p_app_id => $10) as result",
        [
          args.p_gate,
          args.p_action,
          args.p_steam_id,
          args.p_run ?? null,
          args.p_lease ?? null,
          args.p_cursor ?? null,
          args.p_snapshot ?? null,
          args.p_total ?? null,
          args.p_batch === undefined ? null : JSON.stringify(args.p_batch),
          args.p_app_id ?? null,
        ],
      )
    )[0]!.result,
  claim: async ({ p_mode, p_steam_id, p_signed_at }) =>
    (
      await queryRole<{ result: unknown }>(
        "service_role",
        p_signed_at === undefined
          ? "select steam_sync_gate_claim($1,$2) as result"
          : "select steam_scheduler_claim_tick($2,$1) as result",
        [p_signed_at ?? p_mode, p_steam_id],
      )
    )[0]!.result,
  finish: async ({ p_lease, p_result, p_retry_seconds }) =>
    (
      await queryRole<{ result: boolean }>(
        "service_role",
        "select steam_sync_gate_finish($1,$2,$3) as result",
        [p_lease, p_result, p_retry_seconds ?? 0],
      )
    )[0]!.result,
};
const gateClaim = (mode = "automatic") =>
  gate.claim({ p_mode: mode, p_steam_id: steamId });
const gateFinish = (lease: unknown, result: string, retry = 0) =>
  gate.finish({ p_lease: lease, p_result: result, p_retry_seconds: retry });
const schedulerSecret = "d".repeat(64);
let schedulerTime: number;
function schedulerRequest(
  query = "",
  body = "{}",
  timestamp = (schedulerTime += 1000) / 1000,
  secret = schedulerSecret,
) {
  return new Request("https://edge.invalid/steam-scheduler" + query, {
    method: "POST",
    body,
    headers: {
      "x-steam-scheduler-time": String(timestamp),
      "x-steam-scheduler-signature": createHmac("sha256", secret)
        .update("vault-steam-scheduler:" + timestamp)
        .digest("hex"),
    },
  });
}

function setupEdge(sharedGate?: Gate) {
  let now = 1760000000000;
  let ids = Array.from({ length: 12 }, (_, i) => i + 1);
  let malformedSource = false;
  let malformedExternal = false;
  let activity: unknown = {
    total_count: 1,
    games: [{ appid: 900, playtime_2weeks: 0 }],
  };
  let profile: unknown = {
    steamid: steamId,
    personaname: "Synthetic Steam profile",
    avatarfull: `https://avatars.steamstatic.com/${hash}_full.jpg`,
  };
  const upstream = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    switch (url.pathname) {
      case "/ISteamUser/GetPlayerSummaries/v2/":
        if (profile === "rate-limited")
          return new Response(null, {
            status: 429,
            headers: { "Retry-After": "60" },
          });
        return profile === null
          ? new Response(null, { status: 503 })
          : Response.json({ response: { players: [profile] } });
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
        return Response.json([
          { id: 51, name: "Canonical 51", release_dates: [600] },
        ]);
      case "/v4/release_dates":
        return new Response(null, {
          status: 429,
          headers: { "Retry-After": "60" },
        });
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
  const dependencies = {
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
  };
  const handle = createHandler({
    ...dependencies,
    ...(sharedGate ? { gate: sharedGate } : {}),
  });
  return {
    scheduler: (
      override: Partial<Parameters<typeof createScheduler>[0]> = {},
    ) => {
      now += 301000;
      return createScheduler({
        ...dependencies,
        secret: () => schedulerSecret,
        now: () => schedulerTime,
        gate,
        ...override,
      });
    },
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
    setProfile: (value: unknown) => {
      profile = value;
    },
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

it("keeps mandatory Steam sync independent of rate-limited optional IGDB release lookups", async () => {
  const cooldown = vi.fn(gate.cooldown);
  const edge = setupEdge({ ...gate, cooldown });
  const metadata = {
    id: 51,
    title: "Existing verified game",
    release: {
      precision: "year",
      value: "2027",
      sourceId: 600,
      platformId: 6,
      regionId: 8,
    },
    releasedAt: null,
  };
  await queryRole(
    "service_role",
    "select public.save_igdb_metadata(51, $1, clock_timestamp())",
    [JSON.stringify(metadata)],
  );
  const persist = vi.fn(async () => {});
  const igdb = createIgdbHandler({
    authorize: async () => 200,
    credentials: () => ({ clientId: "fixture", secret: "fixture" }),
    persist,
    fetch: edge.upstream,
  });
  const refresh = () =>
    igdb(
      new Request("https://edge.invalid/igdb?op=refresh&id=51", {
        method: "POST",
        headers: { Authorization: "Bearer owner" },
      }),
    );
  const limited = await refresh();
  expect(limited.status).toBe(429);
  expect(limited.headers.get("Retry-After")).toBe("60");
  expect((await refresh()).status).toBe(429);
  expect(persist).not.toHaveBeenCalled();

  expect(await (await edge.run()).json()).toMatchObject({ state: "running" });
  expect(await (await edge.run()).json()).toMatchObject({ state: "succeeded" });
  expect(cooldown).not.toHaveBeenCalled();
  expect(
    edge.upstream.mock.calls.filter(([url]) =>
      String(url).endsWith("/release_dates"),
    ),
  ).toHaveLength(1);
  expect(
    (
      await db.query(
        "select metadata from public.igdb_metadata where igdb_id = 51",
      )
    ).rows,
  ).toEqual([{ metadata }]);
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
  expect((await edge.run()).status).toBe(409);
  expect((await snapshot()).rows).toEqual(before);
  edge.setIds([1, 2, 13]);
  const change = await edge.run();
  expect(change.status).toBe(200);
  expect(await change.json()).toMatchObject({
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
    "update steam_library set status='Ignored' where app_id=1",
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

type AchievementArgs = Parameters<AchievementRpc>[0];
type AchievementResult = SyncResult & { appId: number };
const achievementRpc = async (args: AchievementArgs, role = "service_role") => {
  const [row] = await queryRole<{ result: AchievementResult }>(
    role,
    "select public.steam_achievement_sync($1,$2,$3,$4,$5,$6) as result",
    [
      args.p_action,
      args.p_steam_id,
      args.p_run ?? null,
      args.p_lease ?? null,
      args.p_app_id ?? null,
      args.p_batch ? JSON.stringify(args.p_batch) : null,
    ],
  );
  return row!.result;
};

const saveAchievements = (
  run: AchievementResult,
  p_batch: AchievementArgs["p_batch"],
) =>
  achievementRpc({
    p_action: "commit",
    p_steam_id: steamId,
    p_run: run.runId,
    p_lease: run.lease,
    p_app_id: run.appId,
    ...(p_batch ? { p_batch } : {}),
  });

const summaries = () =>
  queryRole(
    "authenticated",
    `select app_id, availability, achievement_total, unlocked_count,
      completion_percent, perfect_game from steam_achievement_summary order by app_id`,
  );

it("persists exact per-AppID definitions, progress and rarity without touching collection contexts", async () => {
  await rpc(commit(await rpc(claim), [missing(1), missing(2)], 2));
  await queryRole(
    "authenticated",
    "update steam_library set status='Playing' where app_id=1",
  );
  const collection = () =>
    db
      .query("select * from collection_entries order by id")
      .then((result) => result.rows);
  const before = await collection();
  let time = Date.now();
  let variant = "complete";
  const creds = vi.fn(() => ({ apiKey: "c".repeat(32), steamId64: steamId }));
  const upstream = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    const appid = Number(
      url.searchParams.get("appid") ?? url.searchParams.get("gameid"),
    );
    const schema =
      appid === 1
        ? [
            {
              name: "One",
              displayName: "First",
              description: "Synthetic description",
              hidden: 1,
              icon: icon(1),
              icongray: icon(1).replace(hash, "b".repeat(40)),
            },
            { name: "one", hidden: 0 },
          ]
        : [{ name: "One" }];
    switch (url.pathname.split("/")[2]) {
      case "GetSchemaForGame":
        return Response.json({
          game: { appid, availableGameStats: { achievements: schema } },
        });
      case "GetPlayerAchievements":
        if (variant === "limited")
          return new Response(null, {
            status: 429,
            headers: { "Retry-After": "1" },
          });
        return Response.json({
          playerstats: {
            appid,
            steamID: steamId,
            success: true,
            achievements:
              appid === 1
                ? [
                    { apiname: "One", achieved: 1, unlocktime: 100 },
                    ...(variant === "partial"
                      ? []
                      : [{ apiname: "one", achieved: 0, unlocktime: 0 }]),
                  ]
                : [{ apiname: "One", achieved: 1 }],
          },
        });
      case "GetGlobalAchievementPercentagesForApp":
        return Response.json({
          achievementpercentages: {
            achievements:
              appid === 1
                ? [
                    {
                      name: "One",
                      percent: variant === "partial" ? "99" : "0",
                    },
                    ...(variant === "partial"
                      ? []
                      : [{ name: "one", percent: "12.5" }]),
                  ]
                : [{ name: "One", percent: "42" }],
          },
        });
      default:
        throw new Error("Unexpected destination");
    }
  });
  const write = vi.fn(achievementRpc);
  const handle = createHandler({
    authorize: async (jwt) => (jwt === "owner" ? 200 : 403),
    credentials: creds,
    achievementRpc: write,
    now: () => time,
    fetch: upstream,
  });
  const run = (token = "owner", query = "op=sync-achievements") =>
    handle(
      new Request("https://edge.invalid/steam?" + query, {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
      }),
    );
  expect((await run("outsider")).status).toBe(403);
  expect((await run("owner", "op=sync-achievements&appId=41")).status).toBe(
    405,
  );
  expect(creds).not.toHaveBeenCalled();
  expect(upstream).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();

  const first = await (await run()).json();
  expect(first).toEqual({
    state: "running",
    runId: expect.any(String),
    appId: 1,
    processed: 1,
    availability: {
      schema: "complete",
      progress: "complete",
      rarity: "complete",
    },
  });
  expect(upstream).toHaveBeenCalledTimes(3);
  variant = "limited";
  const limited = await run();
  expect(limited.status).toBe(429);
  expect(limited.headers.get("Retry-After")).toBe("1");
  expect(await summaries()).toHaveLength(1);
  variant = "complete";
  time += 1000;
  expect(await (await run()).json()).toMatchObject({
    state: "succeeded",
    appId: 2,
    processed: 2,
    runId: first.runId,
  });
  expect(await summaries()).toMatchObject([
    {
      app_id: 1,
      achievement_total: 2,
      unlocked_count: 1,
      completion_percent: "50.0000",
      perfect_game: false,
    },
    {
      app_id: 2,
      achievement_total: 1,
      unlocked_count: 1,
      completion_percent: "100.0000",
      perfect_game: true,
    },
  ]);
  const records = () =>
    queryRole(
      "authenticated",
      `select d.app_id, d.achievement_key,
    d.name, d.description, d.hidden, d.icon_url, d.locked_icon_url, d.global_percent,
    p.unlocked, extract(epoch from p.unlocked_at)::int as unlocked_at,
    d.definition_observed_at is not null and d.rarity_observed_at is not null
      and p.observed_at is not null as observed
    from steam_achievement_definitions d join steam_achievement_progress p using (app_id, achievement_key)
    order by d.app_id, d.achievement_key collate "C"`,
    );
  expect(await records()).toEqual([
    {
      app_id: 1,
      achievement_key: "One",
      name: "First",
      description: "Synthetic description",
      hidden: true,
      icon_url: icon(1),
      locked_icon_url: icon(1).replace(hash, "b".repeat(40)),
      global_percent: "0",
      unlocked: true,
      unlocked_at: 100,
      observed: true,
    },
    {
      app_id: 1,
      achievement_key: "one",
      name: null,
      description: null,
      hidden: false,
      icon_url: null,
      locked_icon_url: null,
      global_percent: "12.5",
      unlocked: false,
      unlocked_at: null,
      observed: true,
    },
    {
      app_id: 2,
      achievement_key: "One",
      name: null,
      description: null,
      hidden: null,
      icon_url: null,
      locked_icon_url: null,
      global_percent: "42",
      unlocked: true,
      unlocked_at: null,
      observed: true,
    },
  ]);
  const saved = await records();
  variant = "partial";
  expect(await (await run()).json()).toMatchObject({
    appId: 1,
    availability: {
      schema: "complete",
      progress: "incomplete",
      rarity: "incomplete",
    },
  });
  expect(await records()).toEqual(saved);
  expect(await summaries()).toMatchObject([
    { unlocked_count: 1 },
    { perfect_game: true },
  ]);
  expect(
    (await db.query("select status from steam_library order by app_id")).rows,
  ).toEqual([{ status: "Playing" }, { status: "Unassigned" }]);
  expect(await collection()).toEqual(before);
  expect(
    await queryRole(
      "authenticated",
      "select * from steam_achievement_summary",
      [],
      "00000000-0000-4000-8000-000000000002",
    ),
  ).toEqual([]);
});

it("distinguishes confirmed empty, unsupported, unknown, failed and incomplete responses", async () => {
  await rpc(
    commit(
      await rpc(claim),
      [missing(1), missing(2), missing(3), missing(4)],
      4,
    ),
  );
  const upstream = async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const appid = Number(
      url.searchParams.get("appid") ?? url.searchParams.get("gameid"),
    );
    const endpoint = url.pathname.split("/")[2];
    if (appid === 1) {
      switch (endpoint) {
        case "GetSchemaForGame":
          return Response.json({
            game: { availableGameStats: { achievements: [] } },
          });
        case "GetPlayerAchievements":
          return Response.json({
            playerstats: { success: true, achievements: [] },
          });
        default:
          return Response.json({
            achievementpercentages: { achievements: [] },
          });
      }
    }
    if (appid === 2) {
      switch (endpoint) {
        case "GetSchemaForGame":
          return Response.json({ game: {} });
        case "GetPlayerAchievements":
          return Response.json(
            {
              playerstats: {
                success: false,
                error: "Requested app has no stats",
              },
            },
            { status: 400 },
          );
        default:
          return new Response(null, { status: 500 });
      }
    }
    if (endpoint === "GetSchemaForGame")
      return Response.json({
        game: {
          availableGameStats: {
            achievements: [{ name: " A " }, { name: "A" }],
          },
        },
      });
    if (endpoint === "GetPlayerAchievements")
      return Response.json({
        playerstats: {
          success: true,
          appid: appid === 3 ? 3 : 1,
          achievements: [{ apiname: " A ", achieved: 0 }],
        },
      });
    return Response.json({
      achievementpercentages: { achievements: [{ name: "A", percent: 5 }] },
    });
  };
  const handle = createHandler({
    authorize: async () => 200,
    credentials: () => ({ apiKey: "c".repeat(32), steamId64: steamId }),
    achievementRpc,
    fetch: upstream,
  });
  for (let appId = 1; appId <= 4; appId++) {
    expect(
      await (
        await handle(
          new Request("https://edge.invalid/steam?op=sync-achievements", {
            method: "POST",
            headers: { Authorization: "Bearer owner" },
          }),
        )
      ).json(),
    ).toMatchObject({ appId });
  }
  expect(await summaries()).toMatchObject([
    {
      app_id: 1,
      availability: { schema: "empty", progress: "empty", rarity: "empty" },
      achievement_total: 0,
      unlocked_count: 0,
      completion_percent: null,
      perfect_game: false,
    },
    {
      app_id: 2,
      availability: {
        schema: "unknown",
        progress: "unsupported",
        rarity: "failed",
      },
      achievement_total: null,
      unlocked_count: null,
      perfect_game: null,
    },
    {
      app_id: 3,
      availability: {
        schema: "complete",
        progress: "incomplete",
        rarity: "incomplete",
      },
      achievement_total: 2,
      unlocked_count: null,
      perfect_game: null,
    },
    {
      app_id: 4,
      availability: {
        schema: "complete",
        progress: "failed",
        rarity: "incomplete",
      },
      achievement_total: 2,
      unlocked_count: null,
      perfect_game: null,
    },
  ]);
  expect(
    (
      await db.query(
        "select app_id, achievement_key, unlocked from steam_achievement_progress",
      )
    ).rows,
  ).toEqual([{ app_id: 3, achievement_key: " A ", unlocked: false }]);
});

it("fences stale achievement leases and rolls back observations with the checkpoint", async () => {
  const empty = { schema: [], progress: [], rarity: [] };
  await expect(achievementRpc(claim, "anon")).rejects.toThrow(
    /permission denied/,
  );
  await expect(achievementRpc(claim, "authenticated")).rejects.toThrow(
    /permission denied/,
  );
  expect(await achievementRpc(claim)).toEqual({
    state: "succeeded",
    processed: 0,
  });
  const library = await rpc(claim);
  await rpc(commit(library, [missing(1)], 2));
  const [one, two] = await Promise.all([
    achievementRpc(claim),
    achievementRpc(claim),
  ]);
  const first = one.lease ? one : two;
  expect(one.lease ? two : one).toEqual({ state: "busy" });
  // An unrelated library run can progress; AppIDs above this sweep's upper bound wait.
  await rpc(commit(await rpc(claim), [missing(2)], 2));
  await db.query(`update steam_profile set achievement_checkpoint =
    jsonb_set(achievement_checkpoint, '{leaseAt}', to_jsonb(clock_timestamp() - interval '100 sec'))`);
  const retry = await achievementRpc(claim);
  expect(retry).toMatchObject({ runId: first.runId, processed: 0, appId: 1 });
  expect(retry.lease).not.toBe(first.lease);
  expect(await saveAchievements(first, empty)).toEqual({ state: "stale" });
  expect(await saveAchievements({ ...retry, appId: 2 }, empty)).toEqual({
    state: "stale",
  });
  await expect(
    saveAchievements(retry, {
      schema: [{ key: "valid" }],
      progress: [{ key: "valid", unlocked: true }],
      rarity: [{ key: "valid", percent: 101 }],
    }),
  ).rejects.toThrow(/Invalid achievement rarity/);
  expect(
    (await db.query("select * from steam_achievement_definitions")).rows,
  ).toEqual([]);
  expect(
    (await db.query("select * from steam_achievement_progress")).rows,
  ).toEqual([]);
  expect(await summaries()).toEqual([]);
  expect(await achievementRpc(claim)).toEqual({ state: "busy" });
  await db.query(`insert into steam_achievement_definitions (app_id, achievement_key, definition_observed_at)
    values (1,'newer',clock_timestamp())`);
  await expect(saveAchievements(retry, empty)).rejects.toThrow(
    /Stale achievement observation/,
  );
  expect(
    await achievementRpc({
      p_action: "release",
      p_steam_id: steamId,
      p_app_id: retry.appId,
      p_run: retry.runId,
      p_lease: retry.lease,
    }),
  ).toEqual({ state: "released" });
  const again = await achievementRpc(claim);
  expect(again).toMatchObject({ runId: first.runId, processed: 0, appId: 1 });
  expect(await saveAchievements(again, empty)).toMatchObject({
    state: "succeeded",
    processed: 1,
  });
  expect(await saveAchievements(again, empty)).toEqual({ state: "stale" });
});

it("keeps the previous complete metrics only while the accepted definition set matches", async () => {
  await rpc(commit(await rpc(claim), [missing(1)]));
  const write = async (batch: NonNullable<AchievementArgs["p_batch"]>) =>
    saveAchievements(await achievementRpc(claim), batch);
  const progress = [{ key: "A", unlocked: true, unlockedAtUnixSeconds: 100 }];
  await write({ schema: [{ key: "A" }], progress, rarity: "unknown" });
  await write({ schema: "failed", progress: "unknown", rarity: "failed" });
  expect(await summaries()).toMatchObject([
    { achievement_total: 1, unlocked_count: 1, perfect_game: true },
  ]);
  await write({ schema: [], progress, rarity: [] });
  expect(await summaries()).toMatchObject([
    {
      achievement_total: 1,
      perfect_game: true,
      availability: { schema: "incomplete", progress: "incomplete" },
    },
  ]);
  await write({
    schema: [{ key: "A" }],
    progress: [{ key: "A", unlocked: true }],
    rarity: "unknown",
  });
  expect(
    (
      await db.query(
        "select extract(epoch from unlocked_at)::int as seconds from steam_achievement_progress",
      )
    ).rows,
  ).toEqual([{ seconds: 100 }]);
  await write({
    schema: [{ key: "A" }, { key: "B" }],
    progress,
    rarity: "unknown",
  });
  expect(await summaries()).toMatchObject([
    { achievement_total: 2, unlocked_count: null, perfect_game: null },
  ]);
  await write({
    schema: [{ key: "B" }],
    progress: [{ key: "B", unlocked: false }],
    rarity: "unknown",
  });
  expect(await summaries()).toMatchObject([
    { achievement_total: 1, unlocked_count: 0, perfect_game: false },
  ]);
});

it("persists optional profile metadata only on the accepted final library batch", async () => {
  const edge = setupEdge();
  const read = () =>
    queryRole(
      "authenticated",
      "select display_name, avatar_url, observed_at from steam_profile",
    );
  expect((await edge.run()).status).toBe(200);
  expect(await read()).toMatchObject([
    { display_name: null, avatar_url: null },
  ]);
  expect((await edge.run()).status).toBe(200);
  const accepted = await read();
  expect(accepted).toMatchObject([
    {
      display_name: "Synthetic Steam profile",
      avatar_url: `https://avatars.steamstatic.com/${hash}_full.jpg`,
    },
  ]);
  edge.setIds([1]);
  for (const profile of [
    null,
    { steamid: steamId },
    { steamid: "10000000000000002", personaname: "Wrong account" },
  ]) {
    edge.setProfile(profile);
    expect((await edge.run()).status).toBe(200);
    expect(await read()).toEqual(accepted);
  }
  edge.setProfile("rate-limited");
  const limited = await edge.run();
  expect(limited.status).toBe(429);
  expect(limited.headers.get("Retry-After")).toBe("60");
  expect(await read()).toEqual(accepted);
  edge.setIds([1]);
  edge.setProfile({ steamid: steamId, personaname: "Updated profile" });
  expect((await edge.run()).status).toBe(200);
  expect(await read()).toMatchObject([
    {
      display_name: "Updated profile",
      avatar_url: `https://avatars.steamstatic.com/${hash}_full.jpg`,
    },
  ]);
  await expect(
    queryRole(
      "authenticated",
      "update steam_profile set display_name = 'Unauthorized'",
    ),
  ).rejects.toThrow(/permission denied/);
});

it("records completed sweep history atomically and independently of source availability", async () => {
  const library = await rpc(claim);
  const history = () =>
    queryRole(
      "authenticated",
      "select achievement_sweep_completed_at from steam_profile",
    );
  const emptyHistory = [{ achievement_sweep_completed_at: null }];
  expect(await history()).toEqual(emptyHistory);
  const [row] = await queryRole<{ result: unknown }>(
    "service_role",
    `select public.steam_achievement_sync('claim',$1) as result`,
    [steamId],
  );
  expect(row?.result).toEqual({ state: "succeeded", processed: 0 });
  expect(await history()).toEqual(emptyHistory);
  await rpc(commit(library, [missing(1), missing(2)], 2));
  const invoke = async (action: string, run?: AchievementResult) => {
    const [row] = await queryRole<{ result: AchievementResult }>(
      "service_role",
      `select public.steam_achievement_sync($1,$2,$3,$4,$5,$6) as result`,
      [
        action,
        steamId,
        run?.runId ?? null,
        run?.lease ?? null,
        run?.appId ?? null,
        action === "commit"
          ? JSON.stringify({
              schema: "failed",
              progress: "unknown",
              rarity: "unknown",
            })
          : null,
      ],
    );
    return row!.result;
  };
  const before = await history();
  const first = await invoke("claim");
  expect(await invoke("commit", first)).toMatchObject({ state: "running" });
  expect(await history()).toEqual(before);
  const second = await invoke("claim");
  await invoke("release", second);
  expect(await invoke("commit", second)).toEqual({ state: "stale" });
  expect(await history()).toEqual(before);
  const resumed = await invoke("claim");
  expect(await invoke("commit", resumed)).toMatchObject({
    state: "succeeded",
  });
  const after = await history();
  expect(after).toEqual([
    {
      achievement_sweep_completed_at: expect.any(Date),
    },
  ]);
  expect(await invoke("commit", resumed)).toEqual({ state: "stale" });
  expect(await history()).toEqual(after);
  await expect(
    queryRole(
      "authenticated",
      "update steam_profile set achievement_sweep_completed_at = now()",
    ),
  ).rejects.toThrow(/permission denied/);
});

it("authenticates the scheduler before reading dependencies and rejects operation overrides", async () => {
  const edge = setupEdge();
  const credentials = vi.fn(() => ({}));
  const scheduler = edge.scheduler({ credentials });
  expect(
    (
      await scheduler(
        schedulerRequest("", "{}", schedulerTime / 1000, "e".repeat(64)),
      )
    ).status,
  ).toBe(401);
  expect(
    (await scheduler(schedulerRequest("", "{}", schedulerTime / 1000 - 121)))
      .status,
  ).toBe(401);
  expect((await scheduler(schedulerRequest("?op=sync"))).status).toBe(400);
  expect((await scheduler(schedulerRequest("", '{"appId":1}'))).status).toBe(
    400,
  );
  expect(credentials).not.toHaveBeenCalled();
  expect(edge.upstream).not.toHaveBeenCalled();
});

it("consumes a signed tick once across workers without opening the RPC to browser callers", async () => {
  const edge = setupEdge();
  const tick = schedulerRequest();
  // Even an idle/disabled result consumes the tick; a replay cannot become work.
  expect(await (await edge.scheduler()(tick.clone())).json()).toEqual({
    state: "disabled",
  });
  await db.exec("update vault_private.steam_schedule set enabled = true");
  const replay = await edge.scheduler()(tick);
  expect(replay.status).toBe(409);
  expect(await replay.json()).toEqual({ state: "replay" });
  expect(edge.upstream).not.toHaveBeenCalled();
  for (const role of ["anon", "authenticated"]) {
    await expect(
      queryRole(role, "select public.steam_scheduler_claim_tick($1,$2)", [
        steamId,
        schedulerTime / 1000,
      ]),
    ).rejects.toThrow(/permission denied/);
  }
  const stale = await gate.claim({
    p_steam_id: steamId,
    p_signed_at: Math.floor(Date.now() / 1000) - 121,
  });
  expect(stale).toEqual({ state: "replay" });
});

it("resumes batches in fresh scheduler workers and stays idle after both traversals", async () => {
  const edge = setupEdge();
  edge.setIds([1]);
  const tick = async () =>
    (
      await edge.scheduler({
        fetch: async (url, init) => {
          const path = new URL(String(url)).pathname;
          if (path.includes("GetSchemaForGame"))
            return Response.json({
              game: { availableGameStats: { achievements: [] } },
            });
          if (path.includes("GetPlayerAchievements"))
            return Response.json({
              playerstats: { success: true, achievements: [] },
            });
          if (path.includes("GetGlobalAchievementPercentagesForApp"))
            return Response.json({
              achievementpercentages: { achievements: [] },
            });
          return edge.upstream(url, init);
        },
      })(schedulerRequest())
    ).json();
  expect(await tick()).toEqual({ state: "disabled" });
  await db.exec("update vault_private.steam_schedule set enabled = true");
  edge.setIds(Array.from({ length: 11 }, (_, i) => i + 1));
  expect(await tick()).toEqual({ state: "running" });
  await queryRole(
    "authenticated",
    "update steam_library set status='Ignored' where app_id=1",
  );
  expect(await tick()).toEqual({ state: "succeeded" });
  expect(await tick()).toEqual({ state: "running" });
  const readActual = async () =>
    (
      await db.query(
        "select achievement_checkpoint->>'processed' as processed from steam_profile",
      )
    ).rows;
  expect(await readActual()).toEqual([{ processed: "1" }]);
  // Roll the test's dispatch window forward while leaving the checkpoint untouched.
  await db.exec(
    "update vault_private.steam_schedule set batch_started_at = '{}'",
  );
  for (let i = 0; i < 9; i++)
    expect(await tick()).toEqual({ state: "running" });
  expect(await tick()).toEqual({ state: "succeeded" });
  expect(await tick()).toEqual({ state: "idle" });
  await db.exec(
    "update vault_private.steam_schedule set batch_started_at = '{}', library_interval = interval '1 second'; update steam_sync_runs set started_at = started_at - interval '25 hours', updated_at = updated_at - interval '25 hours', finished_at = finished_at - interval '25 hours' where state = 'succeeded'",
  );
  expect(await tick()).toEqual({ state: "running" });
  expect(
    (await db.query("select status from steam_library where app_id=1")).rows,
  ).toEqual([{ status: "Ignored" }]);
});

it("records authoritative empty library and achievement traversals without repeatedly restarting them", async () => {
  const edge = setupEdge();
  edge.setIds([]);
  edge.setActivity({ total_count: 0 });
  await db.exec("update vault_private.steam_schedule set enabled = true");
  const tick = async () => (await edge.scheduler()(schedulerRequest())).json();
  expect(await tick()).toEqual({ state: "succeeded" });
  expect(await tick()).toEqual({ state: "succeeded" });
  expect(await tick()).toEqual({ state: "idle" });
  expect(
    (await db.query("select games from steam_recent_activity")).rows,
  ).toEqual([{ games: [] }]);
  expect(
    edge.upstream.mock.calls.map(([url]) => new URL(String(url)).pathname),
  ).toEqual([
    "/IPlayerService/GetOwnedGames/v1/",
    "/IPlayerService/GetRecentlyPlayedGames/v1/",
    "/ISteamUser/GetPlayerSummaries/v2/",
  ]);
});

it("shares the database fence, Retry-After and persisted cursor with manual sync", async () => {
  const edge = setupEdge(gate);
  await db.exec("update vault_private.steam_schedule set enabled = true");
  const { lease } = (await gateClaim()) as { lease: string };
  expect(await gateClaim()).toEqual({ state: "busy" });
  expect((await edge.run("outsider")).status).toBe(403);
  expect((await edge.run()).status).toBe(409);
  expect(edge.upstream).not.toHaveBeenCalled();
  await db.exec(
    "update vault_private.steam_schedule set lease_until = now() - interval '1 second'",
  );
  const tick = () => edge.scheduler()(schedulerRequest());
  expect((await tick()).status).toBe(429);
  await db.exec(
    "update vault_private.steam_schedule set retry_at = now() - interval '1 second'",
  );
  expect(await (await tick()).json()).toEqual({ state: "running" });
  expect(await gateFinish(lease, "rate_limited", 900)).toBe(false);
  expect(
    await gate.batch({ p_gate: lease, p_action: "claim", p_steam_id: steamId }),
  ).toEqual({ state: "stale" });
  edge.setProfile("rate-limited");
  expect((await tick()).status).toBe(429);
  const calls = edge.upstream.mock.calls.length;
  const manual = await edge.run();
  expect(manual.status).toBe(429);
  expect(manual.headers.get("Retry-After")).toBe("60");
  expect((await tick()).status).toBe(429);
  expect(edge.upstream).toHaveBeenCalledTimes(calls);
  expect(
    (
      await db.query(
        "select checkpoint->>'cursor' as cursor from steam_sync_runs",
      )
    ).rows,
  ).toEqual([{ cursor: "10" }]);
  await db.exec(
    "update vault_private.steam_schedule set retry_at = now() - interval '1 second'",
  );
  edge.setProfile(null);
  expect(await (await tick()).json()).toEqual({ state: "succeeded" });
});

it("backs off exponentially, caps transient retries, and pauses invalid configuration", async () => {
  for (const delay of [300, 600, 1200, 2400, 3600, 3600]) {
    const { lease } = (await gateClaim("library")) as { lease: string };
    expect(await gateFinish(lease, "transient")).toBe(true);
    expect(await gateClaim("achievements")).toMatchObject({
      state: "cooldown",
      retryAfter: delay,
    });
    await db.exec(
      "update vault_private.steam_schedule set retry_at = now() - interval '1 second'",
    );
  }
  const { lease } = (await gateClaim("library")) as { lease: string };
  await gateFinish(lease, "configuration");
  expect(await gateClaim("library")).toMatchObject({
    state: "cooldown",
    retryAfter: 86400,
  });
});

it("limits dispatch reservations across manual workers and restricts gate access", async () => {
  for (const role of ["anon", "authenticated"]) {
    await expect(
      queryRole(role, "select steam_sync_gate_claim('automatic',$1)", [
        steamId,
      ]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      queryRole(role, "select steam_sync_gate_finish(null,'succeeded',0)"),
    ).rejects.toThrow(/permission denied/);
  }
  await expect(
    queryRole("authenticated", "select steam_sync_gate_cooldown(null,300)"),
  ).rejects.toThrow(/permission denied/);
  await expect(
    queryRole(
      "authenticated",
      "select steam_sync_gated_batch(null,'claim',$1)",
      [steamId],
    ),
  ).rejects.toThrow(/permission denied/);
  await expect(
    queryRole("service_role", "select * from vault_private.steam_schedule"),
  ).rejects.toThrow(/permission denied/);
  for (let i = 0; i < 10; i++) {
    const { lease } = (await gateClaim("library")) as { lease: string };
    expect(await gateFinish(lease, "running")).toBe(true);
  }
  expect(await gateClaim("achievements")).toMatchObject({
    state: "cooldown",
    retryAfter: 60,
  });
});

it("reconciles an accepted library commit with a lost response using persisted history", async () => {
  const edge = setupEdge();
  edge.setIds([1]);
  await db.exec("update vault_private.steam_schedule set enabled = true");
  let lost = false;
  const ambiguousGate: Gate = {
    ...gate,
    batch: async (args) => {
      const result = await gate.batch(args);
      if (args.p_action === "commit" && !lost) {
        lost = true;
        throw new Error("Fixture transport failure");
      }
      return result;
    },
  };
  expect(
    await (
      await edge.scheduler({ gate: ambiguousGate })(schedulerRequest())
    ).json(),
  ).toEqual({ state: "succeeded" });
  expect(lost).toBe(true);
  expect(await gateClaim()).toMatchObject({
    state: "claimed",
    operation: "achievements",
  });
  expect((await db.query("select state from steam_sync_runs")).rows).toEqual([
    { state: "succeeded" },
  ]);
});

it("retries a transient achievement failure without losing the leased AppID", async () => {
  const edge = setupEdge();
  edge.setIds([42]);
  await db.exec("update vault_private.steam_schedule set enabled = true");
  expect(await (await edge.scheduler()(schedulerRequest())).json()).toEqual({
    state: "succeeded",
  });
  let unavailable = true;
  const provider = vi.fn<typeof fetch>(async (url) => {
    const { pathname, searchParams } = new URL(String(url));
    if (pathname.includes("GetGlobalAchievementPercentagesForApp")) {
      expect(searchParams.get("gameid")).toBe("42");
      return Response.json({ achievementpercentages: { achievements: [] } });
    }
    expect(searchParams.get("appid")).toBe("42");
    if (pathname.includes("GetSchemaForGame"))
      return unavailable
        ? new Response(null, { status: 503 })
        : Response.json({ game: { availableGameStats: { achievements: [] } } });
    return Response.json({ playerstats: { success: true, achievements: [] } });
  });
  const tick = () => edge.scheduler({ fetch: provider })(schedulerRequest());
  expect((await tick()).status).toBe(502);
  const cooldown = await tick();
  expect(cooldown.status).toBe(429);
  expect(cooldown.headers.get("Retry-After")).toBe("300");
  expect(provider).toHaveBeenCalledTimes(3);
  expect(
    (
      await db.query(
        "select achievement_checkpoint->>'cursor' as cursor from steam_profile",
      )
    ).rows,
  ).toEqual([{ cursor: "0" }]);
  await db.exec(
    "update vault_private.steam_schedule set retry_at = now() - interval '1 second'",
  );
  unavailable = false;
  expect(await (await tick()).json()).toEqual({ state: "succeeded" });
  expect(await (await tick()).json()).toEqual({ state: "idle" });
  expect(provider).toHaveBeenCalledTimes(6);
});

it("rejects late commits even while the inner lease still appears valid", async () => {
  const { lease } = (await gateClaim("library")) as { lease: string };
  const batch = (args: Args) => gate.batch({ ...args, p_gate: lease });
  const inner = (await batch(claim)) as SyncResult;
  await db.exec(
    "update vault_private.steam_schedule set lease_until = now() - interval '1 second'",
  );
  expect(await batch(commit(inner, [missing(1)]))).toEqual({ state: "stale" });
  expect((await db.query("select * from steam_library")).rows).toEqual([]);
  expect(
    (
      await db.query(
        "select checkpoint->>'cursor' as cursor from steam_sync_runs",
      )
    ).rows,
  ).toEqual([{ cursor: "0" }]);
});

it("installs and disables the named job idempotently and signs the generated request", async () => {
  // Cron, Vault and pg_net are test doubles. pgcrypto itself generates the HMAC.
  await db.exec(`
    create schema extensions;
    create extension pgcrypto with schema extensions;
    create schema vault;
    create table vault.decrypted_secrets(name text primary key, decrypted_secret text);
    create schema cron;
    create table cron.job(jobid bigint generated always as identity, jobname text primary key, schedule text, command text);
    create function cron.schedule(text, text, text) returns bigint language sql as $$
      insert into cron.job (jobname, schedule, command) values ($1,$2,$3)
      on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
      returning jobid
    $$;
    create function cron.unschedule(bigint) returns boolean language sql as $$
      delete from cron.job where jobid = $1 returning true
    $$;
    create schema net;
    create table net.requests(id bigint generated always as identity, url text, headers jsonb, body jsonb);
    create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer)
    returns bigint language sql as $$
      insert into net.requests (url, headers, body) values ($1,$2,$3) returning id
    $$;
  `);
  await db.query(
    "insert into vault.decrypted_secrets values ('vault_steam_scheduler_url',$1),('vault_steam_scheduler_secret',$2)",
    ["https://fixture.supabase.co", schedulerSecret],
  );
  const enable = await readFile(
    "supabase/operations/enable_steam_scheduler.sql",
    "utf8",
  );
  const disable = await readFile(
    "supabase/operations/disable_steam_scheduler.sql",
    "utf8",
  );
  await db.exec(enable);
  await db.exec(enable);
  const { rows } = await db.query<{ command: string; schedule: string }>(
    "select command, schedule from cron.job",
  );
  expect(rows).toHaveLength(1);
  const job = rows[0]!;
  expect(job.schedule).toBe("*/5 * * * *");
  expect(job.command).not.toContain(schedulerSecret);
  await db.exec(job.command);
  const [request] = (
    await db.query<{
      url: string;
      headers: Record<string, string>;
      body: unknown;
    }>(
      "select r.url, r.headers, r.body from net.requests r join vault_private.steam_schedule s on s.last_request_id = r.id",
    )
  ).rows;
  expect(request?.url).toBe(
    "https://fixture.supabase.co/functions/v1/steam-scheduler",
  );
  const scheduler = setupEdge().scheduler({
    now: Date.now,
    gate: { ...gate, claim: async () => ({ state: "idle" }) },
  });
  const response = await scheduler(
    new Request(request!.url, {
      method: "POST",
      headers: request!.headers,
      body: JSON.stringify(request!.body),
    }),
  );
  expect(await response.json()).toEqual({ state: "idle" });
  await db.exec(disable);
  await db.exec(disable);
  await db.exec(job.command);
  expect((await db.query("select id from net.requests")).rows).toHaveLength(1);
  expect((await db.query("select jobid from cron.job")).rows).toEqual([]);
  expect(await gateClaim()).toEqual({ state: "disabled" });
});

it("records abandoned-lease recovery once and preserves a longer observed provider cooldown", async () => {
  await db.exec("update vault_private.steam_schedule set enabled = true");
  const { lease } = (await gateClaim()) as { lease: string };
  expect(await gate.cooldown({ p_lease: lease, p_retry_seconds: 900 })).toBe(
    true,
  );
  const readRetry = async () =>
    (
      await db.query<{ retry_at: Date; last_result: string | null }>(
        "select retry_at, last_result from vault_private.steam_schedule",
      )
    ).rows;
  const before = await readRetry();
  expect(await gate.cooldown({ p_lease: lease, p_retry_seconds: 30 })).toBe(
    true,
  );
  expect(await readRetry()).toEqual(before);
  await db.exec(
    "update vault_private.steam_schedule set lease_until = now() - interval '1 second'",
  );
  expect(await gateClaim()).toMatchObject({
    state: "cooldown",
    retryAfter: 900,
  });
  expect(await readRetry()).toEqual([
    { ...before[0], last_result: "abandoned" },
  ]);
  expect(await gateClaim("library")).toMatchObject({ state: "cooldown" });
  expect(await readRetry()).toEqual([
    { ...before[0], last_result: "abandoned" },
  ]);
  await db.exec(
    "update vault_private.steam_schedule set retry_at = now() - interval '1 second'",
  );
  expect(await gateClaim()).toMatchObject({ state: "claimed" });
  expect(await gate.cooldown({ p_lease: lease, p_retry_seconds: 3600 })).toBe(
    false,
  );
  expect(await gateFinish(lease, "rate_limited", 3600)).toBe(false);
});

it("persists an achievement Retry-After before the remaining provider reads finish", async () => {
  const edge = setupEdge();
  edge.setIds([42]);
  await db.exec("update vault_private.steam_schedule set enabled = true");
  await edge.scheduler()(schedulerRequest());
  let release!: () => void;
  let recorded!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const persisted = new Promise<void>((resolve) => {
    recorded = resolve;
  });
  const scheduler = edge.scheduler({
    gate: {
      ...gate,
      cooldown: async (args) => {
        const result = await gate.cooldown(args);
        recorded();
        return result;
      },
    },
    fetch: async (input) => {
      if (String(input).includes("GetSchemaForGame"))
        return new Response(null, {
          status: 429,
          headers: { "Retry-After": "900" },
        });
      await pending;
      return new Response(null, { status: 500 });
    },
  });
  const request = scheduler(schedulerRequest());
  try {
    await persisted;
    expect(
      (
        await db.query(
          "select retry_at > now() + interval '14 minutes' as recorded, lease is not null as active from vault_private.steam_schedule",
        )
      ).rows,
    ).toEqual([{ recorded: true, active: true }]);
  } finally {
    release();
  }
  expect((await request).status).toBe(429);
});

it("uses traversal start timestamps and preserves the achievement anchor across batches", async () => {
  const edge = setupEdge();
  edge.setIds([41, 42]);
  await db.exec("update vault_private.steam_schedule set enabled = true");
  const libraryTick = () => edge.scheduler()(schedulerRequest());
  const achievementTick = () =>
    edge.scheduler({
      fetch: async (input) => {
        const path = String(input);
        if (path.includes("GetSchemaForGame"))
          return Response.json({
            game: { availableGameStats: { achievements: [] } },
          });
        if (path.includes("GetPlayerAchievements"))
          return Response.json({
            playerstats: { success: true, achievements: [] },
          });
        return Response.json({ achievementpercentages: { achievements: [] } });
      },
    })(schedulerRequest());
  expect(await (await libraryTick()).json()).toEqual({ state: "succeeded" });
  expect(await (await achievementTick()).json()).toEqual({ state: "running" });
  await db.exec(
    "update vault_private.steam_schedule set achievement_started_at = now() - interval '25 hours'",
  );
  const anchor = async () =>
    (
      await db.query(
        "select achievement_started_at from vault_private.steam_schedule",
      )
    ).rows;
  const started = await anchor();
  expect(await (await achievementTick()).json()).toEqual({
    state: "succeeded",
  });
  expect(await anchor()).toEqual(started);
  expect(await gateClaim()).toMatchObject({
    state: "claimed",
    operation: "achievements",
  });
  // Release the test reservation and make both traversals due. A recent finish
  // with an old start must still be due, with library taking priority.
  await db.exec(
    "update vault_private.steam_schedule set lease = null, lease_until = null; update steam_sync_runs set started_at = now() - interval '25 hours'",
  );
  expect(await gateClaim()).toMatchObject({
    state: "claimed",
    operation: "library",
  });
});

it("replays ambiguous finalization and records zero-item completion before finalization", async () => {
  const edge = setupEdge();
  edge.setIds([]);
  await db.exec("update vault_private.steam_schedule set enabled = true");
  expect(await (await edge.scheduler()(schedulerRequest())).json()).toEqual({
    state: "succeeded",
  });
  const uncertain = vi.fn(async (args: Record<string, unknown>) => {
    const accepted = await gate.finish(args);
    expect(accepted).toBe(true);
    if (uncertain.mock.calls.length === 1)
      throw new Error("Lost finalization response");
    return accepted;
  });
  expect(
    await (
      await edge.scheduler({ gate: { ...gate, finish: uncertain } })(
        schedulerRequest(),
      )
    ).json(),
  ).toEqual({ state: "succeeded" });
  expect(uncertain).toHaveBeenCalledTimes(2);
  expect(await gateClaim()).toEqual({ state: "idle" });

  await db.exec(
    "update vault_private.steam_schedule set achievement_started_at = now() - interval '25 hours', empty_achievement_completed_at = null",
  );
  const expired = vi.fn(async (args: Record<string, unknown>) => {
    await db.exec(
      "update vault_private.steam_schedule set lease_until = now() - interval '1 second'",
    );
    return gate.finish(args);
  });
  const stale = await edge.scheduler({ gate: { ...gate, finish: expired } })(
    schedulerRequest(),
  );
  expect(stale.status).toBe(409);
  expect(await stale.json()).toEqual({ state: "stale" });
  expect(
    (
      await db.query(
        "select empty_achievement_completed_at is not null as recorded from vault_private.steam_schedule",
      )
    ).rows,
  ).toEqual([{ recorded: true }]);
  expect(await gateClaim()).toMatchObject({
    state: "cooldown",
    retryAfter: 300,
  });
  await db.exec(
    "update vault_private.steam_schedule set retry_at = now() - interval '1 second'",
  );
  expect(await gateClaim()).toEqual({ state: "idle" });
});
