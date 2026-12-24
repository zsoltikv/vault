import type { GameRelease } from "../igdb/contracts.ts";
import { normalizeReleaseDate } from "../igdb/release-dates.ts";

type Release = Readonly<GameRelease>;
type Observation = {
  source: "igdb";
  gameId: number;
  observedAt: number; // UTC epoch milliseconds, fixed for retries
} & (
  | { status: "failed" | "incomplete" }
  | { status: "complete"; references: unknown; rows: unknown }
);

type Change =
  | "added"
  | "removed"
  | "announced"
  | "withdrawn"
  | "refined"
  | "broadened"
  | "advanced"
  | "delayed";

export interface ReleaseEvent {
  readonly id: string;
  readonly source: Observation["source"];
  readonly gameId: number;
  readonly observedAt: number;
  readonly kind: Change;
  readonly before: Release | null;
  readonly after: Release | null;
}

export interface ReleaseHistory {
  readonly source: Observation["source"];
  readonly gameId: number;
  readonly observedAt: number;
  readonly records: readonly Release[];
  readonly events: readonly ReleaseEvent[];
}

type Failure =
  | "invalid-observation"
  | "wrong-stream"
  | "failed"
  | "incomplete"
  | "invalid-record"
  | "conflict"
  | "stale"
  | "time-conflict";

type Result =
  | { ok: false; error: Failure; state: ReleaseHistory | null }
  | { ok: true; state: ReleaseHistory; changes: readonly ReleaseEvent[] };

function positiveId(id: unknown): id is number {
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0;
}

function meaning(row: Release) {
  return JSON.stringify([
    row.platformId,
    row.regionId,
    row.precision,
    row.value,
  ]);
}

function snapshot(
  input: Extract<Observation, { status: "complete" }>,
): Release[] | Failure {
  const { references, rows, gameId } = input;
  if (!Array.isArray(references) || !Array.isArray(rows)) return "incomplete";
  const expected = new Set<number>();
  for (const id of references) {
    if (!positiveId(id)) return "invalid-record";
    expected.add(id);
  }
  const records = new Map<number, Release>();
  for (const row of rows) {
    if (!row || row.game !== gameId || !expected.has(row.id))
      return "invalid-record";
    const release = normalizeReleaseDate(row);
    if (!release) return "invalid-record";
    const prior = records.get(release.sourceId);
    if (prior && meaning(prior) !== meaning(release)) return "conflict";
    records.set(release.sourceId, release);
  }
  if (records.size !== expected.size) return "incomplete";
  return [...records.values()].sort((a, b) => a.sourceId - b.sourceId);
}

// Gregorian calendar periods are nested or disjoint. A common prefix
// denotes containment, not a move to an invented boundary day.
function path(value: string) {
  const [year, part, day] = value.split("-");
  const result = [Number(year)];
  if (!part) return result;
  if (part.startsWith("Q")) return [...result, Number(part.slice(1))];
  result.push(Math.ceil(Number(part) / 3), Number(part));
  if (day) result.push(Number(day));
  return result;
}

function classify(before: Release, after: Release): Change {
  if (before.value === null) return "announced";
  if (after.value === null) return "withdrawn";
  const old = path(before.value);
  const next = path(after.value);
  for (const [index, component] of old.entries()) {
    const current = next[index];
    if (current === undefined) return "broadened";
    if (current !== component)
      return current > component ? "delayed" : "advanced";
  }
  return "refined";
}

// Keep every provider ID in the snapshot, but diff distinct facts. An ID
// replacement alone is silent. Never pair unrelated platform/region facts.
function facts(records: readonly Release[]) {
  const groups = new Map<string, Release[]>();
  for (const row of records) {
    const key = meaning(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

function compare(
  previous: ReleaseHistory,
  records: Release[],
  observedAt: number,
) {
  const { gameId, source } = previous;
  const old = facts(previous.records);
  const next = facts(records);
  const events: ReleaseEvent[] = [];
  function emit(kind: Change, before: Release | null, after: Release | null) {
    const id = [
      source,
      gameId,
      observedAt,
      kind,
      before?.sourceId,
      after?.sourceId,
    ].join(":");
    events.push({ id, source, gameId, observedAt, kind, before, after });
  }
  for (const key of old.keys()) {
    if (next.delete(key)) old.delete(key);
  }
  const byId = new Map(records.map((row) => [row.sourceId, row]));
  // When duplicates split or merge, only membership is unambiguous.
  const targets = new Map<string, Set<string>>();
  const origins = new Map<string, Set<string>>();
  for (const before of previous.records) {
    const after = byId.get(before.sourceId);
    if (
      !after ||
      before.platformId !== after.platformId ||
      before.regionId !== after.regionId
    )
      continue;
    const from = meaning(before),
      to = meaning(after);
    if (!old.has(from) || !next.has(to)) continue;
    if (!targets.has(from)) targets.set(from, new Set());
    if (!origins.has(to)) origins.set(to, new Set());
    targets.get(from)!.add(to);
    origins.get(to)!.add(from);
  }
  for (const group of old.values()) {
    let matched = false;
    for (const before of group) {
      const after = byId.get(before.sourceId);
      if (
        after &&
        before.platformId === after.platformId &&
        before.regionId === after.regionId &&
        targets.get(meaning(before))?.size === 1 &&
        origins.get(meaning(after))?.size === 1 &&
        next.delete(meaning(after))
      ) {
        emit(classify(before, after), before, after);
        matched = true;
        break;
      }
    }
    if (!matched) emit("removed", group[0]!, null);
  }
  for (const group of next.values()) emit("added", null, group[0]!);
  return events;
}

// Pure transition: no storage, provider client, clock, queue or transport.
export function observeReleases(
  state: ReleaseHistory | null,
  input: Observation,
): Result {
  const reject = (error: Failure): Result => ({ ok: false, error, state });
  const { source, gameId, observedAt } = input;
  if (
    source !== "igdb" ||
    !positiveId(gameId) ||
    !Number.isSafeInteger(observedAt) ||
    !Number.isFinite(new Date(observedAt).getTime())
  )
    return reject("invalid-observation");
  if (state && (state.source !== source || state.gameId !== gameId))
    return reject("wrong-stream");
  if (input.status !== "complete")
    return reject(input.status === "failed" ? "failed" : "incomplete");
  const records = snapshot(input);
  if (typeof records === "string") return reject(records);
  if (state && observedAt < state.observedAt) return reject("stale");
  if (state && observedAt === state.observedAt) {
    if (
      records.length !== state.records.length ||
      records.some((row, index) => {
        const prior = state.records[index];
        return (
          !prior ||
          prior.sourceId !== row.sourceId ||
          meaning(prior) !== meaning(row)
        );
      })
    )
      return reject("time-conflict");
    return { ok: true, state, changes: [] };
  }
  if (state) {
    const previous = new Map(state.records.map((row) => [row.sourceId, row]));
    for (const row of records) {
      const prior = previous.get(row.sourceId);
      if (
        prior &&
        ((prior.platformId !== null && row.platformId === null) ||
          (prior.regionId !== null && row.regionId === null))
      )
        return reject("incomplete");
    }
  }
  const changes = state ? compare(state, records, observedAt) : [];
  return {
    ok: true,
    changes,
    state: {
      source,
      gameId,
      observedAt,
      records,
      events: changes.length
        ? [...(state?.events ?? []), ...changes]
        : (state?.events ?? []),
    },
  };
}
