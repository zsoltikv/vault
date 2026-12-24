import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  executeRelease,
  verifyReleaseCommit,
} from "../../supabase/functions/_shared/release-execution";
import {
  readObservation,
  syntheticProvider,
  type ReleaseRequest,
} from "../../supabase/functions/_shared/release-provider";
import type { Database } from "../../supabase/functions/_shared/release-store";

const db = new PGlite();
const writerRole = "vault_oracle_writer";
function asRole(role: string): Database {
  return {
    transaction: (work) =>
      db.transaction(async (tx) => {
        await tx.exec("set local role " + role);
        return work(tx);
      }),
  };
}
const writer = asRole(writerRole);
const migration = await readFile(
  "supabase/migrations/202612230020_oracle_writer.sql",
  "utf8",
);
beforeAll(async () => {
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls; create role unrelated;",
  );
  await db.exec(
    await readFile(
      "supabase/migrations/202612230019_oracle_monitoring.sql",
      "utf8",
    ),
  );
  await db.exec(migration);
  await db.exec(
    await readFile(
      "supabase/migrations/202612230021_oracle_receipts.sql",
      "utf8",
    ),
  );
});
beforeEach(async () => {
  await db.exec(
    "truncate vault_oracle.receipts,vault_oracle.events,vault_oracle.baselines",
  );
});
afterAll(async () => db.close());

const request = (t: number, gameId = 7): ReleaseRequest => ({
  source: "igdb",
  gameId,
  observedAt: 1700000000000 + t,
});
function release(format: string, fields: Record<string, unknown> = {}) {
  return {
    game: 7,
    id: 10,
    platform: 6,
    release_region: 8,
    date_format: { format },
    ...fields,
  };
}
const year = release("YYYY", { y: 2027 });
const march = release("YYYY MM", { y: 2027, m: 3 });
const a = release("YYYY MM DD", { y: 2027, m: 3, d: 18 });
const b = release("YYYY MM DD", { y: 2027, m: 6, d: 10 });
const tbd = release("TBD");
function packet(
  ...rows: (ReturnType<typeof release> & Record<string, unknown>)[]
) {
  return {
    source: "igdb",
    gameId: 7,
    status: "complete",
    references: [10],
    rows,
  };
}
function run(t: number, payload: unknown, database = writer) {
  return executeRelease(database, syntheticProvider(payload), request(t));
}
async function stored() {
  return {
    heads: (
      await db.query("select * from vault_oracle.baselines order by game_id")
    ).rows,
    events: (
      await db.query<{ kind: string; event_id: string }>(
        "select * from vault_oracle.events order by game_id,revision,event_position",
      )
    ).rows,
  };
}

