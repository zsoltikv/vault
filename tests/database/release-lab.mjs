// Disposable PostgreSQL 17 only. No host mounts, published ports or image pull.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { clearTimeout, setTimeout } from "node:timers";
import { releaseDatabase } from "../../supabase/functions/_shared/release-connection.ts";

const host = ["--host", "unix:///var/run/docker.sock"];
const docker = (args, input) =>
  execFileSync("docker", [...host, ...args], {
    input,
    encoding: "utf8",
    timeout: 120000,
    maxBuffer: 64 * 1024 * 1024,
  }).trim();
const env =
  'export PATH="$(dirname "$(readlink -f "$(command -v psql)")"):$PATH"; ';
const run = (script) => ["/bin/sh", "-ec", env + script];
const start = "pg_ctl -D /tmp/data -l /tmp/server.log -w start";
const clients = new Set();

export function cluster({ scale = false } = {}) {
  const id = docker([
    "run",
    "--rm",
    "--pull=never",
    "-d",
    "--network",
    "none",
    "--user",
    "postgres",
    "--entrypoint",
    "/bin/sh",
    "public.ecr.aws/supabase/postgres:17.12.0.009",
    "-ec",
    // Only the opt-in 50k test can exceed the normal cleanup deadline.
    scale ? "exec sleep 7200" : "exec sleep 1800",
  ]);
  const shell = (script, input) =>
    docker(["exec", "-i", id, ...run(script)], input);
  const sql = (input) =>
    shell("psql -XqAt -h /tmp -U postgres -v ON_ERROR_STOP=1", input);
  const stop = () => docker(["stop", "-t", "1", id]);
  try {
    shell(`initdb -D /tmp/data --auth-local=trust --auth-host=scram-sha-256 --no-locale -E UTF8 >/dev/null
      echo "unix_socket_directories='/tmp'" >>/tmp/data/postgresql.conf
      echo "listen_addresses='127.0.0.1'" >>/tmp/data/postgresql.conf
      ${start}`);
    sql(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
  } catch (error) {
    stop();
    throw error;
  }
  return {
    id,
    sql,
    shell,
    stop,
    restart: () => shell("pg_ctl -D /tmp/data -m fast -w stop; " + start),
    login() {
      // Ephemeral SCRAM material never crosses the container boundary.
      sql(`do $$ declare secret text := gen_random_uuid()::text; begin
        execute format('create role fixture login noinherit password %L',secret);
        execute format('copy (select %L) to %L',secret,'/tmp/secret');
      end $$;
      grant vault_oracle_writer to fixture with inherit false, set true;`);
    },
    async clean() {
      for (const client of clients) if (client.id === id) await client.close();
      assert.equal(
        sql(`select count(*) from pg_stat_activity where usename='fixture' and xact_start is not null;
        select count(*) from pg_locks where locktype='advisory';`),
        "0\n0",
      );
    },
  };
}

let sequence = 0;
const disconnected = () =>
  Object.assign(new Error("transport closed"), { code: "08006" });
// Single-column, single-statement test transport, not a general SQL serializer.
// Each slot has a single owner; concurrent workers use separate slots.
export function slot(
  lab,
  { port = 5432, bad = false, idle = 0, deadline = 10000 } = {},
) {
  const name = "lab" + ++sequence;
  const metrics = [];
  let session,
    leased = false,
    opens = 0;
  function signal(kind) {
    lab.shell(`kill -${kind} "$(cat /tmp/${name})" 2>/dev/null || true`);
  }
  function open() {
    opens++;
    const script = `echo $$ > /tmp/${name}
      export PGAPPNAME=${name} PGCONNECT_TIMEOUT=2 PGSSLMODE=disable
      export PGOPTIONS='-c idle_session_timeout=${idle}'
      export PGPASSWORD=${bad ? "invalid" : "$(cat /tmp/secret)"}
      exec psql -XqAtw -h 127.0.0.1 -p ${port} -U fixture -d postgres`;
    const child = spawn(
      "docker",
      [...host, "exec", "-i", lab.id, ...run(script)],
      { stdio: "pipe" },
    );
    const closed = once(child, "close");
    child.stdin.on("error", () => {});
    let failure = "08006";
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      if (chunk.includes("password authentication failed")) failure = "28P01";
      if (chunk.includes("timeout expired")) failure = "ETIMEDOUT";
      if (chunk.includes("Connection refused")) failure = "ECONNREFUSED";
    });
    const output = createInterface({ input: child.stdout })[
      Symbol.asyncIterator
    ]();
    return {
      async close() {
        child.stdin.end();
        const timer = setTimeout(() => signal("KILL"), 1500);
        try {
          await closed;
        } finally {
          clearTimeout(timer);
        }
      },
      async query(statement, params = []) {
        const args = params.map((value) => {
          assert.doesNotMatch(String(value), /['\\\r\n]/);
          return "'" + value + "'";
        });
        child.stdin.write(
          statement +
            "\n" +
            (args.length ? "\\bind " + args.join(" ") + "\n" : "") +
            "\\g\n\\echo END :SQLSTATE\n",
        );
        const rows = [];
        for (;;) {
          const line = await output.next();
          if (line.done) {
            await closed;
            throw Object.assign(disconnected(), { code: failure });
          }
          if (line.value.startsWith("END ")) {
            const code = line.value.slice(4);
            if (code !== "00000")
              throw Object.assign(new Error("statement failed"), { code });
            return { rows };
          }
          if (line.value.startsWith("{"))
            rows.push({ head: JSON.parse(line.value) });
          else if (line.value) rows.push({ revision: line.value });
        }
      },
    };
  }
  async function close() {
    const current = session;
    session = undefined;
    await current?.close();
  }
  const database = releaseDatabase(
    async () => {
      assert.ok(!leased);
      leased = true;
      session ??= open();
      return {
        query: session.query,
        abort: () => signal("KILL"),
        async release(discard) {
          if (discard) await close();
          leased = false;
        },
      };
    },
    (metric) => metrics.push(metric),
    deadline,
  );
  const client = {
    ...database,
    async assertIdle() {
      assert.ok(!leased && session);
      const { rows } = await session.query(
        "select current_user=session_user and nullif(current_setting('vault_oracle.game_id',true),'') is null",
      );
      assert.deepEqual(rows, [{ revision: "t" }]);
    },
    id: lab.id,
    name,
    signal,
    metrics,
    close,
    get opens() {
      return opens;
    },
  };
  clients.add(client);
  return client;
}
