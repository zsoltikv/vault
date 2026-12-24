import type { Database } from "./release-store.ts";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

// Acquisition must have its own deadline. A lease is exclusive and arrives
// idle. abort must break the transport, settling any pending driver operation.
export interface ReleaseLease extends Transaction {
  // A transaction pool can choose a different backend after the handshake.
  validateTransaction?(): Promise<void>;
  abort(): void;
  release(discard: boolean): Promise<void>;
}
export type ConnectionMetric = {
  durationMs: number;
  state: "unavailable" | "discarded" | "returned";
  stage: "acquire" | "begin" | "work" | "commit" | "complete";
  expired: boolean;
};

export function releaseDatabase(
  acquire: () => Promise<ReleaseLease>,
  report: (metric: ConnectionMetric) => void,
  deadlineMs = 10000,
): Database {
  return {
    async transaction(work) {
      const start = performance.now();
      let stage: ConnectionMetric["stage"] = "acquire";
      let lease: ReleaseLease | undefined;
      let expired = false;
      let active = false;
      let poisoned = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const client = await acquire();
        lease = client;
        timer = setTimeout(() => {
          expired = true;
          client.abort();
        }, deadlineMs);
        stage = "begin";
        await client.query("begin", []);
        await client.query("set local role vault_oracle_writer", []);
        await client.validateTransaction?.();
        stage = "work";
        active = true;
        const result = await work({
          async query(sql, params) {
            if (!active || expired || poisoned)
              throw new Error("inactive transaction");
            try {
              return await client.query(sql, params);
            } catch (error) {
              poisoned = true;
              throw error;
            }
          },
        });
        active = false;
        // PostgreSQL can acknowledge COMMIT with a ROLLBACK command tag
        // after a swallowed statement error. Never return that as success.
        if (poisoned) throw new Error("failed transaction");
        if (expired)
          throw Object.assign(new Error("deadline"), { code: "08006" });
        stage = "commit";
        await client.query("commit", []);
        stage = "complete";
        return result;
      } catch (error) {
        active = false;
        if (lease && stage === "work" && !expired) {
          try {
            await lease.query("rollback", []);
          } catch {
            // The original failure determines retry; discard even on rollback.
          }
        }
        throw error;
      } finally {
        clearTimeout(timer);
        const discard = stage !== "complete" || expired;
        await lease?.release(discard);
        try {
          report({
            durationMs: Math.round(performance.now() - start),
            state: !lease ? "unavailable" : discard ? "discarded" : "returned",
            stage,
            expired,
          });
        } catch {
          // Local diagnostics must not change a committed result.
        }
      }
    },
  };
}
