import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { persistObservation } from "../../supabase/functions/_shared/release-store";
import { observeReleases } from "../../supabase/functions/_shared/release-monitor";

const db = new PGlite();
const migration = "202612230019_oracle_monitoring.sql";
const sql = await readFile("supabase/migrations/" + migration, "utf8");

beforeAll(async () => {
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;",
  );
  await db.exec(sql);
});
afterAll(async () => db.close());
beforeEach(async () => {
  await db.exec("truncate vault_oracle.events, vault_oracle.baselines");
});

function sample(time: number, y: number, gameId = 7) {
  return {
    source: "igdb" as const,
    gameId,
    observedAt: Date.UTC(2026, 11, 23) + time,
    status: "complete" as const,
    references: [11],
    rows: [
      {
        game: gameId,
        id: 11,
        date_format: { format: "YYYY" },
        platform: 6,
        release_region: 8,
        y,
      },
    ],
  };
}
async function snapshot(dbInstance = db) {
  return {
    heads: (
      await dbInstance.query(
        "select * from vault_oracle.baselines order by source,game_id",
      )
    ).rows,
    events: (
      await dbInstance.query<{ event_id: string; kind: string }>(
        "select * from vault_oracle.events order by source,game_id,revision,event_position",
      )
    ).rows,
  };
}

it("follows 0018, refuses an existing schema and rolls back without resetting state", async () => {
  const files = (await readdir("supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  expect(files.slice(-8)).toEqual([
    "202612230018_igdb_release_backup_v3.sql",
    migration,
    "202612230020_oracle_writer.sql",
    "202612230021_oracle_receipts.sql",
    "202612230022_oracle_batches.sql",
    "202612240023_oracle_runs.sql",
    "202612240024_oracle_lifecycle.sql",
    "202612240025_oracle_delivery.sql",
  ]);
  expect(new Set(files.map((f) => f.split("_")[0])).size).toBe(files.length);
  await persistObservation(db, sample(1, 2027));
  const before = await snapshot();
  await expect(db.exec(sql)).rejects.toMatchObject({ code: "42P06" });
  await db.exec("rollback");
  expect(await snapshot()).toEqual(before);
});

it("stores the first complete set silently; no-op retry does not increment the revision", async () => {
  const first = sample(1, 2027);
  expect(await persistObservation(db, first)).toEqual({
    revision: "1",
    changes: [],
  });
  expect(await persistObservation(db, first)).toEqual({
    revision: "1",
    changes: [],
  });
  expect(await persistObservation(db, sample(2, 2027))).toEqual({
    revision: "2",
    changes: [],
  });
  expect(await snapshot()).toMatchObject({
    heads: [{ records: [{ sourceId: 11, value: "2027" }] }],
    events: [],
  });
});

it("retains Phase 4 event identities and genuine A→B→A→B recurrence", async () => {
  let state: ReturnType<typeof observeReleases>["state"] = null;
  for (const [index, y] of [2027, 2028, 2027, 2028].entries()) {
    const input = sample(index, y);
    const expected = observeReleases(state, input);
    if (!expected.ok) throw new Error(expected.error);
    state = expected.state;
    expect((await persistObservation(db, input)).changes).toEqual(
      expected.changes,
    );
    expect((await persistObservation(db, input)).changes).toEqual([]);
  }
  const { events } = await snapshot();
  expect(events.map((e) => e.event_id)).toEqual(state?.events.map((e) => e.id));
  expect(events.map((e) => e.kind)).toEqual(["delayed", "advanced", "delayed"]);
  expect(new Set(events.map((e) => e.event_id)).size).toBe(3);
});

function markets(time: number, y: number) {
  const input = sample(time, y);
  const base = input.rows[0]!;
  return {
    ...input,
    references: [13, 11, 12],
    rows: [
      { ...base, id: 13, platform: 14 },
      base,
      { ...base, id: 12, release_region: 1, y: 2026 },
    ],
  };
}
it("persists simultaneous changes in comparator order; isolates markets, games and sources", async () => {
  await persistObservation(db, markets(1, 2027));
  await persistObservation(db, sample(1, 2027, 8));
  await persistObservation(db, markets(2, 2028));
  const saved = await snapshot();
  expect(saved.heads).toMatchObject([
    {
      records: [
        { value: "2028" },
        { value: "2026", regionId: 1 },
        { value: "2028", platformId: 14 },
      ],
    },
    { records: [{ value: "2027" }] },
  ]);
  expect(saved.events).toMatchObject([
    {
      event_position: 1,
      prior: { sourceId: 11 },
      current_record: { sourceId: 11 },
    },
    {
      event_position: 2,
      prior: { sourceId: 13 },
      current_record: { sourceId: 13 },
    },
  ]);
  await expect(
    persistObservation(db, { ...sample(3, 2029), source: "steam" as "igdb" }),
  ).rejects.toThrow("invalid-observation");
  expect(await snapshot()).toEqual(saved);
});

