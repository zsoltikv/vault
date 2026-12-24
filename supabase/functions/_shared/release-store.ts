import { observeReleases, type ReleaseHistory } from "./release-monitor.ts";

type Observation = Parameters<typeof observeReleases>[1];

// A single pinned PostgreSQL connection. transaction must roll back on throw
// and resolve only after COMMIT. Separate HTTP / PostgREST calls do not qualify.
export interface Transaction {
  query<T>(sql: string, params: unknown[]): Promise<{ rows: T[] }>;
}
export interface Database {
  // A reconnect may land on a restored or replaced primary.
  readonly unverifiedPrimary?: boolean;
  prepare?(tx: Transaction, gameId: number): Promise<void>;
  transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T>;
}

type Head = Pick<ReleaseHistory, "records" | "observedAt"> & {
  revision: string;
};

export async function persistObservation(
  db: Database,
  observation: Observation,
) {
  // Capture mutable provider input before waiting for a competing writer.
  const input = structuredClone(observation);
  const { source, gameId } = input;
  if (source !== "igdb" || !Number.isSafeInteger(gameId) || gameId < 1)
    throw new Error("invalid-observation");

  return withReleaseHead(db, input, async (tx, head, previous) => {
    const result = observeReleases(previous, input);
    if (!result.ok) throw new Error(result.error);
    const { state, changes } = result;
    if (head && head.observedAt === state.observedAt)
      return { revision: head.revision, changes };

    // Compare-and-swap is an additional database fence, not a blind upsert.
    const values = [
      source,
      gameId,
      state.observedAt,
      JSON.stringify(state.records),
    ];
    const saved = head
      ? await tx.query<{ revision: string }>(
          `update vault_oracle.baselines
           set revision=revision+1, observed_ms=$3, records=$4
           where source=$1 and game_id=$2 and revision=$5 and observed_ms < $3
           returning revision::text`,
          [...values, head.revision],
        )
      : await tx.query<{ revision: string }>(
          `insert into vault_oracle.baselines(source,game_id,observed_ms,records,revision)
           values ($1,$2,$3,$4,1) returning revision::text`,
          values,
        );
    const revision = saved.rows[0]?.revision;
    if (!revision) throw new Error("baseline-write-conflict");
    if (changes.length) {
      // One batch, no ON CONFLICT DO NOTHING: a collision aborts the head too.
      const inserted = await tx.query(
        `insert into vault_oracle.events
          (source,game_id,revision,event_position,observed_ms,event_id,kind,prior,current_record)
         select $1,$2,$3,n,$4,e->>'id',e->>'kind',nullif(e->'before','null'),nullif(e->'after','null')
           from jsonb_array_elements($5::jsonb) with ordinality as batch(e,n)
         returning 1`,
        [source, gameId, revision, state.observedAt, JSON.stringify(changes)],
      );
      if (inserted.rows.length !== changes.length)
        throw new Error("incomplete-event-write");
    }
    return { revision, changes };
  });
}

// Reconciliation must observe the same serialization point as a writer.
export function withReleaseHead<T>(
  db: Database,
  { source, gameId }: Pick<Observation, "source" | "gameId">,
  work: (
    tx: Transaction,
    head: Head | undefined,
    previous: ReleaseHistory | null,
  ) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    // Separate statements: READ COMMITTED gets a fresh snapshot after waiting.
    // The transaction lock covers a first insert where no row exists yet.
    await tx.query("set transaction isolation level read committed", []);
    await db.prepare?.(tx, gameId);
    await tx.query(
      "select pg_advisory_xact_lock(hashtextextended('vault_oracle:' || $1::text || ':' || $2::text, 0))",
      [source, gameId],
    );
    const { rows } = await tx.query<{ head: Head }>(
      `select jsonb_build_object('revision',revision::text,'observedAt',observed_ms,'records',records) as head
         from vault_oracle.baselines where source=$1 and game_id=$2 for update`,
      [source, gameId],
    );
    const head = rows[0]?.head;
    // The comparator only needs the prior snapshot, not an unbounded event log.
    const previous = head
      ? {
          source,
          gameId,
          observedAt: head.observedAt,
          records: head.records,
          events: [],
        }
      : null;
    return work(tx, head, previous);
  });
}
