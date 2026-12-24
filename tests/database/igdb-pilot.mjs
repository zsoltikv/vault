import { observeReleases } from "../../supabase/functions/_shared/release-monitor.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, lstatSync } from "node:fs";
import { parseEnv } from "node:util";
import process from "node:process";
import console from "node:console";
import { cluster, slot } from "./release-lab.mjs";
import { pilotIds, pilotReader } from "../../server/oracle/igdb-pilot.ts";
import { registerBatch, runBatch } from "../../server/oracle/batch.ts";

// No database argument, DSN, Supabase stack or existing volume.
export async function isolatedPilot(work) {
  const lab = cluster();
  try {
    for (const file of [
      "202612230019_oracle_monitoring",
      "202612230020_oracle_writer",
      "202612230021_oracle_receipts",
      "202612230022_oracle_batches",
      "202612240023_oracle_runs",
      "202612240024_oracle_lifecycle",
    ])
      lab.sql(readFileSync("supabase/migrations/" + file + ".sql", "utf8"));
    lab.login();
    const db = slot(lab);
    const snapshot = () =>
      lab.sql(`select jsonb_build_object(
      'heads',(select jsonb_agg(jsonb_build_array(game_id,revision,records) order by game_id) from vault_oracle.baselines),
      'events',(select count(*) from vault_oracle.events),
      'eventRows',(select jsonb_agg(jsonb_build_array(event_id,kind,prior,current_record) order by event_id) from vault_oracle.events),
      'receipts',(select count(*) from vault_oracle.receipts))`);
    await work(async (item) => {
      assert.ok(pilotIds.includes(item.gameId));
      const id = randomUUID();
      await registerBatch(db, id, [item]);
      const result = await runBatch(db, id);
      assert.equal(result.state, "completed");
      const saved = snapshot();
      assert.equal((await runBatch(db, id)).state, "completed");
      assert.equal(snapshot(), saved);
      return JSON.parse(saved);
    });
  } finally {
    try {
      await lab.clean();
    } finally {
      lab.stop();
    }
  }
}

export async function verifyGame(id, read, save, index, events) {
  const item = await read(id);
  const baseline = observeReleases(null, item);
  assert.ok(baseline.ok);
  const initial = await save(item);
  assert.equal(initial.heads.length, index + 1);
  assert.equal(initial.events, events);
  assert.equal(initial.receipts, index * 2 + 1);
  assert.deepEqual(
    initial.heads.find(([game]) => game === id),
    [id, 1, baseline.state.records],
  );
  assert.deepEqual(await save(item), initial);
  // A later poll is a distinct observation, not a replay of the first receipt.
  const next = await read(id);
  assert.ok(next.observedAt > item.observedAt);
  const expected = observeReleases(baseline.state, next);
  assert.ok(expected.ok);
  const saved = await save(next);
  assert.deepEqual(
    saved.heads.find(([game]) => game === id),
    [id, 2, expected.state.records],
  );
  assert.equal(saved.events, events + expected.changes.length);
  assert.equal(saved.receipts, initial.receipts + 1);
  assert.deepEqual(await save(next), saved);
  return saved.events;
}

async function live() {
  const file = "supabase/functions/igdb/.env";
  const stat = lstatSync(file);
  if (
    !stat.isFile() ||
    (stat.mode & 0o777) !== 0o600 ||
    stat.uid !== process.getuid()
  )
    throw new Error("configuration");
  const env = parseEnv(readFileSync(file, "utf8"));
  const read = pilotReader(
    env.IGDB_CLIENT_ID,
    env.IGDB_CLIENT_SECRET,
    globalThis.fetch,
    (path, status) => console.log(path, status),
  );
  await isolatedPilot(async (save) => {
    let events = 0;
    for (const [index, id] of pilotIds.entries()) {
      events = await verifyGame(id, read, save, index, events);
      console.log("verified IGDB ID", id, "total events", events);
    }
  });
}

if (
  import.meta.main &&
  process.argv.length === 3 &&
  process.argv[2] === "--approved-live-igdb"
) {
  await live().catch(() => {
    console.error("Pilot stopped; no automatic retry.");
    process.exitCode = 1;
  });
}
