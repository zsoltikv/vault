import { test } from "node:test";
import assert from "node:assert/strict";
const { Response } = globalThis;
import { isolatedPilot, verifyGame } from "./igdb-pilot.mjs";
import { pilotIds, pilotReader } from "../../server/oracle/igdb-pilot.ts";

test("IGDB complete evidence -> isolated PostgreSQL baseline, replay, unchanged and changed observations", async () => {
  const id = pilotIds[0];
  let year = 2027;
  const calls = [];
  const read = pilotReader(
    "fixture",
    "fixture",
    async (url, options) => {
      calls.push(url);
      if (url === "https://id.twitch.tv/oauth2/token")
        return Response.json({
          access_token: "test",
          expires_in: 3600,
          token_type: "bearer",
        });
      if (url === "https://api.igdb.com/v4/games") {
        assert.match(
          options.body,
          new RegExp("where id = " + id + "; limit 1;"),
        );
        return Response.json([{ id, release_dates: [11, 12] }]);
      }
      assert.equal(url, "https://api.igdb.com/v4/release_dates");
      return Response.json(
        [11, 12].map((key) => ({
          id: key,
          game: id,
          platform: key,
          release_region: 8,
          y: key === 11 ? 2026 : year,
          date_format: { format: "YYYY" },
        })),
      );
    },
    () => {},
  );
  await assert.rejects(read(99999999), /outside-pilot/);
  assert.equal(calls.length, 0);
  await isolatedPilot(async (save) => {
    const item = await read(id);
    const first = await save(item);
    assert.equal(first.events, 0);
    assert.equal(first.receipts, 1);
    assert.deepEqual(
      first.heads[0][2].map((r) => r.value),
      ["2026", "2027"],
    );
    assert.deepEqual(await save(item), first);
    const same = await save(await read(id));
    assert.equal(same.events, 0);
    assert.equal(same.heads.length, 1);
    year++;
    const changed = await read(id);
    const last = await save(changed);
    assert.equal(last.events, 1);
    assert.equal(last.heads[0][2][1].value, "2028");
    assert.deepEqual(await save(changed), last);
  });
  assert.equal(calls.length, 7);
});
test("missing IGDB references fail closed before writes", async () => {
  const read = pilotReader(
    "fixture",
    "fixture",
    async (url) =>
      Response.json(
        url.endsWith("/token")
          ? { access_token: "test", expires_in: 3600, token_type: "bearer" }
          : [{ id: pilotIds[0] }],
      ),
    () => {},
  );
  await assert.rejects(read(pilotIds[0]), /incomplete/);
});

test("manual loop verifies all fixed games and distinguishes fresh reads from replays", async () => {
  let t = 1700000000000;
  const sample = async (gameId) => ({
    gameId,
    source: "igdb",
    observedAt: ++t,
    status: "complete",
    references: [11],
    rows: [
      {
        game: gameId,
        id: 11,
        y: gameId === pilotIds[0] && t % 2 === 0 ? 2028 : 2027,
        date_format: { format: "YYYY" },
      },
    ],
  });
  await isolatedPilot(async (save) => {
    let events = 0;
    for (const [index, id] of pilotIds.entries()) {
      events = await verifyGame(id, sample, save, index, events);
      assert.equal(events, 1);
    }
  });
});

test("one persisted day delay with exact prior/current survives batch and observation replay", async () => {
  const gameId = pilotIds[0];
  const sample = (observedAt, d) => ({
    source: "igdb",
    gameId,
    observedAt,
    status: "complete",
    references: [42],
    rows: [
      {
        id: 42,
        game: gameId,
        date_format: { format: "YYYYMMDD" },
        y: 2027,
        m: 3,
        d,
        platform: 6,
        release_region: 8,
      },
    ],
  });
  const fact = (value) => ({
    sourceId: 42,
    platformId: 6,
    regionId: 8,
    precision: "day",
    value,
  });
  await isolatedPilot(async (save) => {
    const start = 1800000000000;
    const baseline = await save(sample(start, 10));
    assert.equal(baseline.events, 0);
    const changed = sample(start + 1, 17);
    const result = await save(changed);
    assert.equal(result.events, 1);
    assert.equal(result.receipts, 2);
    assert.deepEqual(result.eventRows, [
      [
        `igdb:${gameId}:${start + 1}:delayed:42:42`,
        "delayed",
        fact("2027-03-10"),
        fact("2027-03-17"),
      ],
    ]);
    assert.deepEqual(await save(changed), result);
    const later = await save(sample(start + 2, 17));
    assert.equal(later.receipts, 3);
    assert.equal(later.events, 1);
    assert.deepEqual(later.eventRows, result.eventRows);
    assert.deepEqual(await save(sample(start + 2, 17)), later);
  });
});
