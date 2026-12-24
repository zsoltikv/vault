import { observeReleases } from "./release-monitor.ts";
import {
  readObservation,
  validRequest,
  type ReleaseProvider,
  type ReleaseRequest,
} from "./release-provider.ts";
import {
  persistObservation,
  withReleaseHead,
  type Database,
  type Transaction,
} from "./release-store.ts";

type Observation = Parameters<typeof persistObservation>[1];
type Failure =
  | "invalid-request"
  | "invalid-response"
  | "provider-timeout"
  | "provider-failed"
  | "incomplete"
  | "invalid-record"
  | "conflict"
  | "stale"
  | "time-conflict"
  | "forbidden"
  | "database-timeout"
  | "disconnected"
  | "contention"
  | "database-error";

type Outcome =
  | { status: "committed"; revision: string; reconciled: boolean }
  | {
      status: "not-applied";
      reason: Failure | "commit-absent";
      retryable: boolean;
    }
  | { status: "review"; reason: "commit-unknown" };

const review = { status: "review", reason: "commit-unknown" } as const;
function rejected(
  reason: Failure | "commit-absent",
  retryable = false,
): Outcome {
  return { status: "not-applied", reason, retryable };
}

// No SET ROLE here. Only a pinned, already restricted server connection qualifies.
const prepare: NonNullable<Database["prepare"]> = async (tx, gameId) => {
  await tx.query("set local transaction_timeout = '8s'", []);
  await tx.query("set local statement_timeout = '3s'", []);
  await tx.query("set local lock_timeout = '750ms'", []);
  const { rows } = await tx.query<{ head: { allowed: boolean } }>(
    `select jsonb_build_object('allowed',current_user='vault_oracle_writer'
      and set_config('vault_oracle.game_id',$1,true)=$1) as head`,
    [String(gameId)],
  );
  if (rows[0]?.head.allowed !== true) throw new Error("forbidden");
};

function sqlState(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "";
}

function classify(error: unknown): Failure {
  if (error instanceof Error) {
    switch (error.message) {
      case "forbidden":
      case "incomplete":
      case "invalid-record":
      case "conflict":
      case "stale":
      case "time-conflict":
        return error.message;
    }
  }
  switch (sqlState(error)) {
    case "42501":
      return "forbidden";
    case "55P03":
    case "57014":
    case "25P04":
      return "database-timeout";
    case "40001":
    case "40P01":
      return "contention";
    case "08003":
    case "08006":
    case "57P01":
    case "ECONNRESET":
      return "disconnected";
    default:
      return "database-error";
  }
}

// Never turn a later head into proof that an intermediate revision committed.
// A fresh connection must acquire the same lock before deciding absence.
export async function verifyReleaseCommit(
  db: Database,
  observation: Observation,
): Promise<Outcome> {
  return reconcile(db, observation, false);
}

async function reconcile(
  db: Database,
  observation: Observation,
  continuousPrimary: boolean,
): Promise<Outcome> {
  try {
    if (!validRequest(observation) || observation.status !== "complete")
      return review;
    const input = structuredClone(observation);
    return await withReleaseHead<Outcome>(
      { prepare, transaction: (work) => db.transaction(work) },
      input,
      async (tx, head, previous) => {
        if (!head || head.observedAt < input.observedAt)
          return continuousPrimary ? rejected("commit-absent", true) : review;
        if (head.observedAt > input.observedAt) {
          const canonical = observeReleases(null, input);
          if (!canonical.ok) return review;
          const { rows } = await tx.query<{ revision: string }>(
            `select revision::text from vault_oracle.receipts
              where source=$1 and game_id=$2 and observed_ms=$3 and revision < $4
                and snapshot_hash=sha256(convert_to($5::jsonb::text,'UTF8'))`,
            [
              input.source,
              input.gameId,
              input.observedAt,
              head.revision,
              JSON.stringify(canonical.state.records),
            ],
          );
          const revision = rows[0]?.revision;
          return revision
            ? { status: "committed", revision, reconciled: true }
            : review;
        }
        const replay = observeReleases(previous, input);
        if (!replay.ok)
          return replay.error === "time-conflict"
            ? rejected("time-conflict")
            : review;
        return {
          status: "committed",
          revision: head.revision,
          reconciled: true,
        };
      },
    );
  } catch {
    return review;
  }
}

// Internal composition only. No HTTP handler, secrets, scheduling or delivery.
// Each transaction invocation must provide a healthy connection, discarding
// broken sessions. The adapter may COMMIT only after the callback returns.
export async function executeRelease(
  db: Database,
  provider: ReleaseProvider,
  request: ReleaseRequest,
  // Durable batches reserve each attempt before entry and own the retry
  // budget across restarts. Advance their cursor before the same COMMIT.
  checkpoint?: (tx: Transaction) => Promise<void>,
): Promise<Outcome> {
  if (!validRequest(request)) return rejected("invalid-request");
  const { source, gameId, observedAt } = request;
  const read = await readObservation(provider, { source, gameId, observedAt });
  if ("error" in read)
    return rejected(
      read.error,
      read.error === "provider-failed" || read.error === "provider-timeout",
    );
  const input = read.observation;
  for (let attempt = 0; ; attempt++) {
    let readyToCommit = false;
    const scoped: Database = {
      prepare,
      transaction: (work) =>
        db.transaction(async (tx) => {
          const result = await work(tx);
          await checkpoint?.(tx);
          readyToCommit = true;
          return result;
        }),
    };
    try {
      const { revision } = await persistObservation(scoped, input);
      return { status: "committed", revision, reconciled: false };
    } catch (error) {
      // Do not probe or retry through an unapproved replacement primary.
      if (sqlState(error) === "primary-review") return review;
      // A server-reported deferred constraint failure is a definite abort,
      // not a lost acknowledgement. Never mark it safe to retry.
      const definiteRejection = /^(23[0-9A-Z]{3}|42501|P0001)$/.test(
        sqlState(error),
      );
      if (readyToCommit && !definiteRejection)
        return reconcile(db, input, !db.unverifiedPrimary);
      const reason = classify(error);
      const transient =
        reason === "database-timeout" ||
        reason === "contention" ||
        reason === "disconnected";
      if (checkpoint || !transient || attempt >= 1)
        return rejected(reason, transient);
    }
  }
}
