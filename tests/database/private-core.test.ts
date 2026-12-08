import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { beforeAll, afterAll, describe, expect, it } from "vitest";

// Actual PostgreSQL engine/policies; only the Supabase-managed Auth schema and JWT subject are fixtures.
const db = new PGlite();
const owner = "00000000-0000-4000-8000-000000000001";
const outsider = "00000000-0000-4000-8000-000000000002";
const tables = [
  "collection_entries",
  "external_identifiers",
  "season_progress",
  "platform_ownership",
];
beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create schema auth;
 create table auth.users(id uuid primary key);
 create table auth.identities(user_id uuid references auth.users, provider text,provider_id text,unique(provider,provider_id));
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 insert into auth.users values ('${outsider}');`);
  await db.exec(
    await readFile("supabase/migrations/202612050001_private_core.sql", "utf8"),
  );
  await db.exec(
    "insert into vault_private.owner_identity(github_id) values ('101')",
  );
  await db.transaction(async (tx) => {
    await tx.query("insert into auth.users values ($1)", [owner]);
    await tx.query("insert into auth.identities values ($1,'github','101')", [
      owner,
    ]);
  });
}, 30000);
afterAll(() => db.close());
async function asRole<T>(
  role: "anon" | "authenticated" | "service_role",
  subject: string,
  sql: string,
) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role " + role);
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
      subject,
    ]);
    return (await tx.query<T>(sql)).rows;
  });
}
const createGame =
  "select public.add_collection_entry('game','Fixture game','Playing','steam','42') as id";
it("rolls back registrations without the matching verified identity", async () => {
  await expect(
    db.transaction(async (tx) => {
      await tx.exec(
        "insert into auth.users values ('00000000-0000-4000-8000-000000000003'); insert into auth.identities values ('00000000-0000-4000-8000-000000000003','github','999')",
      );
    }),
  ).rejects.toThrow("Registration is closed");
});
it("permits owner CRUD and prevents duplicates, invalid statuses and cross-type progress", async () => {
  const [entry] = await asRole<{ id: string }>(
    "authenticated",
    owner,
    createGame,
  );
  const id = entry!.id;
  await expect(asRole("authenticated", owner, createGame)).rejects.toThrow(
    /duplicate key/,
  );
  await expect(
    asRole(
      "authenticated",
      owner,
      `update collection_entries set status='Watched' where id='${id}'`,
    ),
  ).rejects.toThrow(/check constraint/);
  await expect(
    asRole(
      "authenticated",
      owner,
      `insert into season_progress(entry_id,season_number) values ('${id}',1)`,
    ),
  ).rejects.toThrow(/foreign key/);
  await asRole(
    "authenticated",
    owner,
    `insert into platform_ownership(entry_id,platform,platform_game_id) values ('${id}','steam','42')`,
  );
  await asRole(
    "authenticated",
    owner,
    "update platform_ownership set last_synced_at=now()",
  );
  expect(
    await asRole(
      "authenticated",
      owner,
      "select status from collection_entries",
    ),
  ).toEqual([{ status: "Playing" }]);
});
it("denies anonymous and other authenticated users on all collection tables", async () => {
  for (const table of tables) {
    await expect(asRole("anon", "", `select * from ${table}`)).rejects.toThrow(
      /permission denied/,
    );
    expect(
      await asRole("authenticated", outsider, `select * from ${table}`),
    ).toEqual([]);
    expect(
      await asRole(
        "authenticated",
        outsider,
        `delete from ${table} returning *`,
      ),
    ).toEqual([]);
  }
  await expect(asRole("anon", "", createGame)).rejects.toThrow(
    /permission denied/,
  );
  await expect(asRole("authenticated", outsider, createGame)).rejects.toThrow(
    /row-level security/,
  );
  await expect(
    asRole(
      "authenticated",
      outsider,
      "update vault_private.owner_identity set github_id='999'",
    ),
  ).rejects.toThrow(/permission denied/);
  expect(
    await asRole(
      "authenticated",
      outsider,
      "select public.is_vault_owner() as allowed",
    ),
  ).toEqual([{ allowed: false }]);
});

it("upgrades the existing archive; metadata refresh leaves status and season progress untouched", async () => {
  await asRole(
    "authenticated",
    owner,
    "select public.add_collection_entry('movie','Legacy fixture','Watched','test','legacy')",
  );
  await db.exec(
    await readFile(
      "supabase/migrations/202612060001_tmdb_metadata.sql",
      "utf8",
    ),
  );
  expect(
    await asRole(
      "authenticated",
      owner,
      "select status from collection_entries where primary_external_id='legacy'",
    ),
  ).toEqual([{ status: "Watched" }]);
  const details = JSON.stringify({
    kind: "tv",
    id: 7,
    title: "Fixture series",
    seasons: [{ number: 1, episodeCount: null }],
  });
  const save =
    "select public.save_tmdb_details('" +
    details +
    "'::jsonb,'Watchlist') as id";
  const [{ id }] = (await asRole<{ id: string }>(
    "authenticated",
    owner,
    save,
  )) as [{ id: string }];
  await expect(asRole("authenticated", owner, save)).rejects.toThrow(
    /duplicate key/,
  );
  await asRole(
    "authenticated",
    owner,
    `update collection_entries set status='Watching' where id='${id}'`,
  );
  await asRole(
    "authenticated",
    owner,
    `insert into season_progress(entry_id,season_number,watched) values ('${id}',1,true)`,
  );
  await db.exec(
    await readFile(
      "supabase/migrations/202612080001_collection_contexts.sql",
      "utf8",
    ),
  );
  expect(
    await asRole(
      "authenticated",
      owner,
      "select collection_context, status from collection_entries where primary_provider='steam'",
    ),
  ).toEqual([{ collection_context: "steam", status: "Playing" }]);
  await expect(asRole("authenticated", owner, save)).rejects.toThrow(
    /duplicate key/,
  );
  await asRole(
    "authenticated",
    owner,
    `select public.save_tmdb_details('${details}',null)`,
  );
  expect(
    await asRole(
      "authenticated",
      owner,
      `select status,watched,runtime from collection_entries join season_progress on entry_id=id join tmdb_metadata using(entry_id) where id='${id}'`,
    ),
  ).toEqual([{ status: "Watching", watched: true, runtime: null }]);
  for (const table of ["tmdb_metadata", "tmdb_seasons"]) {
    expect(
      await asRole("authenticated", outsider, "select * from " + table),
    ).toEqual([]);
    await expect(asRole("anon", "", "select * from " + table)).rejects.toThrow(
      /permission denied/,
    );
  }
  await asRole(
    "authenticated",
    owner,
    `delete from collection_entries where id='${id}'`,
  );
  expect(
    await asRole("authenticated", owner, "select * from tmdb_seasons"),
  ).toEqual([]);
});

it("scopes canonical game identities and ownership to independent contexts", async () => {
  const insert = (context: string) => `
    with entry as (
      insert into collection_entries(kind,title,status,primary_provider,primary_external_id,collection_context)
      values ('game','Shared fixture','Backlog','igdb','123','${context}') returning id,kind,collection_context
    )
    insert into external_identifiers(entry_id,kind,collection_context,provider,external_id)
    select id,kind,collection_context,'igdb','123' from entry returning entry_id
  `;
  const [manualEntry] = await asRole<{ entry_id: string }>(
    "authenticated",
    owner,
    insert("manual"),
  );
  const [steamEntry] = await asRole<{ entry_id: string }>(
    "authenticated",
    owner,
    insert("steam"),
  );
  const [xboxEntry] = await asRole<{ entry_id: string }>(
    "authenticated",
    owner,
    insert("xbox"),
  );
  const manual = manualEntry!.entry_id;
  const steam = steamEntry!.entry_id;
  const xbox = xboxEntry!.entry_id;
  expect(new Set([manual, steam, xbox]).size).toBe(3);
  for (const context of ["manual", "steam", "xbox"]) {
    await expect(
      asRole("authenticated", owner, insert(context)),
    ).rejects.toThrow(/duplicate key/);
  }
  await expect(
    asRole(
      "authenticated",
      owner,
      `insert into external_identifiers(entry_id,kind,collection_context,provider,external_id)
    values ('${xbox}','game','xbox','steam','95')`,
    ),
  ).rejects.toThrow(/check constraint/);
  await asRole(
    "authenticated",
    owner,
    `insert into external_identifiers(entry_id,kind,collection_context,provider,external_id)
    values ('${steam}','game','steam','steam','95')`,
  );
  await expect(
    asRole(
      "authenticated",
      owner,
      `insert into platform_ownership(entry_id,platform,platform_game_id)
    values ('${xbox}','steam','95')`,
    ),
  ).rejects.toThrow(/foreign key/);
  await asRole(
    "authenticated",
    owner,
    `insert into platform_ownership(entry_id,platform,platform_game_id)
    values ('${steam}','steam','95')`,
  );
  await asRole(
    "authenticated",
    owner,
    `update collection_entries set status='Playing' where id='${steam}'`,
  );
  expect(
    await asRole(
      "authenticated",
      owner,
      "select collection_context,status from collection_entries where primary_external_id='123' order by collection_context",
    ),
  ).toEqual([
    { collection_context: "manual", status: "Backlog" },
    { collection_context: "steam", status: "Playing" },
    { collection_context: "xbox", status: "Backlog" },
  ]);
  await asRole(
    "authenticated",
    owner,
    `delete from collection_entries where id='${steam}'`,
  );
  expect(
    await asRole(
      "authenticated",
      owner,
      "select collection_context from external_identifiers where external_id='123' order by collection_context",
    ),
  ).toEqual([{ collection_context: "manual" }, { collection_context: "xbox" }]);
  expect(
    await asRole("authenticated", outsider, "select * from collection_entries"),
  ).toEqual([]);
});

it("protects shared IGDB metadata and leaves collection state untouched on refresh", async () => {
  await db.exec("create role service_role bypassrls");
  await db.exec(
    await readFile(
      "supabase/migrations/202612080002_igdb_metadata.sql",
      "utf8",
    ),
  );
  const catalog = "select metadata from igdb_metadata";
  const gameRows =
    "select * from collection_entries where primary_external_id='123' order by id";
  const before = await asRole("authenticated", owner, gameRows);
  expect(before).toHaveLength(2);
  const write =
    'select public.save_igdb_metadata(123,\'{"id":123,"title":"Fresh"}\',\'2026-12-08T10:00:00Z\')';
  await expect(asRole("authenticated", owner, write)).rejects.toThrow(
    /permission denied/,
  );
  await expect(asRole("authenticated", outsider, write)).rejects.toThrow(
    /permission denied/,
  );
  await expect(asRole("anon", "", write)).rejects.toThrow(/permission denied/);
  await expect(asRole("anon", "", catalog)).rejects.toThrow(
    /permission denied/,
  );
  await expect(
    asRole("authenticated", owner, "delete from igdb_metadata"),
  ).rejects.toThrow(/permission denied/);
  await asRole("service_role", "", write);
  await asRole(
    "service_role",
    "",
    'select public.save_igdb_metadata(123,\'{"id":123,"title":"Stale"}\',\'2026-12-08T09:00:00Z\')',
  );
  await expect(
    asRole(
      "service_role",
      "",
      'select public.save_igdb_metadata(123,\'{"id":124,"title":"Wrong"}\',now())',
    ),
  ).rejects.toThrow(/check constraint/);
  expect(await asRole("authenticated", owner, catalog)).toEqual([
    { metadata: { id: 123, title: "Fresh" } },
  ]);
  expect(await asRole("authenticated", outsider, catalog)).toEqual([]);
  expect(await asRole("authenticated", owner, gameRows)).toEqual(before);
});

it("manages only the manual copy via the deployed game write paths", async () => {
  const id = "8765";
  for (const context of ["steam", "xbox"]) {
    await asRole(
      "authenticated",
      owner,
      `
      with entry as (
        insert into collection_entries (kind, title, status, primary_provider, primary_external_id, collection_context)
        values ('game','Platform fixture','Playing','igdb','${id}','${context}') returning id,kind,collection_context
      )
      insert into external_identifiers (entry_id,kind,collection_context,provider,external_id)
      select id,kind,collection_context,'igdb','${id}' from entry
    `,
    );
  }
  await asRole(
    "service_role",
    "",
    `
    select public.save_igdb_metadata(${id}, '{"id":${id},"title":"Shared fixture"}', now())
  `,
  );
  const add = `select public.add_collection_entry('game','Shared fixture','Wishlist','igdb','${id}') as id`;
  await expect(asRole("anon", "", add)).rejects.toThrow(/permission denied/);
  await expect(asRole("authenticated", outsider, add)).rejects.toThrow(
    /row-level security/,
  );
  const attempts = await Promise.allSettled([
    asRole<{ id: string }>("authenticated", owner, add),
    asRole<{ id: string }>("authenticated", owner, add),
  ]);
  const [created, duplicate] = attempts;
  expect(created.status).toBe("fulfilled");
  expect(duplicate.status === "rejected" && duplicate.reason.message).toMatch(
    /duplicate key/,
  );
  if (created.status !== "fulfilled") throw created.reason;
  const manual = created.value[0]!.id;
  const scope = "kind='game' and collection_context='manual'";
  const read = `select id,status,collection_context from collection_entries where primary_external_id='${id}' order by collection_context`;
  const copies = await asRole<{
    id: string;
    status: string;
    collection_context: string;
  }>("authenticated", owner, read);
  expect(
    copies.map(({ collection_context, status }) => [
      collection_context,
      status,
    ]),
  ).toEqual([
    ["manual", "Wishlist"],
    ["steam", "Playing"],
    ["xbox", "Playing"],
  ]);
  const change = (entryId: string, status: string) =>
    `update collection_entries set status='${status}' where ${scope} and id='${entryId}' returning status`;
  const remove = (entryId: string) =>
    `delete from collection_entries where ${scope} and id='${entryId}' returning id`;
  for (const copy of copies.slice(1)) {
    expect(
      await asRole("authenticated", owner, change(copy.id, "Completed")),
    ).toEqual([]);
    expect(await asRole("authenticated", owner, remove(copy.id))).toEqual([]);
  }
  expect(
    await asRole("authenticated", outsider, change(manual, "Completed")),
  ).toEqual([]);
  expect(await asRole("authenticated", outsider, remove(manual))).toEqual([]);
  await expect(
    asRole("authenticated", owner, change(manual, "Watched")),
  ).rejects.toThrow(/check constraint/);
  for (const status of ["Backlog", "Playing", "Completed", "Wishlist"]) {
    expect(
      await asRole("authenticated", owner, change(manual, status)),
    ).toEqual([{ status }]);
  }
  expect(await asRole("authenticated", owner, read)).toEqual(copies);
  expect(await asRole("authenticated", owner, remove(manual))).toEqual([
    { id: manual },
  ]);
  expect(await asRole("authenticated", owner, read)).toEqual(copies.slice(1));
  expect(
    await asRole(
      "authenticated",
      owner,
      `
    select collection_context from external_identifiers where external_id='${id}' order by collection_context
  `,
    ),
  ).toEqual([{ collection_context: "steam" }, { collection_context: "xbox" }]);
  expect(
    await asRole(
      "authenticated",
      owner,
      `select metadata from igdb_metadata where igdb_id=${id}`,
    ),
  ).toEqual([{ metadata: { id: Number(id), title: "Shared fixture" } }]);
});

describe("Phase 6.2 Steam architecture", () => {
  const steamId = "10000000000000001";
  const steamTables = [
    "steam_profile",
    "steam_library",
    "steam_achievement_definitions",
    "steam_achievement_progress",
    "steam_player_stats",
    "steam_sync_runs",
  ];
  const asOwner = (sql: string) => asRole("authenticated", owner, sql);
  const asSync = (sql: string) => asRole("service_role", "", sql);
  const insertApp = `insert into steam_library (app_id, steam_id) values (101,'${steamId}')`;

  it("applies additively to the seeded archive and keeps registration closed", async () => {
    await asOwner(`insert into season_progress (entry_id, season_number, watched)
      select public.save_tmdb_details(
        '{"kind":"tv","id":8,"title":"Upgrade fixture","seasons":[{"number":1}]}',
        'Watching'
      ), 1, true`);
    const snapshot = () =>
      Promise.all(
        [
          ...tables,
          "igdb_metadata",
          "tmdb_metadata",
          "tmdb_seasons",
          "auth.users",
          "auth.identities",
          "vault_private.owner_identity",
        ].map((table) =>
          db.query(`select to_jsonb(t) as data from ${table} t order by data`),
        ),
      );
    const before = await snapshot();
    expect(before.every(({ rows }) => rows.length > 0)).toBe(true);
    await db.exec(
      await readFile(
        "supabase/migrations/202612080003_steam_architecture.sql",
        "utf8",
      ),
    );
    expect(await snapshot()).toEqual(before);
    await expect(
      db.exec(
        "insert into auth.users values ('00000000-0000-4000-8000-000000000004')",
      ),
    ).rejects.toThrow("Registration is closed");
    await asSync(
      `insert into steam_profile (steam_id, observed_at) values ('${steamId}', now())`,
    );
    await asSync(insertApp);
    await asSync(
      "update steam_library set igdb_id=8765, igdb_mapping='matched' where app_id=101",
    );
    for (const [appId, mapping, igdbId] of [
      [102, "matched", 8765],
      [103, "missing", null],
      [104, "ambiguous", null],
    ]) {
      await asSync(`insert into steam_library (app_id, steam_id, igdb_mapping, igdb_id)
        values (${appId},'${steamId}','${mapping}',${igdbId})`);
    }
    await asSync(
      "insert into steam_achievement_definitions (app_id, achievement_key, global_percent) values (101,'fixture_unlock',0),(101,'fixture_locked',null),(101,'fixture_unknown',null)",
    );
    await asSync(
      "insert into steam_achievement_progress values (101,'fixture_unlock',true,now(),now()),(101,'fixture_locked',false,null,now())",
    );
    await asSync(
      "insert into steam_player_stats values (101,'fixture_score',0,now())",
    );
    await asSync(
      `insert into steam_sync_runs (steam_id) values ('${steamId}')`,
    );
  });

  it("enforces owner-only reads and status updates, with no client telemetry writes", async () => {
    for (const table of steamTables) {
      expect(await asOwner(`select * from ${table}`)).not.toHaveLength(0);
      expect(
        await asRole("authenticated", outsider, `select * from ${table}`),
      ).toEqual([]);
      await expect(
        asRole("anon", "", `select * from ${table}`),
      ).rejects.toThrow(/permission denied/);
      await expect(asOwner(`delete from ${table}`)).rejects.toThrow(
        /permission denied/,
      );
      await expect(asSync(`delete from ${table}`)).rejects.toThrow(
        /permission denied/,
      );
    }
    const updateStatus =
      "update steam_library set status='Playing' where app_id=101 returning status";
    expect(await asRole("authenticated", outsider, updateStatus)).toEqual([]);
    await expect(asRole("anon", "", updateStatus)).rejects.toThrow(
      /permission denied/,
    );
    await expect(asSync(updateStatus)).rejects.toThrow(/permission denied/);
    await expect(asOwner(insertApp)).rejects.toThrow(/permission denied/);
    await expect(
      asOwner("update steam_library set total_minutes=0"),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asOwner("update steam_library set status='Watched'"),
    ).rejects.toThrow(/check constraint/);
    expect(await asOwner(updateStatus)).toEqual([{ status: "Playing" }]);
  });

  it("keeps AppID identity, mappings and statuses independent of the legacy contexts", async () => {
    await expect(asSync(insertApp)).rejects.toThrow(/duplicate key/);
    await expect(
      asSync(
        "insert into steam_profile (steam_id, observed_at) values ('10000000000000002',now())",
      ),
    ).rejects.toThrow(/duplicate key/);
    await expect(
      asSync("update steam_library set app_id=105 where app_id=101"),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asSync(
        "update steam_library set igdb_mapping='ambiguous' where app_id=101",
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      asSync("update steam_library set igdb_id=99999 where app_id=101"),
    ).rejects.toThrow(/foreign key/);
    await expect(
      asSync(`insert into steam_library (app_id, steam_id, status)
      values (105, '${steamId}', 'Completed')`),
    ).rejects.toThrow(/permission denied/);
    const legacy = () =>
      asOwner(
        "select collection_context, status from collection_entries where primary_external_id='8765' order by collection_context",
      );
    await asOwner(
      "select public.add_collection_entry('game','Fixture manual copy','Wishlist','igdb','8765')",
    );
    const copies = await legacy();
    expect(copies).toEqual([
      { collection_context: "manual", status: "Wishlist" },
      { collection_context: "steam", status: "Playing" },
      { collection_context: "xbox", status: "Playing" },
    ]);
    expect(
      await asOwner(
        "select app_id, igdb_id, igdb_mapping, status from steam_library order by app_id",
      ),
    ).toEqual([
      {
        app_id: 101,
        igdb_id: 8765,
        igdb_mapping: "matched",
        status: "Playing",
      },
      {
        app_id: 102,
        igdb_id: 8765,
        igdb_mapping: "matched",
        status: "Unassigned",
      },
      {
        app_id: 103,
        igdb_id: null,
        igdb_mapping: "missing",
        status: "Unassigned",
      },
      {
        app_id: 104,
        igdb_id: null,
        igdb_mapping: "ambiguous",
        status: "Unassigned",
      },
    ]);
    await asOwner(
      "update steam_library set status='Completed' where app_id=101",
    );
    expect(await legacy()).toEqual(copies);
    await asOwner(
      "delete from collection_entries where primary_external_id='8765' and collection_context='manual'",
    );
    expect(await legacy()).toEqual(copies.slice(1));
    expect(
      await asOwner("select status from steam_library where app_id=101"),
    ).toEqual([{ status: "Completed" }]);
    expect(
      await asOwner("select igdb_id from igdb_metadata where igdb_id=8765"),
    ).toEqual([{ igdb_id: 8765 }]);
    expect(
      await asOwner(
        "select * from platform_ownership where platform_game_id in ('101','102','103','104')",
      ),
    ).toEqual([]);
  });

  it("preserves zero, unknown, manual status and last-known data across sync results", async () => {
    await asSync(`insert into steam_library (app_id, steam_id, total_minutes)
      values (101,'${steamId}',0)
      on conflict (app_id) do update set total_minutes=excluded.total_minutes`);
    await expect(
      asSync("update steam_library set linux_minutes=-1"),
    ).rejects.toThrow(/check constraint/);
    await expect(
      asSync("update steam_achievement_definitions set global_percent=101"),
    ).rejects.toThrow(/check constraint/);
    await expect(
      asSync(
        "insert into steam_achievement_progress values (101,'missing_key',false,null,now())",
      ),
    ).rejects.toThrow(/foreign key/);
    await expect(
      asSync(
        "update steam_achievement_progress set unlocked_at=now() where not unlocked",
      ),
    ).rejects.toThrow(/check constraint/);
    const readLibrary = () =>
      asOwner(
        "select status,total_minutes,recent_minutes,linux_minutes,last_played_at,removed_at from steam_library where app_id=101",
      );
    const before = [
      {
        status: "Completed",
        total_minutes: 0,
        recent_minutes: null,
        linux_minutes: null,
        last_played_at: null,
        removed_at: null,
      },
    ];
    expect(await readLibrary()).toEqual(before);
    expect(
      await asOwner(`select d.achievement_key, d.global_percent::text, p.unlocked, p.unlocked_at is not null as has_time
      from steam_achievement_definitions d left join steam_achievement_progress p using (app_id, achievement_key)
      order by d.achievement_key`),
    ).toEqual([
      {
        achievement_key: "fixture_locked",
        global_percent: null,
        unlocked: false,
        has_time: false,
      },
      {
        achievement_key: "fixture_unknown",
        global_percent: null,
        unlocked: null,
        has_time: false,
      },
      {
        achievement_key: "fixture_unlock",
        global_percent: "0",
        unlocked: true,
        has_time: true,
      },
    ]);
    expect(
      await asOwner("select app_id,value::text from steam_player_stats"),
    ).toEqual([{ app_id: 101, value: "0" }]);
    const start = `insert into steam_sync_runs (steam_id) values ('${steamId}')`;
    await expect(asSync(start)).rejects.toThrow(/duplicate key/);
    await expect(
      asSync("update steam_sync_runs set state='failed'"),
    ).rejects.toThrow(/check constraint/);
    await asSync(
      `update steam_sync_runs set checkpoint='{"next_app":102}', updated_at=now() where state='running'`,
    );
    expect(
      await asOwner(
        "select checkpoint from steam_sync_runs where state='running'",
      ),
    ).toEqual([{ checkpoint: { next_app: 102 } }]);
    await asSync(
      "update steam_sync_runs set state='partial', finished_at=now(), result_code='batch_limited' where state='running'",
    );
    await asSync(start);
    await expect(
      asSync(`with batch as (
        update steam_library set total_minutes=90 where app_id=101 returning app_id
      )
      update steam_sync_runs set checkpoint='[]' from batch where state='running'`),
    ).rejects.toThrow(/check constraint/);
    await asSync(
      "update steam_sync_runs set state='failed', finished_at=now(), result_code='provider_unavailable' where state='running'",
    );
    expect(
      await asOwner(
        "select state, result_code from steam_sync_runs order by state",
      ),
    ).toEqual([
      { state: "failed", result_code: "provider_unavailable" },
      { state: "partial", result_code: "batch_limited" },
    ]);
    expect(await readLibrary()).toEqual(before);
  });
});
