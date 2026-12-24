import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import schema from "../../src/services/backupSchema.json";
import { createHandler } from "../../supabase/functions/igdb/handler";
import { formatGameRelease } from "../../src/features/archive/gameRelease";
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
const precisionMigration = "202612230018_igdb_release_backup_v3.sql";
let backup: BackupDocument;

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create table auth.identities(user_id uuid references auth.users, provider text, provider_id text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    insert into auth.users values ('${outsider}');`);
  const migrations = (await readdir(migrationDir))
    .filter((file) => file.endsWith(".sql"))
    .sort();
  for (const migration of migrations.filter(
    (file) => file < consoleMigration,
  )) {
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
  // Rehearse the deployed ordering, including the two existing push migrations.
  for (const migration of migrations.filter(
    (file) => file > ignoredMigration,
  )) {
    await db.exec(await readFile(`${migrationDir}/${migration}`, "utf8"));
  }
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

test.each([1, 2, 3])(
  "round trips Ignored in backup v%i without overwriting conflicting statuses",
  async (version) => {
    await seed();
    if (version === 2)
      await db.exec(`update public.collection_entries set xbox_status='Playing',
      playstation_status='Completed' where id='${game}'`);
    if (version === 3)
      await db.exec(
        `update public.igdb_metadata set metadata=metadata || '{"release":null}'::jsonb`,
      );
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

test.each([
  { precision: "tbd", value: null, releasedAt: null },
  { precision: "year", value: "2027", releasedAt: null },
  { precision: "month", value: "2027-05", releasedAt: null },
  { precision: "quarter", value: "2027-Q2", releasedAt: null },
  { precision: "day", value: "2027-05-15", releasedAt: "2027-05-15" },
])(
  "round-trips v3 $precision with console data and preserves existing metadata",
  async ({ precision, value, releasedAt }) => {
    await seed();
    await db.query(
      "update public.collection_entries set xbox_status = 'Wishlist' where id = $1",
      [game],
    );
    const legacyV2 = validateBackup(await rpc("export_vault_backup()"));
    expect(legacyV2.version).toBe(2);
    expect(backup.version).toBe(1);
    const release = {
      precision,
      value,
      sourceId: 123,
      platformId: 6,
      regionId: 8,
    };
    await db.query(
      "update public.igdb_metadata set metadata = metadata || jsonb_build_object('release', $1::jsonb, 'releasedAt', $2::text)",
      [JSON.stringify(release), releasedAt],
    );
    const exported = validateBackup(await rpc("export_vault_backup()"));
    expect(exported).toMatchObject({
      version: 3,
      console_platforms: [
        { entry_id: game, platform: "xbox", status: "Wishlist" },
      ],
      igdb: [{ metadata: { releasedAt, release } }],
    });

    for (const invalidRelease of [
      { ...release, value: "2027-12-31" },
      { ...release, regionId: 0 },
      { ...release, unexpected: true },
      undefined,
    ]) {
      const invalid = structuredClone(exported) as {
        igdb: { metadata: { release: unknown } }[];
      };
      invalid.igdb[0]!.metadata.release = invalidRelease;
      expect(() =>
        validateBackup(JSON.parse(JSON.stringify(invalid))),
      ).toThrow();
      await expect(preview(invalid)).rejects.toThrow();
    }

    await db.exec(
      "delete from public.collection_entries; delete from public.steam_library; delete from public.steam_profile; delete from public.igdb_metadata;",
    );
    await steamPrerequisite();
    const imported = await readBackup(
      new File([JSON.stringify(exported)], "archive.json"),
    );
    expect(imported).toEqual(exported);
    const plan = await preview(imported);
    expect(plan.counts.igdb.add).toBe(1);
    expect(plan.counts.console_platforms?.add).toBe(1);
    await apply(plan.revision, imported);
    expect(
      (
        await db.query(
          "select app_id::text, status, total_minutes from public.steam_library",
        )
      ).rows,
    ).toEqual([{ app_id: "42", status: "Completed", total_minutes: 999 }]);
    expect(validateBackup(await rpc("export_vault_backup()"))).toEqual({
      ...exported,
      exported_at: expect.any(String),
    });
    const repeat = await preview(exported);
    expect(repeat.counts.igdb.match).toBe(1);
    const mixedVersion = structuredClone(exported) as {
      igdb: { metadata: { release: unknown; releasedAt: string | null } }[];
    };
    mixedVersion.igdb[0]!.metadata.release = null;
    mixedVersion.igdb[0]!.metadata.releasedAt = "2027-12-31";
    expect(validateBackup(mixedVersion)).toEqual(mixedVersion);
    const mixedPlan = await preview(mixedVersion);
    expect(mixedPlan.counts.igdb.keep).toBe(1);
    await apply(mixedPlan.revision, mixedVersion);
    for (const legacy of [backup, legacyV2]) {
      const plan = await preview(legacy);
      expect(plan.blocked).toBe(0);
      await apply(plan.revision, legacy);
    }
    expect((await preview(exported)).counts.igdb.match).toBe(1);
  },
);

test("reconciles an existing v3 schema without altering Steam, push or backup data", async () => {
  await seed();
  await db.exec(`update public.igdb_metadata set metadata=metadata || '{
    "release":{"sourceId":21,"platformId":null,"regionId":null,"precision":"year","value":"2029"}
  }'::jsonb`);
  const snapshot = async () => ({
    archive: validateBackup(await rpc("export_vault_backup()")),
    library: (await db.query("select * from public.steam_library")).rows,
    push: (await db.query("select * from vault_private.push_control")).rows,
    schedule: (await db.query("select * from vault_private.steam_schedule"))
      .rows,
  });
  const before = await snapshot();
  expect(before.archive).toMatchObject({ version: 3, console_platforms: [] });
  await db.exec(
    await readFile(`${migrationDir}/${precisionMigration}`, "utf8"),
  );
  expect(await snapshot()).toEqual({
    ...before,
    archive: { ...before.archive, exported_at: expect.any(String) },
  });
  const grants = await db.query(`select proname from pg_proc
    where pronamespace='vault_private'::regnamespace
      and proname in ('backup_plan','backup_validate','backup_snapshot_v3')
      and (prosecdef or has_function_privilege('anon', oid, 'execute')
      or has_function_privilege('authenticated', oid, 'execute')
      or has_function_privilege('service_role', oid, 'execute'))`);
  expect(grants.rows).toEqual([]);
});

