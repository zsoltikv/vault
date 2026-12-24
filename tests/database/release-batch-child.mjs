// Disposable child of the local TLS suite. No credentials in argv or logs.
import process from "node:process";
import { runBatch } from "../../server/oracle/batch.ts";
import { createLocalRuntime } from "../../server/oracle/runtime.ts";

process.once("message", async ({ config, id, after, inside }) => {
  const runtime = createLocalRuntime(config, () => {});
  const crash = () => process.kill(process.pid, "SIGKILL");
  try {
    let count = 0;
    const db = runtime.database;
    await runBatch(
      {
        ...db,
        transaction: (work) =>
          db.transaction((tx) =>
            work({
              async query(sql, args) {
                const result = await tx.query(sql, args);
                if (
                  inside &&
                  sql.includes("processed=processed+1") &&
                  ++count === after
                )
                  crash();
                return result;
              },
            }),
          ),
      },
      id,
      {
        onProgress(n) {
          if (!inside && n === after) crash();
        },
      },
    );
    process.exitCode = 1;
  } finally {
    await runtime.stop();
    process.disconnect();
  }
});
