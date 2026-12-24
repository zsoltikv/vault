import { spawn } from "node:child_process";
import { Buffer } from "node:buffer";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { isAbsolute } from "node:path";
import {
  releaseDatabase,
  type ConnectionMetric,
  type ReleaseLease,
} from "../../supabase/functions/_shared/release-connection.ts";
import type { Database } from "../../supabase/functions/_shared/release-store.ts";

const binary = fileURLToPath(
  new URL("../../node_modules/.phase8-native/oracle-libpq", import.meta.url),
);
const failure = (code: string) =>
  Object.assign(new Error("oracle database unavailable"), { code });

// Check the authenticated principal before the first transaction. This is
// defense in depth, not a substitute for provisioning ACLs and RLS.
const identityCheck = `select session_user='oracle_runtime' and current_user=session_user
  and count(*)=2
  and bool_and(not (r.rolsuper or r.rolinherit or r.rolcreatedb or r.rolcreaterole
                     or r.rolreplication or r.rolbypassrls)
    and case when r.rolname='oracle_runtime' then
      r.rolcanlogin and r.rolconnlimit between 1 and 2
      and not has_schema_privilege(r.oid,'vault_oracle','usage')
      and (select count(*)=1 and bool_and(m.roleid='vault_oracle_writer'::regrole
            and m.set_option and not m.inherit_option and not m.admin_option)
           from pg_catalog.pg_auth_members m where m.member=r.oid)
    else not r.rolcanlogin and not exists
      (select from pg_catalog.pg_auth_members m where m.member=r.oid) end
    and not exists (
      select from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','vault_private','auth') and c.relkind in ('r','p','v','m')
        and (has_table_privilege(r.oid,c.oid,'select,insert,update,delete,truncate')
          or has_any_column_privilege(r.oid,c.oid,'select,insert,update'))))
  from pg_catalog.pg_roles r where r.rolname in ('oracle_runtime','vault_oracle_writer')`;

// An externally approved boot/database incarnation, not a credential and
// not proof that a restored copy contains the last acknowledged transaction.
export const incarnationSQL = `encode(sha256(convert_to(concat_ws(':',
  extract(epoch from pg_postmaster_start_time()),
  (select oid from pg_database where datname=current_database()),
  to_regclass('vault_oracle.runs')::oid,pg_relation_filenode(to_regclass('vault_oracle.runs'))
),'UTF8')),'hex')`;
const transactionFence = `select jsonb_build_object(
 'identity',session_user='oracle_runtime' and current_user='vault_oracle_writer'
   and current_setting('transaction_isolation')='read committed'
   and current_setting('synchronous_commit') in ('on','remote_apply','remote_write')
   and current_setting('fsync')::boolean and current_setting('full_page_writes')::boolean
   and not exists(select from pg_auth_members where member='vault_oracle_writer'::regrole)
   and not exists(select from pg_roles where rolname='vault_oracle_operator' and pg_has_role(session_user,oid,'member'))
   and nullif(current_setting('vault_oracle.game_id',true),'') is null
   and nullif(current_setting('vault_oracle.batch_id',true),'') is null
   and not exists(select from pg_roles where rolname in ('oracle_runtime','vault_oracle_writer')
      and (rolsuper or rolinherit or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls))
   and not exists(select from pg_auth_members m where m.member=session_user::regrole
     and (m.roleid<>'vault_oracle_writer'::regrole or m.admin_option or m.inherit_option or not m.set_option)),
 'approved',not pg_is_in_recovery() and not current_setting('transaction_read_only')::boolean
   and ${incarnationSQL}=$1,
 'idle',set_config('idle_in_transaction_session_timeout','5s',true)
) as head`;

export function localConfig(input: Record<string, unknown> = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw failure("configuration");
  const {
    mode,
    hostname,
    port,
    caFile,
    password,
    primaryPin,
    connectionMode,
    poolSize = 2,
  } = input;
  if (
    mode !== "local-synthetic" ||
    connectionMode !== "direct" ||
    typeof primaryPin !== "string" ||
    !/^[a-f0-9]{64}$/.test(primaryPin) ||
    (poolSize !== 1 && poolSize !== 2) ||
    typeof hostname !== "string" ||
    !/^[a-z0-9-]+\.test$/.test(hostname) ||
    typeof port !== "number" ||
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    typeof caFile !== "string" ||
    !isAbsolute(caFile) ||
    caFile.includes("\0") ||
    typeof password !== "string" ||
    password.length < 16 ||
    password.includes("\0") ||
    Object.keys(input).some(
      (k) =>
        ![
          "mode",
          "hostname",
          "port",
          "caFile",
          "password",
          "primaryPin",
          "connectionMode",
          "poolSize",
        ].includes(k),
    )
  )
    throw failure("configuration");
  // Neither JSON serialization nor ordinary object inspection includes secrets.
  const config = { hostname, port, caFile, password, primaryPin, poolSize };
  Object.defineProperty(config, "password", { enumerable: false });
  Object.defineProperty(config, "primaryPin", { enumerable: false });
  return Object.freeze(config);
}

function frame(value: unknown) {
  if (
    typeof value !== "string" &&
    !(typeof value === "number" && Number.isSafeInteger(value))
  )
    throw failure("binding");
  const data = Buffer.from(String(value));
  if (data.includes(0) || data.length > 8 * 1024 * 1024)
    throw failure("binding");
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  return Buffer.concat([size, data]);
}