test("rejects malformed v3 releases in the reader, preview and restore before writes", async () => {
  await seed();
  const prior = (await db.query("select * from public.steam_library")).rows;
  const item = (backup.igdb as { metadata: object }[])[0]!;
  const source = { sourceId: 7, platformId: null, regionId: null };
  for (const [precision, value, releasedAt, override] of [
    ["year", "0000", null, {}],
    ["year", "2027", "2027-01-01", {}],
    ["quarter", "2027-Q5", null, {}],
    ["month", "2027-13", null, {}],
    ["day", "2027-02-29", "2027-02-29", {}],
    ["day", "2027-03-01", null, {}],
    ["tbd", null, "2027-03-01", {}],
    ["other", null, null, {}],
    ["year", "2027", null, { sourceId: 1.5 }],
    ["year", "2027", null, { platformId: 0 }],
    ["year", "2027", null, { regionId: Number.MAX_SAFE_INTEGER + 1 }],
  ] as const) {
    const invalid = {
      ...backup,
      version: 3,
      console_platforms: [],
      igdb: [
        {
          ...item,
          metadata: {
            ...item.metadata,
            releasedAt,
            release: { ...source, precision, value, ...override },
          },
        },
      ],
    };
    expect(() => validateBackup(invalid)).toThrow();
    await expect(preview(invalid)).rejects.toMatchObject({ code: "22023" });
    await expect(apply("invalid", invalid)).rejects.toMatchObject({
      code: "22023",
    });
  }
  expect((await db.query("select * from public.steam_library")).rows).toEqual(
    prior,
  );
});