it("stores additions and removals, including an explicit complete empty set", async () => {
  const empty = { ...sample(1, 2027), references: [], rows: [] };
  await persistObservation(db, empty);
  await persistObservation(db, sample(2, 2027));
  await persistObservation(db, { ...empty, observedAt: empty.observedAt + 2 });
  expect(await snapshot()).toMatchObject({
    heads: [{ records: [] }],
    events: [
      { kind: "added", prior: null, current_record: { value: "2027" } },
      { kind: "removed", prior: { value: "2027" }, current_record: null },
    ],
  });
});

it("rejects failed, partial, contradictory, stale and colliding observations without writes", async () => {
  await persistObservation(db, sample(1, 2027));
  await persistObservation(db, sample(2, 2028));
  const saved = await snapshot();
  const next = sample(3, 2029);
  for (const [input, error] of [
    [{ ...next, status: "failed" }, "failed"],
    [{ ...next, references: [11, 12] }, "incomplete"],
    [{ ...next, rows: [...next.rows, ...sample(3, 2030).rows] }, "conflict"],
    [sample(1, 2027), "stale"],
    [sample(2, 2029), "time-conflict"],
  ] as const) {
    await expect(persistObservation(db, input)).rejects.toThrow(error);
    expect(await snapshot()).toEqual(saved);
  }
  expect((await persistObservation(db, next)).changes).toHaveLength(1);
});

it.each(["baselines", "events"])(
  "rolls back a database fault on %s and permits an exact retry",
  async (table) => {
    await persistObservation(db, markets(1, 2027));
    const before = await snapshot();
    const input = markets(2, 2028);
    await db.exec(`create function reject_write() returns trigger language plpgsql as $$
    begin raise exception 'synthetic write failure'; end $$;
    create trigger fault after ${table === "events" ? "insert" : "update"} on vault_oracle.${table}
    for each row ${table === "events" ? "when (new.event_position = 2)" : ""} execute function reject_write();`);
    try {
      await expect(persistObservation(db, input)).rejects.toThrow(
        "synthetic write failure",
      );
      expect(await snapshot()).toEqual(before);
    } finally {
      await db.exec("drop function reject_write() cascade");
    }
    expect((await persistObservation(db, input)).changes).toHaveLength(2);
    expect((await persistObservation(db, input)).changes).toEqual([]);
    expect((await snapshot()).events).toHaveLength(2);
  },
);

it("enforces event identity and position independently in SQL", async () => {
  await persistObservation(db, sample(1, 2027));
  await persistObservation(db, sample(2, 2028));
  const saved = await snapshot();
  await expect(
    db.exec(`insert into vault_oracle.events
    select source,game_id,revision+1,event_position,observed_ms,event_id,kind,prior,current_record from vault_oracle.events`),
  ).rejects.toMatchObject({ code: "23505", constraint: "events_event_id_key" });
  await expect(
    db.exec(`insert into vault_oracle.events
    select source,game_id,revision,event_position,observed_ms+1,replace(event_id,observed_ms::text,(observed_ms+1)::text),kind,prior,current_record from vault_oracle.events`),
  ).rejects.toMatchObject({ code: "23505", constraint: "events_pkey" });
  expect(await snapshot()).toEqual(saved);
});

it("refuses malformed restored records, noncanonical order and unsupported sources", async () => {
  const r = {
    sourceId: 11,
    platformId: null,
    regionId: null,
    precision: "day",
    value: "2027-02-28",
  };
  for (const records of [
    {},
    [null],
    [r, r],
    [r, { ...r, sourceId: 10 }],
    [{ ...r, value: "2027-02-29" }],
    [{ ...r, sourceId: 0 }],
    [{ ...r, extra: 1 }],
  ])
    await expect(
      db.query("insert into vault_oracle.baselines values('igdb',7,1,1,$1)", [
        JSON.stringify(records),
      ]),
    ).rejects.toMatchObject({ code: "23514" });
  await expect(
    db.exec("insert into vault_oracle.baselines values('steam',7,1,1,'[]')"),
  ).rejects.toMatchObject({ code: "23514" });
  expect((await snapshot()).heads).toEqual([]);
});

it.each(["anon", "authenticated", "service_role"])(
  "denies schema, table and helper access to %s",
  async (role) => {
    const acl = await db.query(
      `select has_schema_privilege($1,'vault_oracle','usage') as usage,
    has_function_privilege($1,'vault_oracle.valid_records(jsonb)','execute') as execute,
    has_table_privilege($1,c.oid,'select, insert, update, delete, truncate') as access, c.relrowsecurity as rls
    from pg_class c where c.relnamespace='vault_oracle'::regnamespace and c.relkind='r'`,
      [role],
    );
    expect(acl.rows).toEqual(
      Array(2).fill({ usage: false, execute: false, access: false, rls: true }),
    );
    for (const table of ["baselines", "events"]) {
      await expect(
        db.transaction(async (tx) => {
          await tx.exec("set local role " + role);
          await tx.exec("select * from vault_oracle." + table);
        }),
      ).rejects.toMatchObject({ code: "42501" });
    }
  },
);

