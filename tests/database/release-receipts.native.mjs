import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import console from "node:console";
import { cluster } from "./release-lab.mjs";

test("measure silent receipt cost and historical lookups independently of change events", () => {
  const db = cluster();
  try {
    db.sql(
      ["0019_oracle_monitoring", "0020_oracle_writer", "0021_oracle_receipts"]
        .map((name) =>
          readFileSync("supabase/migrations/20261223" + name + ".sql", "utf8"),
        )
        .join("\n"),
    );
    let first = 1;
    for (const games of [1000, 10000, 50000]) {
      db.sql(
        `insert into vault_oracle.baselines select 'igdb',g,1,1700000000001,'[]' from generate_series(${first},${games}) g;`,
      );
      for (const revision of [2, 3]) {
        const plan = JSON.parse(
          db.sql(`explain (analyze,format json) update vault_oracle.baselines set revision=${revision},
          observed_ms=1700000000000+${revision} where game_id between ${first} and ${games};`),
        )[0];
        const trigger = plan.Triggers.find(
          (t) => t["Trigger Name"] === "record_head",
        );
        assert.equal(trigger.Calls, games - first + 1);
        if (revision === 3)
          console.log(
            "new rows, update ms, receipt trigger ms",
            trigger.Calls,
            plan["Execution Time"],
            trigger.Time,
          );
      }
      db.sql("analyze vault_oracle.receipts");
      const size =
        db.sql(`select count(*),pg_table_size('vault_oracle.receipts'),pg_indexes_size('vault_oracle.receipts')
        from vault_oracle.receipts;`);
      assert.equal(Number(size.split("|")[0]), 3 * games);
      const plan = JSON.parse(
        db.sql(`begin; set local role vault_oracle_writer; set local vault_oracle.game_id='${games}';
        explain (analyze,buffers,format json) select revision::text from vault_oracle.receipts
        where source='igdb' and game_id=${games} and observed_ms=1700000000002 and revision<3
          and snapshot_hash=sha256(convert_to('[]'::jsonb::text,'UTF8'));rollback;`),
      )[0];
      assert.equal(plan.Plan["Actual Rows"], 1);
      console.log(
        "games rows|heap|index lookup ms, plan",
        games,
        size,
        plan["Execution Time"],
        plan.Plan["Node Type"],
      );
      first = games + 1;
    }
    assert.equal(db.sql("select count(*) from vault_oracle.events"), "0");
  } finally {
    db.stop();
  }
});