test("invalidates a v3 preview when only the catalog release changes", async () => {
  await seed();
  await db.exec(`update public.igdb_metadata set metadata=metadata || '{
    "release":{"sourceId":21,"platformId":6,"regionId":null,"precision":"quarter","value":"2027-Q2"}
  }'::jsonb`);
  const exported = validateBackup(await rpc("export_vault_backup()"));
  const plan = await preview(exported);
  await db.exec(
    `update public.igdb_metadata set metadata=jsonb_set(metadata,'{release,value}','"2027-Q3"')`,
  );
  await expect(apply(plan.revision, exported)).rejects.toMatchObject({
    code: "40001",
  });
  const revised = await preview(exported);
  expect(revised.counts.igdb.keep).toBe(1);
  await apply(revised.revision, exported);
  expect(await rpc("export_vault_backup()")).toMatchObject({
    igdb: [{ metadata: { release: { value: "2027-Q3" } } }],
  });
});

test("exports an actual IGDB refresh, retaining its verified release on incomplete refresh", async () => {
  await seed();
  const original = (await db.query("select * from public.steam_library")).rows;
  const releases = [
    {
      id: 21,
      game: 15,
      date_format: { format: "YYYY Q3" },
      y: 2029,
      platform: 6,
      release_region: 8,
    },
  ];
  const handler = createHandler({
    authorize: async () => 200,
    credentials: () => ({ clientId: "fixture", secret: "fixture" }),
    fetch: async (url) => {
      switch (String(url)) {
        case "https://id.twitch.tv/oauth2/token":
          return Response.json({
            access_token: "fixture",
            expires_in: 3600,
            token_type: "bearer",
          });
        case "https://api.igdb.com/v4/games":
          return Response.json([
            {
              id: 15,
              name: "Fixture Game",
              first_release_date: 86400,
              release_dates: [21],
            },
          ]);
        case "https://api.igdb.com/v4/release_dates":
          return Response.json(releases);
        default:
          throw new Error("Unexpected request");
      }
    },
    persist: async (details, observedAt) => {
      await rpc(
        "save_igdb_metadata($1,$2,$3)",
        [details.id, JSON.stringify(details), observedAt],
        "service_role",
        "",
      );
    },
  });
  const refresh = () =>
    handler(
      new Request("https://edge.invalid/igdb?op=refresh&id=15", {
        method: "POST",
        headers: { Authorization: "Bearer fixture" },
      }),
    );
  const result = await refresh();
  expect(result.status).toBe(200);
  const details = await result.json();
  expect(details).toMatchObject({
    releasedAt: null,
    release: {
      precision: "quarter",
      value: "2029-Q3",
      sourceId: 21,
      platformId: 6,
      regionId: 8,
    },
  });
  expect(formatGameRelease(details)).toBe("Q3 2029");
  const saved = (await db.query("select * from public.igdb_metadata")).rows;
  releases.length = 0;
  expect((await refresh()).status).toBe(502);
  expect((await db.query("select * from public.igdb_metadata")).rows).toEqual(
    saved,
  );
  expect((await db.query("select * from public.steam_library")).rows).toEqual(
    original,
  );
  const exported = validateBackup(await rpc("export_vault_backup()"));
  expect(exported).toMatchObject({ version: 3, igdb: [{ metadata: details }] });
  expect((await preview(exported)).counts.igdb.match).toBe(1);
});

test("local release history leaves Steam, the archive and manual push queue unchanged", async () => {
  const { observeReleases } =
    await import("../../supabase/functions/_shared/release-monitor");
  await seed();
  async function snapshot() {
    const document = validateBackup(await rpc("export_vault_backup()"));
    return {
      archive: { ...document, exported_at: null },
      steam: (
        await db.query("select * from public.steam_library order by app_id")
      ).rows,
      push: (await db.query("select * from vault_private.push_test_deliveries"))
        .rows,
    };
  }
  const before = await snapshot();
  const observation = (y: number) => ({
    source: "igdb" as const,
    gameId: 15,
    status: "complete" as const,
    observedAt: Date.UTC(y - 1, 0),
    references: [21],
    rows: [{ id: 21, game: 15, y, date_format: { format: "YYYY" } }],
  });
  const first = observeReleases(null, observation(2027));
  const second = observeReleases(first.state, observation(2028));
  expect(second.state?.events).toMatchObject([{ kind: "delayed" }]);
  expect(await snapshot()).toEqual(before);
});

