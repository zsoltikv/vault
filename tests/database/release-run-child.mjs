import process from "node:process";
import { createLocalRuntime } from "../../server/oracle/runtime.ts";
import { registerRun, runSeries } from "../../server/oracle/run.ts";
process.once("message", async ({ config, id, point, items }) => {
  const runtime = createLocalRuntime(config, () => {});
  const kill = () => process.kill(process.pid, "SIGKILL");
  let advances = 0;
  const database = {
    ...runtime.database,
    async transaction(work) {
      const value = await runtime.database.transaction((tx) =>
        work({
          async query(sql, args) {
            const result = await tx.query(sql, args);
            if (
              point === "create" &&
              sql.includes("insert into vault_oracle.runs")
            )
              kill();
            if (
              point === "plan" &&
              sql.includes("insert into vault_oracle.batches") &&
              ++advances === 2
            )
              kill();
            if (point === "close" && sql.includes("runs set state='completed'"))
              kill();
            if (sql.includes("processed=processed+1") && ++advances === 2) {
              if (point === "before") kill();
              if (point === "after") {
                const ready = new Promise((resolve) =>
                  process.once("message", resolve),
                );
                process.send("hold-ack");
                await ready;
              }
            }
            return result;
          },
        }),
      );

      return value;
    },
  };
  try {
    if (items) await registerRun(database, id, items);
    await runSeries(database, id, {
      onBatch() {
        if (point === "between") {
          process.send({
            pool: runtime.diagnostics,
            maxRSS: process.resourceUsage().maxRSS,
          });
          kill();
        }
      },
      onProgress(n) {
        if (point === "middle" && n === 50) kill();
      },
    });
    process.exitCode = 1;
  } finally {
    await runtime.stop();
    process.disconnect();
  }
});
