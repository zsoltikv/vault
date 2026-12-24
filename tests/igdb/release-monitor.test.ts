import { expect, it, vi } from "vitest";
import {
  observeReleases,
  type ReleaseHistory,
} from "../../supabase/functions/_shared/release-monitor";
import {
  fetchReleaseDates,
  selectReleaseDate,
} from "../../supabase/functions/igdb/release-dates";
import { formatGameRelease } from "../../src/features/archive/gameRelease";

const stream = { source: "igdb", gameId: 7 } as const;
const start = Date.UTC(2026, 11, 23);
const row = (format: string, fields: Record<string, unknown> = {}) => ({
  game: 7,
  id: 11,
  platform: 6,
  release_region: 8,
  date_format: { format },
  ...fields,
});
const year = row("YYYY", { y: 2027 });
const q1 = row("YYYY Q1", { y: 2027 });
const march = row("YYYY MM", { y: 2027, m: 3 });
const day = row("YYYY MM DD", { y: 2027, m: 3, d: 18 });
const june = row("YYYY MM DD", { y: 2027, m: 6, d: 10 });
const tbd = row("TBD");
const otherRegion = { ...day, id: 12, release_region: 1 };
const otherPlatform = { ...day, id: 13, platform: 14 };

type Fixture = typeof day & Record<string, unknown>;

function input(time: number, rows: Fixture[]) {
  return {
    ...stream,
    status: "complete" as const,
    observedAt: start + time,
    references: rows.map((r) => r.id),
    rows,
  };
}
function accept(
  state: ReleaseHistory | null,
  time: number,
  ...rows: Fixture[]
) {
  const result = observeReleases(state, input(time, rows));
  if (!result.ok) throw new Error(result.error);
  return result;
}

it("creates a silent, canonical baseline; reordering, duplication and placeholders are silent", () => {
  const first = accept(null, 0, otherPlatform, otherRegion, march, march);
  expect(first.state.records.map((r) => r.sourceId)).toEqual([11, 12, 13]);
  expect(first.state.events).toEqual([]);
  expect(first).toEqual(accept(null, 0, march, otherRegion, otherPlatform));
  const next = accept(
    first.state,
    1,
    { ...march, d: 31 },
    otherPlatform,
    otherRegion,
    otherRegion,
  );
  expect(next.changes).toEqual([]);
  expect(next.state.records).toEqual(first.state.records);
  expect(next.state.observedAt).toBe(start + 1);
});

it.each([
  [year, march, "refined"],
  [year, day, "refined"],
  [year, q1, "refined"],
  [q1, march, "refined"],
  [march, day, "refined"],
  [day, q1, "broadened"],
  [march, year, "broadened"],
  [q1, june, "delayed"],
  [june, q1, "advanced"],
  [day, june, "delayed"],
  [june, day, "advanced"],
  [tbd, march, "announced"],
  [day, tbd, "withdrawn"],
  [year, { ...march, y: 2026 }, "advanced"],
  [march, { ...year, y: 2028 }, "delayed"],
] as const)("classifies %j → %j as %s", (a, b, kind) => {
  const prior = accept(null, 0, a).state;
  const next = accept(prior, 1, b);
  expect(next.changes).toEqual([
    {
      ...stream,
      id: expect.any(String),
      observedAt: start + 1,
      kind,
      before: prior.records[0],
      after: next.state.records[0],
    },
  ]);
  expect(next.state.events).toEqual(next.changes);
  expect(prior.events).toEqual([]);
});

it("isolates platform and region additions, moves and removals, including explicit empty", () => {
  const base = accept(null, 0, day).state;
  const added = accept(base, 1, otherPlatform, day, otherRegion);
  expect(
    added.changes.map((e) => [e.kind, e.after?.platformId, e.after?.regionId]),
  ).toEqual([
    ["added", 6, 1],
    ["added", 14, 8],
  ]);
  const changed = accept(
    added.state,
    2,
    day,
    { ...otherRegion, m: 4 },
    otherPlatform,
  );
  expect(changed.changes).toMatchObject([
    { kind: "delayed", before: { sourceId: 12 }, after: { regionId: 1 } },
  ]);
  const removed = accept(changed.state, 3, day, otherPlatform);
  expect(removed.changes).toMatchObject([
    { kind: "removed", before: { regionId: 1 }, after: null },
  ]);
  expect(accept(removed.state, 4).changes.map((c) => c.kind)).toEqual([
    "removed",
    "removed",
  ]);
  expect(accept(accept(null, 0).state, 1, day).changes[0]?.kind).toBe("added");
});

it("does not compare different markets even when an ID is reused", () => {
  const base = accept(null, 0, day).state;
  expect(
    accept(base, 1, { ...june, platform: 14 }).changes.map((c) => c.kind),
  ).toEqual(["removed", "added"]);
});

it("keeps all IDs, ignores equivalent replacement and compares multiple dates in one market", () => {
  const second = { ...june, id: 22 };
  const base = accept(null, 0, day, second, { ...day, id: 23 }).state;
  expect(base.records).toHaveLength(3);
  const next = accept(base, 1, second, { ...day, id: 33 });
  expect(next.changes).toEqual([]);
  expect(
    accept(next.state, 2, { ...second, m: 7 }, { ...day, id: 33 }).changes,
  ).toMatchObject([{ kind: "delayed", before: { sourceId: 22 } }]);
});