// An isolated blocking libpq worker keeps the event loop cancellable. Never
// inherit PG*, secrets, loader flags or a user's connection defaults.
function worker(config: ReturnType<typeof localConfig>) {
  const init = Buffer.concat(
    [config.hostname, config.port, config.caFile, config.password].map(frame),
  );
  const child = spawn(binary, [], {
    env: { HOME: "/nonexistent" },
    stdio: ["pipe", "pipe", "ignore"],
  });
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  child.stdin.on("error", () => {});
  child.on("error", () => {});
  const closed = new Promise<void>((resolve) =>
    child.once("close", () => resolve()),
  );
  const abort = () => {
    child.kill("SIGKILL");
  };
  async function line() {
    const next = await lines.next();
    if (next.done) throw failure("08006");
    return next.value;
  }
  let pending = false;
  return {
    abort,
    closed,
    async connect() {
      const timer = setTimeout(abort, 2500);
      try {
        child.stdin.write(init);
        if ((await line()) !== "READY") throw failure("connect");
        const check = await this.query<{ revision: string }>(identityCheck);
        if (check.rows[0]?.revision !== "t") throw failure("identity");
      } catch {
        throw failure("connect");
      } finally {
        clearTimeout(timer);
        init.fill(0);
      }
    },
    async query<T>(
      sql: string,
      params: unknown[] = [],
    ): Promise<{ rows: T[] }> {
      if (pending || params.length > 8) throw failure("binding");
      pending = true;
      try {
        child.stdin.write(
          Buffer.concat([
            Buffer.from([params.length]),
            frame(sql),
            ...params.map(frame),
          ]),
        );
        const rows: T[] = [];
        for (;;) {
          const value = await line();
          if (value === "OK") return { rows };
          if (/^E[A-Z0-9]{5}$/.test(value)) throw failure(value.slice(1));
          if (value.startsWith("R"))
            rows.push({ revision: value.slice(1) } as T);
          else if (value.startsWith("J")) {
            try {
              rows.push({ head: JSON.parse(value.slice(1)) } as T);
            } catch {
              throw failure("protocol");
            }
          } else throw failure("protocol");
        }
      } finally {
        pending = false;
      }
    },
  };
}

type Session = ReturnType<typeof worker>;
type Waiter = { resume: () => void; cancel: () => void };

// A process-local admission limit, not a PostgreSQL transaction pooler.
export function createLocalRuntime(
  input: Record<string, unknown>,
  report: (metric: ConnectionMetric) => void,
) {
  const config = localConfig(input);
  let review = false;
  const stats = {
    opens: 0,
    connected: 0,
    admitted: 0,
    queued: 0,
    waitMs: 0,
    maxWaitMs: 0,
  };
  const sessions = new Set<Session>();
  const idle = new Set<Session>();
  const waiting = new Set<Waiter>();
  let used = 0,
    stopped = false;
  function free() {
    const next = waiting.values().next().value;
    if (next) next.resume();
    else used--;
  }
  async function reserve() {
    if (stopped) throw failure("stopped");
    if (review)
      throw Object.assign(failure("primary-review"), { status: "review" });
    if (used < config.poolSize) {
      used++;
      return;
    }
    if (waiting.size >= 4) throw failure("capacity");
    stats.queued++;
    const start = performance.now();
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => entry.cancel(), 750);
      function remove() {
        const elapsed = performance.now() - start;
        stats.waitMs += elapsed;
        stats.maxWaitMs = Math.max(stats.maxWaitMs, elapsed);
        clearTimeout(timer);
        waiting.delete(entry);
      }
      const entry = {
        resume() {
          remove();
          resolve();
        },
        cancel() {
          remove();
          reject(failure("capacity"));
        },
      };
      waiting.add(entry);
    });
  }
  async function destroy(client: Session) {
    idle.delete(client);
    client.abort();
    await client.closed;
    sessions.delete(client);
  }
  async function acquire(): Promise<ReleaseLease> {
    await reserve();
    stats.admitted++;
    let client = idle.values().next().value;
    try {
      if (stopped) throw failure("stopped");
      if (client) idle.delete(client);
      else {
        stats.opens++;
        client = worker(config);
        sessions.add(client);
        await client.connect();
        stats.connected++;
      }
      const current = client;
      return {
        query: current.query,
        async validateTransaction() {
          await current.query("set local search_path=pg_catalog");
          const result = await current.query<{
            head: { identity: boolean; approved: boolean };
          }>(transactionFence, [config.primaryPin]);
          const flags = result.rows[0]?.head;
          if (!flags?.identity) throw failure("identity");
          if (!flags.approved || review) {
            review = true;
            throw Object.assign(failure("primary-review"), {
              status: "review",
            });
          }
        },
        abort: current.abort,
        async release(discard) {
          if (discard || stopped) await destroy(current);
          else idle.add(current);
          free();
        },
      };
    } catch (error) {
      if (client) await destroy(client);
      free();
      throw error;
    }
  }
  const database: Database = {
    ...releaseDatabase(acquire, report),
    unverifiedPrimary: true,
  };
  return {
    database,
    get continuity() {
      return review ? "review" : "unblocked";
    },
    get diagnostics() {
      return { ...stats };
    },
    automatic: false as const,
    delivery: false as const,
    async stop() {
      stopped = true;
      for (const entry of waiting) entry.cancel();
      await Promise.all([...sessions].map(destroy));
    },
  };
}