it("restores both tables together and continues without replaying the last event", async () => {
  await persistObservation(db, sample(1, 2027));
  await persistObservation(db, sample(2, 2028));
  const saved = await snapshot();
  const restored = new PGlite({ loadDataDir: await db.dumpDataDir() });
  try {
    expect(await snapshot(restored)).toEqual(saved);
    expect(
      (await persistObservation(restored, sample(2, 2028))).changes,
    ).toEqual([]);
    await persistObservation(restored, sample(3, 2027));
    expect((await snapshot(restored)).events).toHaveLength(2);
  } finally {
    await restored.close();
  }
});

it("round-trips every precision, null context and safe bigint identifiers", async () => {
  const game = Number.MAX_SAFE_INTEGER;
  const id = game - 1;
  for (const [t, format, fields, kind] of [
    [0, "TBD", {}, null],
    [1, "YYYY", { y: 2028 }, "announced"],
    [2, "YYYY Q1", { y: 2028 }, "refined"],
    [3, "YYYY MM", { y: 2028, m: 2 }, "refined"],
    [4, "YYYY MM DD", { y: 2028, m: 2, d: 29 }, "refined"],
    [5, "TBD", {}, "withdrawn"],
  ] as const) {
    const input = {
      ...sample(t, 2028, game),
      references: [id],
      rows: [{ game, id, date_format: { format }, ...fields }],
    };
    const result = await persistObservation(db, input);
    expect(result.changes.map((event) => event.kind)).toEqual(
      kind ? [kind] : [],
    );
  }
  expect((await snapshot()).events).toMatchObject([
    { prior: { value: null }, current_record: { value: "2028" } },
    { current_record: { value: "2028-Q1" } },
    { current_record: { value: "2028-02" } },
    {
      current_record: {
        value: "2028-02-29",
        sourceId: id,
        platformId: null,
        regionId: null,
      },
    },
    { current_record: { value: null } },
  ]);
});

it("aborts if a trigger silently suppresses one row of a batch", async () => {
  await persistObservation(db, markets(1, 2027));
  const saved = await snapshot();
  await db.exec(`create function suppress_event() returns trigger language plpgsql as $$
    begin return null; end $$;
    create trigger suppress before insert on vault_oracle.events
    for each row when (new.event_position = 2) execute function suppress_event();`);
  try {
    await expect(persistObservation(db, markets(2, 2028))).rejects.toThrow(
      "incomplete-event-write",
    );
    expect(await snapshot()).toEqual(saved);
  } finally {
    await db.exec("drop function suppress_event() cascade");
  }
});

it("cannot prove an intermediate silent observation from the Phase 5 head and events", async () => {
  async function history(middle: number) {
    await persistObservation(db, sample(1, 2027));
    await persistObservation(db, sample(middle, 2027));
    await persistObservation(db, sample(4, 2028));
    return snapshot();
  }
  const applied = await history(2);
  await db.exec("truncate vault_oracle.events, vault_oracle.baselines");
  const absent = await history(3);
  expect(applied.events).toHaveLength(1);
  expect(absent).toEqual(applied);
});

it("upgrades a populated Phase 6 schema without inventing receipts or losing earlier history", async () => {
  const existing = new PGlite();
  try {
    await existing.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await existing.exec(sql);
    await existing.exec(
      await readFile(
        "supabase/migrations/202612230020_oracle_writer.sql",
        "utf8",
      ),
    );
    await persistObservation(existing, sample(1, 2027));
    await persistObservation(existing, sample(2, 2028));
    const prior = await snapshot(existing);
    const receipts = await readFile(
      "supabase/migrations/202612230021_oracle_receipts.sql",
      "utf8",
    );
    await existing.exec(receipts);
    expect(await snapshot(existing)).toEqual(prior);
    const revisions = async () =>
      (await existing.query("select revision::text from vault_oracle.receipts"))
        .rows;
    expect(await revisions()).toEqual([]);
    await existing.exec(
      "create function fail_event() returns trigger language plpgsql as $$ begin raise exception 'fault'; end $$; create trigger fault before insert on vault_oracle.events for each row execute function fail_event()",
    );
    await expect(persistObservation(existing, sample(3, 2029))).rejects.toThrow(
      "fault",
    );
    expect(await revisions()).toEqual([]);
    expect(await snapshot(existing)).toEqual(prior);
    await existing.exec("drop function fail_event() cascade");
    await persistObservation(existing, sample(3, 2029));
    await persistObservation(existing, sample(3, 2029));
    await expect(existing.exec(receipts)).rejects.toMatchObject({
      code: "42P07",
    });
    await existing.exec("rollback");
    expect(await revisions()).toEqual([{ revision: "3" }]);
  } finally {
    await existing.close();
  }
}, 30000);