it("preserves unknown context and rejects mixing games or sources", () => {
  const base = accept(
    null,
    0,
    row("YYYY", { y: 2027, platform: undefined, release_region: undefined }),
  ).state;
  expect(base.records[0]).toMatchObject({ platformId: null, regionId: null });
  const valid = input(1, [day]);
  expect(observeReleases(base, { ...valid, gameId: 8 })).toEqual({
    ok: false,
    error: "wrong-stream",
    state: base,
  });
  expect(
    observeReleases(base, { ...valid, source: "steam" as "igdb" }),
  ).toEqual({ ok: false, error: "invalid-observation", state: base });
});

it.each([
  [{ references: undefined }, "incomplete"],
  [{ rows: null }, "incomplete"],
  [{ references: [11, 12] }, "incomplete"],
  [{ references: [] }, "invalid-record"],
  [{ rows: [day, june] }, "conflict"],
  [{ rows: [day, { ...day, platform: 14 }] }, "conflict"],
  [{ rows: [{ ...day, d: 32 }] }, "invalid-record"],
  [{ rows: [null] }, "invalid-record"],
  [{ rows: [{ ...day, game: 9 }] }, "invalid-record"],
  [{ observedAt: NaN }, "invalid-observation"],
  [{ status: "incomplete" }, "incomplete"],
  [{ status: "failed" }, "failed"],
] as const)(
  "rejects %j atomically and resumes from last good data",
  (patch, error) => {
    const bad = { ...input(2, [day]), ...patch };
    expect(observeReleases(null, bad)).toEqual({
      ok: false,
      error,
      state: null,
    });
    const saved = accept(accept(null, 0, year).state, 1, day).state;
    const copy = structuredClone(saved);
    const result = observeReleases(saved, bad);
    expect(result).toEqual({ ok: false, error, state: copy });
    expect(result.state).toBe(saved);
    expect(
      accept(result.state, 3, june).state.events.map((e) => e.kind),
    ).toEqual(["refined", "delayed"]);
  },
);

it("replays deterministically without suppressing a real A→B→A→B recurrence", () => {
  const run = () => {
    const a = accept(null, 0, day).state;
    const b = accept(a, 1, june).state;
    expect(accept(b, 1, june, june).state).toBe(b);
    expect(accept(b, 2, june).changes).toEqual([]);
    return accept(accept(b, 3, day).state, 4, june).state;
  };
  const last = run();
  expect(last).toEqual(run());
  expect(last.events.map((e) => e.kind)).toEqual([
    "delayed",
    "advanced",
    "delayed",
  ]);
  expect(new Set(last.events.map((e) => e.id)).size).toBe(3);
  expect(observeReleases(last, input(1, [june]))).toEqual({
    ok: false,
    error: "stale",
    state: last,
  });
  expect(observeReleases(last, input(4, [day]))).toEqual({
    ok: false,
    error: "time-conflict",
    state: last,
  });
});

it("integrates complete M1 pages without depending on the selected catalog date or legacy field", async () => {
  const legacy = { releasedAt: "2026-03-01" };
  const refs = [11, 12];
  const snapshot = async (rows: Fixture[]) =>
    fetchReleaseDates(7, refs, async () => rows);
  const first = await snapshot([day, otherRegion]);
  const second = await snapshot([day, { ...otherRegion, m: 6 }]);
  expect(selectReleaseDate(first)).toEqual(selectReleaseDate(second));
  await expect(snapshot([day])).rejects.toThrow("Missing release records");
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("No network"));
  try {
    const observe = (
      state: ReleaseHistory | null,
      observedAt: number,
      rows: unknown,
    ) =>
      observeReleases(state, {
        ...stream,
        observedAt,
        status: "complete",
        references: refs,
        rows,
      });
    const result = observe(
      observe(null, start, first).state,
      start + 1,
      second,
    );
    expect(result.state?.events).toMatchObject([
      { kind: "delayed", after: { sourceId: 12 } },
    ]);
    expect(fetch).not.toHaveBeenCalled();
    expect(formatGameRelease(legacy)).toBe("2026");
    expect(
      observeReleases(null, {
        ...input(0, []),
        ...legacy,
        references: undefined,
      }),
    ).toMatchObject({ ok: false, error: "incomplete" });
  } finally {
    fetch.mockRestore();
  }
});

it("rejects loss of previously known context rather than inventing a removal", () => {
  const base = accept(null, 0, day).state;
  for (const field of ["platform", "release_region"]) {
    const partial = { ...june, [field]: undefined };
    expect(observeReleases(base, input(1, [partial]))).toEqual({
      ok: false,
      error: "incomplete",
      state: base,
    });
  }
});

it("uses membership rather than guessing a date move for an unrelated replacement", () => {
  const base = accept(null, 0, day).state;
  const result = accept(base, 1, { ...june, id: 33 });
  expect(result.changes.map((event) => event.kind)).toEqual([
    "removed",
    "added",
  ]);
});

it("does not arbitrarily pick a date move when duplicate facts split", () => {
  const base = accept(null, 0, day, { ...day, id: 22 }).state;
  const result = accept(base, 1, june, { ...june, id: 22, m: 7 });
  expect(result.changes.map((event) => event.kind)).toEqual([
    "removed",
    "added",
    "added",
  ]);
  expect(new Set(result.changes.map((event) => event.id)).size).toBe(3);
});