test("archive export and restore neither expose nor rewind durable ORACLE history", async () => {
  const { persistObservation } =
    await import("../../supabase/functions/_shared/release-store");
  await seed();
  const archive = validateBackup(await rpc("export_vault_backup()"));
  const steam = (
    await db.query("select * from public.steam_library order by app_id")
  ).rows;
  const push = (
    await db.query("select * from vault_private.push_test_deliveries")
  ).rows;
  const plan = await preview(archive);
  for (const y of [2027, 2028]) {
    await persistObservation(db, {
      source: "igdb",
      gameId: 15,
      status: "complete",
      observedAt: Date.UTC(y - 1, 0),
      references: [21],
      rows: [{ game: 15, id: 21, y, date_format: { format: "YYYY" } }],
    });
  }
  const monitor = async () =>
    (
      await db.query(
        "select b.*,e.event_id from vault_oracle.baselines b join vault_oracle.events e using(source,game_id)",
      )
    ).rows;
  const receipts = async () =>
    (
      await db.query(
        "select * from vault_oracle.receipts where game_id=15 order by revision",
      )
    ).rows;
  const batches = async () =>
    (await db.query("select * from vault_oracle.batches order by id")).rows;
  await db.exec(`insert into vault_oracle.batches(id,items) values
    ('00000000-0000-4000-8000-000000000099','[{"source":"igdb","gameId":15,"observedAt":1,"status":"complete","references":[],"rows":[]}]')`);
  const { registerRun, inspectRun, runSeries } =
    await import("../../server/oracle/run");
  const runId = "00000000-0000-4000-8000-000000000098";
  const writer: import("../../supabase/functions/_shared/release-store").Database =
    {
      transaction: (work) =>
        db.transaction(async (tx) => {
          await tx.exec("set local role vault_oracle_writer");
          return work(tx);
        }),
    };
  const catalog = await registerRun(writer, runId, [
    {
      source: "igdb",
      gameId: 16,
      observedAt: 2,
      status: "complete",
      references: [],
      rows: [],
    },
  ]);
  const sealed = "00000000-0000-4000-8000-000000000097";
  await registerRun(writer, sealed, [
    {
      source: "igdb",
      gameId: 17,
      observedAt: 3,
      status: "complete",
      references: [],
      rows: [],
    },
  ]);
  expect((await runSeries(writer, sealed)).state).toBe("completed");
  await db.exec(
    "create role local_backup_reviewer login; grant vault_oracle_operator to local_backup_reviewer",
  );
  const applied = await db.transaction(async (tx) => {
    await tx.exec("set local session authorization local_backup_reviewer");
    const response = await tx.query(
      `select vault_oracle.operate(gen_random_uuid(),'archive',$1,
      vault_oracle.retention_plan($1)->>'fingerprint','preserve-completed',gen_random_uuid()) as result`,
      [sealed],
    );
    // PGlite retains the simulated session identity across calls unless
    // the privileged test connection restores it before the transaction ends.
    await tx.exec("set local session authorization postgres");
    return response;
  });
  expect(applied.rows).toEqual([{ result: "applied" }]);
  const lifecycle = async () =>
    (
      await db.query(`select
    (select jsonb_agg(a order by kind,part) from vault_oracle.archive_parts a) parts,
    (select jsonb_agg(h) from vault_oracle.archive_catalog h) manifests,
    (select jsonb_agg(o order by seq) from vault_oracle.operator_log o) audit,
    (select to_jsonb(c) from vault_oracle.capacity c) limits`)
    ).rows;
  const preserved = await lifecycle();
  const pending = await batches();
  expect(pending).toHaveLength(3);
  const evidence = await receipts();
  expect(evidence).toHaveLength(2);
  const saved = await monitor();
  expect(saved).toHaveLength(1);
  expect(validateBackup(await rpc("export_vault_backup()"))).toEqual({
    ...archive,
    exported_at: expect.any(String),
  });
  await apply(plan.revision, archive);
  expect(await monitor()).toEqual(saved);
  expect(await receipts()).toEqual(evidence);
  expect(await batches()).toEqual(pending);
  expect(await inspectRun(writer, runId)).toEqual(catalog);
  expect(await lifecycle()).toEqual(preserved);
  expect(
    (await db.query("select * from public.steam_library order by app_id")).rows,
  ).toEqual(steam);
  expect(
    (await db.query("select * from vault_private.push_test_deliveries")).rows,
  ).toEqual(push);
});
