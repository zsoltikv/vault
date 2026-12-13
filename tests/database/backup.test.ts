import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import schema from "../../src/services/backupSchema.json";
import {
  readBackup,
  validateBackup,
  type BackupDocument,
  type RestorePreview,
} from "../../src/services/backupContract";

const db = new PGlite();
const owner = "10000000-0000-4000-8000-000000000001";
const outsider = "10000000-0000-4000-8000-000000000002";
const movie = "10000000-0000-4000-8000-000000000003";
const tv = "10000000-0000-4000-8000-000000000004";
const game = "10000000-0000-4000-8000-000000000005";
const legacy = "10000000-0000-4000-8000-000000000006";
const targetMovie = "10000000-0000-4000-8000-000000000007";
const unsupported = "10000000-0000-4000-8000-000000000008";
const stamp = "2024-01-02T03:04:05.001+00:00";
const migrationDir = "supabase/migrations";
const consoleMigration = "202612130013_console_archive.sql";
const ignoredMigration = "202612130014_steam_ignored_status.sql";
let backup: BackupDocument;

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create table auth.identities(user_id uuid references auth.users, provider text, provider_id text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    insert into auth.users values ('${outsider}');`);
  for (const migration of (await readdir(migrationDir)).sort()) {
    if (
      !migration.endsWith(".sql") ||
      [consoleMigration, ignoredMigration].includes(migration)
    )
      continue;
    await db.exec(await readFile(`${migrationDir}/${migration}`, "utf8"));
  }
  await db.exec(`
    insert into vault_private.owner_identity(github_id) values ('101');
    insert into auth.users values ('${owner}');
    insert into auth.identities values ('${owner}','github','101');`);
  await seed();
  await db.exec(
    `update public.collection_entries set status='Backlog' where id='${game}'`,
  );
  backup = await rpc("export_vault_backup()");
  await db.exec(await readFile(`${migrationDir}/${consoleMigration}`, "utf8"));
  const preserved = await db.query(
    "select status, xbox_status, playstation_status from public.collection_entries where id=$1",
    [game],
  );
  expect(preserved.rows).toEqual([
    { status: "Backlog", xbox_status: null, playstation_status: null },
  ]);
  expect((await rpc<BackupDocument>("export_vault_backup()")).entries).toEqual(
    backup.entries,
  );
  // Keep the original suite's fixture statuses after the preservation rehearsal.
  await db.exec(
    `update public.collection_entries set status='Wishlist' where id='${game}'`,
  );
  backup = await rpc("export_vault_backup()");
  const libraryBefore = (await db.query("select * from public.steam_library"))
    .rows;
  await db.exec(await readFile(`${migrationDir}/${ignoredMigration}`, "utf8"));
  expect((await db.query("select * from public.steam_library")).rows).toEqual(
    libraryBefore,
  );
  expect(validateBackup(await rpc("export_vault_backup()"))).toEqual({
    ...backup,
    exported_at: expect.any(String),
  });
}, 30_000);

afterAll(() => db.close());

beforeEach(async () => {
  await db.exec(`delete from public.collection_entries;
    update public.steam_library set igdb_id=null,igdb_mapping='unresolved';
    delete from public.igdb_metadata;
    delete from public.steam_library;
    delete from public.steam_profile;`);
});

async function seed() {
  await db.exec(`
    insert into public.collection_entries values
      ('${movie}','movie','Fixture Movie','Watched','tmdb','123','${stamp}','manual'),
      ('${tv}','tv','Fixture Show','Watching','tmdb','124','${stamp}','manual'),
      ('${game}','game','Fixture Game','Wishlist','igdb','15','${stamp}','manual'),
      ('${legacy}','game','Legacy Game','Playing','steam','42','${stamp}','steam'),
      ('${unsupported}','game','Excluded Game','Playing','xbox','77','${stamp}','xbox');
    insert into public.external_identifiers values
      ('movie','tmdb','123','${movie}','manual'),('movie','imdb','tt123','${movie}','manual'),
      ('tv','tmdb','124','${tv}','manual'),('game','igdb','15','${game}','manual'),
      ('game','steam','42','${legacy}','steam'),('game','igdb','15','${legacy}','steam'),
      ('game','xbox','77','${unsupported}','xbox');
    insert into public.season_progress(entry_id,season_number,watched) values ('${tv}',0,true),('${tv}',1,false);
    insert into public.tmdb_metadata(entry_id,kind,external_id,genres)
      values ('${movie}','movie','123','[{"id":1,"name":"Fixture","discard":"not in export"}]'),('${tv}','tv','124','[]');
    insert into public.tmdb_seasons(entry_id,season_number,name,episode_count) values ('${tv}',0,'Specials',3);
    insert into public.igdb_metadata values (15,'{"id":15,"title":"Fixture Game","releasedAt":null,"cover":null,
      "overview":null,"artwork":null,"genres":[],"platforms":[],"externalGames":[],"discard":"not in export"}','${stamp}');
    insert into public.platform_ownership(entry_id,platform,platform_game_id,first_imported_at,last_synced_at)
      values ('${legacy}','steam','42','${stamp}','${stamp}');
    insert into public.steam_profile(steam_id,observed_at) values ('10000000000000001','${stamp}');
    insert into public.steam_library(app_id,steam_id,igdb_id,igdb_mapping,status,total_minutes)
      values (42,'10000000000000001',15,'matched','Completed',432);
  `);
}

async function steamPrerequisite() {
  await db.exec(`insert into public.steam_profile(steam_id,observed_at) values ('10000000000000001','${stamp}');
    insert into public.steam_library(app_id,steam_id,total_minutes) values (42,'10000000000000001',999);`);
}

const rpc = <T>(
  call: string,
  args: unknown[] = [],
  role = "authenticated",
  subject = owner,
) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role " + role);
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
      subject,
    ]);
    const result = await tx.query<{ value: T }>(
      "select public." + call + " as value",
      args,
    );
    return result.rows[0]!.value;
  });
const preview = (value: unknown = backup) =>
  rpc<RestorePreview>("preview_vault_restore($1)", [JSON.stringify(value)]);
const apply = (revision: string, value: unknown = backup) =>
  rpc<RestorePreview>("apply_vault_restore($1,$2)", [
    JSON.stringify(value),
    revision,
  ]);

test("adds Xbox, PlayStation and dual-platform titles atomically under owner RLS", async () => {
  const add = "add_console_game($1,$2,$3,$4)";
  const args = ["Synthetic console title", 99, "Playing", "Completed"];
  await expect(rpc(add, args, "anon", outsider)).rejects.toThrow(
    /permission denied/,
  );
  await expect(rpc(add, args, "authenticated", outsider)).rejects.toThrow(
    /Owner access required/,
  );
  await expect(
    rpc(add, ["Invalid", 88, "Backlog", "Completed"]),
  ).rejects.toThrow(/console_xbox_status/);
  await expect(rpc(add, ["Missing", 88, null, null])).rejects.toThrow(
    /Choose at least one/,
  );
  const xbox = await rpc<string>(add, ["Xbox only", 88, "Wishlist", null]);
  await rpc(add, ["PlayStation only", 89, null, "Playing"]);
  const dual = await rpc<string>(add, args);
  await expect(rpc(add, args)).rejects.toThrow(/duplicate key/);
  await expect(
    db.query(
      "update public.collection_entries set playstation_status='Backlog' where id=$1",
      [dual],
    ),
  ).rejects.toThrow(/console_playstation_status/);
  await expect(
    db.exec(
      "insert into public.collection_entries(kind,title,status,primary_provider,primary_external_id,xbox_status) values ('game','Orphan','Playing','igdb','911','Playing')",
    ),
  ).rejects.toThrow(/foreign key/);

  for (const role of ["anon", "authenticated"]) {
    const check = db.transaction(async (tx) => {
      await tx.exec("set local role " + role);
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        outsider,
      ]);
      expect(
        (await tx.query("select xbox_status from public.collection_entries"))
          .rows,
      ).toEqual([]);
      expect(
        (
          await tx.query(
            "update public.collection_entries set xbox_status=null returning id",
          )
        ).rows,
      ).toEqual([]);
    });
    if (role === "anon")
      await expect(check).rejects.toThrow(/permission denied/);
    else await check;
  }
  await db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
      owner,
    ]);
    await tx.query(
      "update public.collection_entries set xbox_status=null where id=$1",
      [dual],
    );
    await tx.query("delete from public.collection_entries where id=$1", [xbox]);
  });
  const snapshot = validateBackup(await rpc("export_vault_backup()"));
  expect(snapshot.version).toBe(2);
  expect(snapshot.console_platforms).toEqual(
    expect.arrayContaining([
      { entry_id: dual, platform: "playstation", status: "Completed" },
    ]),
  );
  expect(snapshot.console_platforms).toHaveLength(2);
});

test("round-trips both consoles, remaps canonical IDs, keeps conflicts and rejects stale previews", async () => {
  await seed();
  await db.query(
    "update public.collection_entries set xbox_status='Completed', playstation_status='Playing' where id=$1",
    [game],
  );
  await expect(
    db.query(
      "update public.collection_entries set xbox_status='Playing' where id=$1",
      [legacy],
    ),
  ).rejects.toThrow(/console_status_scope/);
  const snapshot = validateBackup(await rpc("export_vault_backup()"));
  expect(snapshot.version).toBe(2);
  expect(snapshot.console_platforms).toEqual([
    { entry_id: game, platform: "playstation", status: "Playing" },
    { entry_id: game, platform: "xbox", status: "Completed" },
  ]);
  for (const console_platforms of [
    [{ entry_id: game, platform: "switch", status: "Playing" }],
    [{ entry_id: movie, platform: "xbox", status: "Playing" }],
    [{ entry_id: game, platform: "xbox", status: "Backlog" }],
    [snapshot.console_platforms, snapshot.console_platforms].flat(),
  ]) {
    const invalid = { ...snapshot, console_platforms };
    expect(() => validateBackup(invalid)).toThrow();
    await expect(preview(invalid)).rejects.toThrow();
  }
  const stale = await preview(snapshot);
  await db.query(
    "update public.collection_entries set xbox_status='Playing' where id=$1",
    [game],
  );
  await expect(apply(stale.revision, snapshot)).rejects.toThrow(/stale/);

  await db.query("delete from public.collection_entries where id=$1", [game]);
  const dest = await rpc<string>("add_console_game($1,$2,$3,$4)", [
    "Matching canonical title",
    15,
    "Wishlist",
    null,
  ]);
  expect(dest).not.toBe(game);
  const incoming = await preview(snapshot);
  expect(incoming.counts.console_platforms).toEqual({
    add: 1,
    match: 0,
    keep: 1,
    update: 0,
  });
  await apply(incoming.revision, snapshot);
  const restored = await rpc<BackupDocument>("export_vault_backup()");
  expect(restored.console_platforms).toEqual([
    { entry_id: dest, platform: "playstation", status: "Playing" },
    { entry_id: dest, platform: "xbox", status: "Wishlist" },
  ]);
  const repeat = await preview(snapshot);
  expect(repeat.counts.console_platforms).toEqual({
    add: 0,
    match: 1,
    keep: 1,
    update: 0,
  });
  await apply(repeat.revision, snapshot);
  expect(
    (await rpc<BackupDocument>("export_vault_backup()")).console_platforms,
  ).toEqual(restored.console_platforms);
  await apply((await preview(backup)).revision, backup);
  expect(
    (await rpc<BackupDocument>("export_vault_backup()")).console_platforms,
  ).toEqual(restored.console_platforms);

  await db.query("delete from public.collection_entries where id=$1", [dest]);
  const missing = await preview(snapshot);
  expect(missing.counts.console_platforms?.add).toBe(2);
  await apply(missing.revision, snapshot);
  expect(
    (await rpc<BackupDocument>("export_vault_backup()")).console_platforms,
  ).toEqual(snapshot.console_platforms);
});

test("validates ownership timestamp order at PostgreSQL precision", async () => {
  const link = (backup.ownership as Record<string, unknown>[])[0]!;
  const first_imported_at = "2024-01-02T03:04:05.001002Z";
  const last_synced_at = "2024-01-02T04:04:05.001001+01:00";
  const invalid = {
    ...backup,
    ownership: [{ ...link, first_imported_at, last_synced_at }],
  };
  expect(() => validateBackup(invalid)).toThrow(/relationship/);
  await expect(preview(invalid)).rejects.toThrow(/relationship/);
  const valid = {
    ...invalid,
    ownership: [
      { ...link, first_imported_at, last_synced_at: first_imported_at },
    ],
  };
  expect(validateBackup(valid)).toEqual(valid);
  expect((await preview(valid)).missingSteamAppIds).toEqual([42]);
});

test("round trips all supported relationships and timestamps into an initialized empty archive", async () => {
  expect(validateBackup(backup)).toEqual(backup);
  expect(JSON.stringify(backup)).not.toMatch(
    /discard|Excluded Game|total_minutes|10000000000000001|"access_token"|"lease"|"checkpoint"/,
  );
  const missing = await preview();
  expect(missing.missingSteamAppIds).toEqual([42]);
  await expect(apply(missing.revision)).rejects.toThrow("blockers");
  expect(
    (await db.query("select id from public.collection_entries")).rows,
  ).toHaveLength(0);
  await steamPrerequisite();
  const ready = await preview();
  expect(ready.counts.entries.add).toBe(4);
  expect(ready.counts.steam_statuses.update).toBe(1);
  expect(await apply(ready.revision)).toEqual(ready);
  const second = await rpc<BackupDocument>("export_vault_backup()");
  expect({ ...second, exported_at: backup.exported_at }).toEqual(backup);
  expect(
    (await db.query("select status,total_minutes from public.steam_library"))
      .rows,
  ).toEqual([{ status: "Completed", total_minutes: 999 }]);
  const repeat = await preview();
  expect(repeat.counts.entries).toEqual({
    add: 0,
    match: 4,
    keep: 0,
    update: 0,
  });
  await apply(repeat.revision);
});

test("remaps canonical matches, preserves edits and unrelated rows, and rejects stale previews", async () => {
  await steamPrerequisite();
  await db.exec(`
    insert into public.collection_entries values ('${targetMovie}','movie','Edited','Watchlist','tmdb','123','${stamp}','manual');
    insert into public.external_identifiers values ('movie','tmdb','123','${targetMovie}','manual');
    select public.add_collection_entry('movie','Unrelated','Watchlist','tmdb','777');`);
  const first = await preview();
  expect(first.counts.entries.keep).toBe(1);
  await db.exec("update public.steam_library set status='Playing'");
  await expect(apply(first.revision)).rejects.toThrow("stale");
  await apply((await preview()).revision);
  expect(
    (
      await db.query(
        "select title,status from public.collection_entries where kind='movie' order by title",
      )
    ).rows,
  ).toEqual([
    { title: "Edited", status: "Watchlist" },
    { title: "Unrelated", status: "Watchlist" },
  ]);
  expect(
    (
      await db.query(
        "select entry_id from public.external_identifiers where provider='imdb'",
      )
    ).rows,
  ).toEqual([{ entry_id: targetMovie }]);
  expect(
    (await db.query("select status from public.steam_library")).rows,
  ).toEqual([{ status: "Playing" }]);
});

test.each([1, 2])(
  "round trips Ignored in backup v%i without overwriting conflicting statuses",
  async (version) => {
    await seed();
    if (version === 2)
      await db.exec(`update public.collection_entries set xbox_status='Playing',
      playstation_status='Completed' where id='${game}'`);
    const change = (status: string, subject = owner) =>
      db.transaction(async (tx) => {
        await tx.exec("set local role authenticated");
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
          subject,
        ]);
        return (
          await tx.query(
            "update public.steam_library set status=$1 where app_id=42 returning status",
            [status],
          )
        ).rows;
      });
    expect(await change("Ignored", outsider)).toEqual([]);
    await expect(change("Invalid")).rejects.toMatchObject({ code: "23514" });
    expect(await change("Ignored")).toEqual([{ status: "Ignored" }]);
    const exported = validateBackup(await rpc("export_vault_backup()"));
    expect(exported.version).toBe(version);
    expect(exported.steam_statuses).toEqual([
      { app_id: 42, status: "Ignored" },
    ]);
    await change("Wishlist");
    const conflict = await preview(exported);
    expect(conflict.counts.steam_statuses.keep).toBe(1);
    await apply(conflict.revision, exported);
    expect(
      (await db.query("select status from public.steam_library")).rows,
    ).toEqual([{ status: "Wishlist" }]);
    await change("Unassigned");
    if (version === 2)
      await db.exec(`update public.collection_entries set xbox_status='Wishlist',
      playstation_status=null where id='${game}'`);
    const ready = await preview(exported);
    expect(ready.counts.steam_statuses.update).toBe(1);
    await apply(ready.revision, exported);
    expect(
      (await db.query("select status,total_minutes from public.steam_library"))
        .rows,
    ).toEqual([{ status: "Ignored", total_minutes: 432 }]);
    if (version === 2)
      expect(
        (
          await db.query(
            "select xbox_status,playstation_status from public.collection_entries where id=$1",
            [game],
          )
        ).rows,
      ).toEqual([{ xbox_status: "Wishlist", playstation_status: "Completed" }]);
  },
);

test("rolls back earlier writes if a later restore step fails", async () => {
  await steamPrerequisite();
  await db.exec(`create function public.reject_fixture() returns trigger language plpgsql as $$
    begin raise exception 'Fixture failure'; end $$;
    create trigger reject_fixture before insert on public.tmdb_seasons for each row execute function public.reject_fixture();`);
  try {
    await expect(apply((await preview()).revision)).rejects.toThrow(
      "Fixture failure",
    );
    expect(
      (await db.query("select id from public.collection_entries")).rows,
    ).toHaveLength(0);
    expect(
      (await db.query("select status from public.steam_library")).rows,
    ).toEqual([{ status: "Unassigned" }]);
  } finally {
    await db.exec(
      "drop trigger reject_fixture on public.tmdb_seasons; drop function public.reject_fixture()",
    );
  }
});

test("validates the allowlist on both sides and denies direct unauthorized calls", async () => {
  expect(
    (await db.query("select vault_private.backup_schema() as value")).rows,
  ).toEqual([{ value: schema }]);
  const invalid = [
    { ...backup, version: 2 },
    { ...backup, access_token: "fixture" },
    {
      ...backup,
      entries: [
        { ...(backup.entries as object[])[0], status: "Playing" },
        ...(backup.entries as object[]).slice(1),
      ],
    },
    { ...backup, identifiers: [] },
    {
      ...backup,
      entries: [
        ...(backup.entries as object[]),
        ...(backup.entries as object[]).slice(0, 1),
      ],
    },
    {
      ...backup,
      igdb: [
        {
          ...(backup.igdb as { metadata: object }[])[0],
          metadata: {
            ...(backup.igdb as { metadata: object }[])[0]!.metadata,
            secret: "fixture",
          },
        },
      ],
    },
  ];
  for (const value of invalid) {
    expect(() => validateBackup(value)).toThrow();
    await expect(preview(value)).rejects.toThrow(/Invalid|Duplicate/);
    await expect(apply("fake", value)).rejects.toThrow(/Invalid|Duplicate/);
  }
  await expect(
    preview({ ...backup, unknown: "x".repeat(8 * 1024 * 1024) }),
  ).rejects.toThrow("8 MiB");
  await expect(readBackup(new File(["{"], "broken.json"))).rejects.toThrow(
    "not valid",
  );
  await expect(
    readBackup(new File([new Uint8Array(8 * 1024 * 1024 + 1)], "large.json")),
  ).rejects.toThrow("8 MiB");
  for (const [call, args] of [
    ["export_vault_backup()", []],
    ["preview_vault_restore($1)", [JSON.stringify(backup)]],
    ["apply_vault_restore($1,$2)", [JSON.stringify(backup), "fake"]],
  ] as const) {
    await expect(rpc(call, [...args], "anon", "")).rejects.toThrow(
      "permission denied",
    );
    await expect(
      rpc(call, [...args], "authenticated", outsider),
    ).rejects.toThrow("Owner access required");
  }
});

test("exports beyond default API row limits and reports alias collisions", async () => {
  await db.exec(`with entries as (
    insert into public.collection_entries(kind,title,status,primary_provider,primary_external_id)
      select 'movie','Fixture ' || n,'Watched','tmdb',n::text from generate_series(2000,3100) n
      returning id,kind,primary_external_id
    ) insert into public.external_identifiers(entry_id,kind,provider,external_id)
      select id,kind,'tmdb',primary_external_id from entries;`);
  const wide = await rpc<BackupDocument>("export_vault_backup()");
  expect(wide.entries).toHaveLength(1101);
  expect(wide.identifiers).toHaveLength(1101);
  await steamPrerequisite();
  await db.exec(`insert into public.external_identifiers(entry_id,kind,provider,external_id)
    select id,kind,'imdb','tt123' from public.collection_entries where primary_external_id='2000';`);
  const conflict = await preview();
  expect(conflict.blocked).toBe(1);
  await expect(apply(conflict.revision)).rejects.toThrow("blockers");
});