it.each([
  null,
  {},
  { gameId: 7, source: "igdb", observedAt: NaN },
  request(1, 0),
  { ...request(1), source: "steam" },
])(
  "rejects malformed or unsupported request %j before reading",
  async (bad) => {
    const provider = { read: vi.fn() };
    expect(
      await executeRelease(writer, provider, bad as ReleaseRequest),
    ).toMatchObject({ reason: "invalid-request" });
    expect(provider.read).not.toHaveBeenCalled();
  },
);
it("aborts a stalled provider even if the transport never settles", async () => {
  vi.useFakeTimers();
  try {
    let signal: AbortSignal | undefined;
    const pending = readObservation(
      {
        read: async (_, s) => {
          signal = s;
          return new Promise(() => {});
        },
      },
      request(1),
    );
    await vi.advanceTimersByTimeAsync(2000);
    expect(await pending).toEqual({ error: "provider-timeout" });
    expect(signal?.aborted).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
it("copies the synthetic source and ignores a provider-supplied clock", async () => {
  const payload = { ...packet(year), observedAt: 0 };
  const provider = syntheticProvider(payload);
  payload.rows.length = 0;
  expect(await readObservation(provider, request(1))).toEqual({
    observation: { ...packet(year), ...request(1) },
  });
});

it("persists the full synthetic lifecycle with no extra events on replay", async () => {
  const sequence = [
    packet(tbd),
    packet(year),
    packet(march),
    packet(a),
    packet(b),
    packet(a),
    packet(b),
    packet(b, b),
    packet(tbd),
    { ...packet(), references: [] },
  ];
  const provider = syntheticProvider(...sequence);
  for (const [index, payload] of sequence.entries()) {
    const result = await executeRelease(writer, provider, request(index));
    expect(result).toEqual({
      status: "committed",
      revision: String(index + 1),
      reconciled: false,
    });
    expect(await run(index, payload)).toEqual(result);
  }
  const { heads, events } = await stored();
  expect(heads).toMatchObject([{ records: [] }]);
  expect(events.map((e) => e.kind)).toEqual([
    "announced",
    "refined",
    "refined",
    "delayed",
    "advanced",
    "delayed",
    "withdrawn",
    "removed",
  ]);
  expect(new Set(events.map((e) => e.event_id)).size).toBe(8);
  expect(events[3]).toMatchObject({
    prior: { precision: "day", value: "2027-03-18" },
    current_record: { value: "2027-06-10" },
  });
});

it("isolates games, platforms and regions; only the changed market emits", async () => {
  const multi = (row: typeof a) => ({
    ...packet({ ...a, id: 12, platform: 14 }, a, {
      ...row,
      id: 11,
      release_region: 1,
    }),
    references: [10, 11, 12],
  });
  await run(1, multi(a));
  await executeRelease(
    writer,
    syntheticProvider({ ...packet({ ...a, game: 8 }), gameId: 8 }),
    request(1, 8),
  );
  await run(2, multi(b));
  expect(await stored()).toMatchObject({
    heads: [
      { records: [{ sourceId: 10 }, { regionId: 1 }, { platformId: 14 }] },
      { records: [{ sourceId: 10 }] },
    ],
    events: [
      { kind: "delayed", current_record: { sourceId: 11, regionId: 1 } },
    ],
  });
});

it.each([
  [null, "invalid-response"],
  [{ ...packet(a), source: "steam" }, "invalid-response"],
  [{ ...packet(a), gameId: 8 }, "invalid-response"],
  [{ ...packet(a), references: undefined }, "invalid-response"],
  [{ ...packet(a), status: "incomplete" }, "incomplete"],
  [{ ...packet(a), references: [10, 12] }, "incomplete"],
  [packet({ ...a, game: 8 }), "invalid-record"],
  [packet({ ...a, m: 2, d: 30 }), "invalid-record"],
  [packet(a, b), "conflict"],
  [{ ...packet(a), status: "failed" }, "provider-failed"],
  [{ ...packet(a), rows: Array(1501).fill(a) }, "invalid-response"],
] as const)(
  "rejects bad evidence %# without damaging history, then recovers",
  async (payload, reason) => {
    await run(1, packet(a));
    const before = await stored();
    expect(await run(2, payload)).toMatchObject({
      status: "not-applied",
      reason,
    });
    expect(await stored()).toEqual(before);
    expect(await run(3, packet(b))).toMatchObject({
      status: "committed",
      revision: "2",
    });
    expect((await stored()).events).toMatchObject([{ kind: "delayed" }]);
  },
);

it("denies unexpected server identities, including the owner, instead of elevating them", async () => {
  for (const database of [
    db,
    asRole("unrelated"),
    asRole("anon"),
    asRole("authenticated"),
    asRole("service_role"),
  ]) {
    expect(await run(1, packet(a), database)).toEqual({
      status: "not-applied",
      reason: "forbidden",
      retryable: false,
    });
  }
  expect(await stored()).toEqual({ heads: [], events: [] });
});

it.each(["anon", "authenticated", "service_role", "unrelated"])(
  "rejects direct SQL and SET ROLE as %s",
  async (role) => {
    expect(
      (
        await db.query(
          "select pg_has_role($1,'vault_oracle_writer','SET') as allowed",
          [role],
        )
      ).rows,
    ).toEqual([{ allowed: false }]);
    for (const command of [
      "insert into vault_oracle.baselines values ('igdb',7,1,1,'[]')",
      "delete from vault_oracle.events",
    ]) {
      await expect(
        db.transaction(async (tx) => {
          await tx.exec("set local role " + role);
          await tx.exec(command);
        }),
      ).rejects.toMatchObject({ code: "42501" });
    }
  },
);

it("restricts the writer to scoped heads and append-only events", async () => {
  await run(1, packet(a));
  await run(2, packet(b));
  const before = await stored();
  const attrs = await db.query(
    "select rolcanlogin,rolsuper,rolinherit,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication from pg_roles where rolname='vault_oracle_writer'",
  );
  expect(Object.values(attrs.rows[0] as object)).toEqual(Array(7).fill(false));
  expect(
    (
      await db.query(
        "select 1 from pg_auth_members where roleid='vault_oracle_writer'::regrole or member='vault_oracle_writer'::regrole",
      )
    ).rows,
  ).toEqual([]);
  await writer.transaction(async (tx) => {
    expect(
      (await tx.query("select * from vault_oracle.baselines", [])).rows,
    ).toEqual([]);
    await tx.query("set local vault_oracle.game_id='8'", []);
    expect(
      (await tx.query("select * from vault_oracle.baselines", [])).rows,
    ).toEqual([]);
  });
  for (const command of [
    "select * from vault_oracle.events",
    "delete from vault_oracle.events",
    "update vault_oracle.events set kind='added'",
    "delete from vault_oracle.baselines",
    "update vault_oracle.baselines set game_id=8",
    "insert into vault_oracle.baselines values('igdb',8,1,1,'[]')",
    "create table vault_oracle.unexpected(x int)",
  ]) {
    await expect(
      writer.transaction(async (tx) => {
        await tx.query("set local vault_oracle.game_id='7'", []);
        await tx.query(command, []);
      }),
    ).rejects.toMatchObject({ code: "42501" });
  }
  expect(await stored()).toEqual(before);
});

it("refuses a pre-existing writer identity without overwriting grants", async () => {
  await expect(db.exec(migration)).rejects.toMatchObject({ code: "42710" });
  await db.exec("rollback");
  expect(await run(1, packet(a))).toMatchObject({ status: "committed" });
});

it("returns only safe categories, never driver or provider diagnostics", async () => {
  const detail = "internal-only fixture detail";
  const provider = {
    read: async () => {
      throw new Error(detail);
    },
  };
  expect(await executeRelease(writer, provider, request(1))).toEqual({
    status: "not-applied",
    reason: "provider-failed",
    retryable: true,
  });
  expect(
    await run(1, packet(a), {
      transaction: async () => {
        throw new Error(detail);
      },
    }),
  ).toEqual({
    status: "not-applied",
    reason: "database-error",
    retryable: false,
  });
});

it.each(["40001", "40P01", "55P03", "57014", "25P04", "08006", "ECONNRESET"])(
  "retries %s once with the captured input and no provider reread",
  async (code) => {
    let attempts = 0;
    const provider = { read: vi.fn(async () => packet(a)) };
    const flaky: Database = {
      transaction: (work) =>
        writer.transaction(async (tx) => {
          if (++attempts === 1)
            throw Object.assign(new Error("transient"), { code });
          return work(tx);
        }),
    };
    expect(await executeRelease(flaky, provider, request(1))).toMatchObject({
      status: "committed",
      revision: "1",
    });
    expect(attempts).toBe(2);
    expect(provider.read).toHaveBeenCalledTimes(1);
  },
);

it("bounds persistent transaction timeouts at two attempts", async () => {
  const transaction = vi.fn(async () => {
    throw Object.assign(new Error("timeout"), { code: "57014" });
  });
  expect(await run(1, packet(a), { transaction })).toEqual({
    status: "not-applied",
    reason: "database-timeout",
    retryable: true,
  });
  expect(transaction).toHaveBeenCalledTimes(2);
});

it.each([
  "committed",
  "rolled-back",
  "later",
  "unavailable",
  "conflict",
] as const)(
  "reconciles an ambiguous %s result without resubmitting writes",
  async (mode) => {
    await run(1, packet(a));
    let attempts = 0;
    const uncertain: Database = {
      async transaction(work) {
        attempts++;
        if (attempts > 1) {
          if (mode === "unavailable") throw new Error("unavailable");
          return writer.transaction(work);
        }
        if (mode === "rolled-back" || mode === "conflict") {
          try {
            await writer.transaction(async (tx) => {
              await work(tx);
              throw new Error("rollback");
            });
          } finally {
            if (mode === "conflict") await run(2, packet(year));
          }
        } else {
          await writer.transaction(work);
          if (mode === "later") await run(3, packet(a));
        }
        throw new Error("acknowledgement lost");
      },
    };
    const result = await run(2, packet(b), uncertain);
    expect(attempts).toBe(2);
    if (mode === "committed" || mode === "later")
      expect(result).toEqual({
        status: "committed",
        reconciled: true,
        revision: "2",
      });
    else if (mode === "rolled-back") {
      expect(result).toEqual({
        status: "not-applied",
        reason: "commit-absent",
        retryable: true,
      });
      expect((await stored()).events).toHaveLength(0);
      await run(2, packet(b));
    } else if (mode === "conflict")
      expect(result).toMatchObject({
        status: "not-applied",
        reason: "time-conflict",
        retryable: false,
      });
    else expect(result).toEqual({ status: "review", reason: "commit-unknown" });
    expect((await stored()).events).toHaveLength(mode === "later" ? 2 : 1);
  },
);

it("never accepts a transport that supplies data only on cancellation", async () => {
  vi.useFakeTimers();
  try {
    const pending = readObservation(
      {
        read: (_, signal) =>
          new Promise((resolve) =>
            signal.addEventListener("abort", () => resolve(packet(a))),
          ),
      },
      request(1),
    );
    await vi.advanceTimersByTimeAsync(2000);
    expect(await pending).toEqual({ error: "provider-timeout" });
  } finally {
    vi.useRealTimers();
  }
});

it("does not mistake a definite deferred constraint rejection for a lost COMMIT response", async () => {
  await run(1, packet(a));
  const before = await stored();
  await db.exec(`create function reject_commit() returns trigger language plpgsql as $$
    begin raise exception 'internal diagnostic' using errcode='23514'; end $$;
    create constraint trigger refuse after insert on vault_oracle.events
    deferrable initially deferred for each row execute function reject_commit();`);
  try {
    expect(await run(2, packet(b))).toEqual({
      status: "not-applied",
      reason: "database-error",
      retryable: false,
    });
    expect(await stored()).toEqual(before);
  } finally {
    await db.exec("drop function reject_commit() cascade");
  }
});

it("proves silent intermediate commits only with matching scoped evidence", async () => {
  await run(1, packet(a));
  await run(2, packet(a));
  await run(4, packet(b));
  const check = (t: number, row = a) =>
    verifyReleaseCommit(writer, {
      ...request(t),
      status: "complete",
      references: [10],
      rows: [row],
    });
  expect(await check(2)).toEqual({
    status: "committed",
    revision: "2",
    reconciled: true,
  });
  for (const outcome of [await check(2, b), await check(3), await check(5)])
    expect(outcome).toEqual({ status: "review", reason: "commit-unknown" });
  expect(await run(2, packet(a))).toMatchObject({ reason: "stale" });
  expect((await stored()).events).toHaveLength(1);
  await writer.transaction(async (tx) => {
    expect(
      (await tx.query("select revision from vault_oracle.receipts", [])).rows,
    ).toHaveLength(0);
    await tx.query("set local vault_oracle.game_id='7'", []);
    expect(
      (await tx.query("select revision from vault_oracle.receipts", [])).rows,
    ).toHaveLength(3);
  });
  for (const sql of [
    "delete from vault_oracle.receipts",
    "update vault_oracle.receipts set revision=9",
    "insert into vault_oracle.receipts values ('igdb',7,42,3,sha256('wrong'::bytea))",
  ])
    await expect(
      writer.transaction(async (tx) => {
        await tx.query("set local vault_oracle.game_id='7'", []);
        await tx.query(sql, []);
      }),
    ).rejects.toMatchObject({ code: "42501" });
});
