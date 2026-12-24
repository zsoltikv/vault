import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHmac } from "node:crypto";
import { runInNewContext } from "node:vm";
import { cluster } from "./release-lab.mjs";
import { releaseReader } from "../../supabase/functions/vault-push/releases.ts";
import { createPushHandler } from "../../supabase/functions/vault-push/handler.ts";
import {
  pushPayload,
  postPush,
} from "../../supabase/functions/vault-push/delivery.ts";
const { Response, Request, URL } = globalThis;
const quote = (x) =>
  "'" +
  String(typeof x === "object" ? JSON.stringify(x) : x).replaceAll("'", "''") +
  "'";
const key = "a".repeat(87),
  secret = "b".repeat(64);
test("signed release ticks through PostgreSQL, Web Push and scoped PWA", async () => {
  const lab = cluster();
  const sql = lab.sql;
  try {
    const files = readdirSync("supabase/migrations")
      .filter((f) => f.endsWith(".sql"))
      .sort();
    const migration = (f) => readFileSync("supabase/migrations/" + f, "utf8");
    sql(
      `create schema auth;create table auth.users(id uuid primary key);
 create table auth.identities(user_id uuid references auth.users, provider text, provider_id text);
 create function auth.uid() returns uuid language sql stable as $$ select '10000000-0000-4000-8000-000000000001'::uuid $$;
 ` + files.map(migration).join("\n"),
    );
    sql(migration(files.find((f) => f.includes("0025_oracle"))));
    sql(`begin;insert into vault_private.owner_identity(github_id) values('123');
 insert into auth.users values(auth.uid());insert into auth.identities values(auth.uid(),'github','123');commit;
 insert into public.steam_profile(steam_id,observed_at) values('10000000000000001',now());
 insert into public.igdb_metadata values(51,'{"id":51,"title":"Fixture"}',now());
 insert into public.steam_library(app_id,steam_id,title,igdb_id,igdb_mapping) values(7,'10000000000000001','Fixture',51,'matched');
 set role authenticated;select public.release_setting('steam/7',6);`);
    const rpc = async (name, args) => {
      const data = sql(
        "set role service_role;select to_jsonb(public." +
          name +
          "(" +
          Object.entries(args)
            .map(([k, v]) => k + "=>" + quote(v))
            .join(",") +
          "))",
      );
      return data ? JSON.parse(data) : null;
    };
    const subscribe = () =>
      sql(
        `select public.vault_push_device('subscribe','https://fcm.googleapis.com/fcm/send/fixture','${key}',repeat('b',22),'${key}',p_epoch=>(select registration_epoch from vault_private.push_control))`,
      );
    const due = () =>
      sql(
        "update vault_private.release_clock set last_tick=null,resume_at=null;update vault_private.release_watch set due=now()",
      );
    const counts = () =>
      sql(
        "select (select count(*) from vault_oracle.events),(select count(*) from vault_oracle.receipts),(select count(*) from vault_private.push_test_deliveries)",
      );
    let day = 10,
      mode = "",
      outcome = "accepted";
    const sent = [];
    const read = releaseReader(
      async (url) => {
        if (url.endsWith("/token"))
          return Response.json({
            access_token: "fixture",
            expires_in: 3600,
            token_type: "bearer",
          });
        if (url.endsWith("/external_games"))
          return Response.json([
            {
              game: mode === "reverse" ? 52 : 51,
              external_game_source: 1,
              uid: "7",
            },
          ]);
        if (url.endsWith("/games"))
          return Response.json([
            {
              id: 51,
              ...(mode === "edition"
                ? { version_parent: 13, version_title: "Deluxe" }
                : {}),
              name: "Fixture",
              external_games: [
                { external_game_source: 1, uid: "7" },
                ...(mode === "ambiguous"
                  ? [{ external_game_source: 1, uid: "8" }]
                  : []),
              ],
              release_dates: [mode === "manual" ? 43 : 42],
            },
          ]);
        if (url.endsWith("/release_dates"))
          return Response.json(
            mode === "missing"
              ? []
              : [
                  {
                    game: 51,
                    id: mode === "manual" ? 43 : 42,
                    date_format: { format: "YYYYMMDD" },
                    y: 2028,
                    m: 3,
                    d: day,
                    platform:
                      mode === "manual" ? 167 : mode === "platform" ? 48 : 6,
                    release_region:
                      mode === "region"
                        ? { id: 2, region: "North America" }
                        : { id: 1, region: "Europe" },
                    status:
                      mode === "unknown"
                        ? undefined
                        : {
                            name:
                              mode === "early"
                                ? "Early Access"
                                : "Full Release",
                          },
                  },
                ],
          );
        assert.equal(
          url,
          "https://store.steampowered.com/api/appdetails?appids=7&cc=hu&l=english",
        );
        return Response.json({
          7: {
            success: true,
            data: {
              steam_appid: 7,
              type: "game",
              name: "Fixture",
              platforms: { windows: true },
              release_date: {
                coming_soon: true,
                date: (mode === "conflict" ? 28 : day) + " Mar, 2028",
              },
            },
          },
        });
      },
      () => ({ clientId: "fixture", secret: "fixture", store: true }),
    );
    const handler = createPushHandler({
      authorize: async () => 403,
      config: () => ({ publicKey: key }),
      rpc,
      retrySecret: () => secret,
      releaseSecret: () => secret,
      observe: read,
      send: async (claim) => {
        // Replace encryption and the HTTP destination only. Inspect exactly
        // the bytes handed to the offline transport, not a second projection.
        return postPush(
          claim,
          () => ({
            headers: {},
            body: new globalThis.TextEncoder().encode(pushPayload(claim)),
          }),
          async (url, request) => {
            assert.equal(url, "https://fcm.googleapis.com/fcm/send/fixture");
            assert.equal(request.method, "POST");
            sent.push(
              JSON.parse(new globalThis.TextDecoder().decode(request.body)),
            );
            return new Response(null, {
              status:
                outcome === "gone" ? 410 : outcome === "retry" ? 429 : 201,
            });
          },
        );
      },
    });
    const tick = async (action = "release") => {
      const stamp = String(Math.floor(Date.now() / 1000));
      const signature = createHmac("sha256", secret)
        .update(
          (action === "release" ? "vault-release:" : "vault-push-retry:") +
            stamp,
        )
        .digest("hex");
      const response = await handler(
        new Request("https://edge.invalid/?" + action, {
          method: "POST",
          headers: {
            "x-vault-push-time": stamp,
            "x-vault-push-signature": signature,
          },
        }),
      );
      assert.equal(response.status, 200);
      return response.json();
    };
    const step = async () => {
      due();
      return tick();
    };
    assert.equal(
      (
        await handler(
          new Request("https://edge.invalid/?release", { method: "POST" }),
        )
      ).status,
      401,
    );
    assert.equal((await step()).state, "processed");
    assert.equal(counts(), "0|1|0");
    await step();
    assert.equal(counts(), "0|2|0");
    day = 11;
    await step();
    assert.equal(counts(), "1|3|0");
    subscribe();
    for (mode of [
      "missing",
      "reverse",
      "edition",
      "early",
      "unknown",
      "ambiguous",
      "conflict",
      "region",
      "platform",
    ]) {
      day = 12;
      assert.equal((await step()).state, "deferred");
      assert.equal(counts(), "1|3|0");
    }
    mode = "";
    due();
    const pair = await Promise.all([tick(), tick()]);
    assert.equal(pair.filter((x) => x.state === "idle").length, 1);
    assert.equal(counts(), "2|4|1");
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0], {
      type: "vault-release",
      target: "steam/7",
      title: "Fixture",
      id: sent[0].id,
      kind: "delayed",
      before: "2028-03-11",
      after: "2028-03-12",
    });
    const replay = sql(
      "select public.release_apply(ticket,'{}') from vault_private.release_log where event_id is not null order by checked desc limit 1",
    );
    assert.deepEqual(JSON.parse(replay), { state: "stale", ids: [] });
    assert.equal(counts(), "2|4|1");
    await worker(sent[0]);
    day = 9;
    outcome = "retry";
    await step();
    assert.equal(sent[1].kind, "advanced");
    assert.equal(
      sql(
        "select state from vault_private.push_test_deliveries order by created_at desc limit 1",
      ),
      "queued",
    );
    sql(
      "update vault_private.push_control set retry_until=null;update vault_private.push_test_deliveries set next_attempt=now() where state='queued'",
    );
    outcome = "accepted";
    await tick("retry");
    assert.deepEqual(sent[2], sent[1]);
    day = 8;
    outcome = "gone";
    await step();
    assert.equal(sql("select count(*) from vault_private.push_devices"), "0");
    subscribe();
    sql(
      "update vault_private.push_devices set expires_at=now()-interval '1 second'",
    );
    day = 7;
    await step();
    assert.equal(sent.length, 4);
    sql("select public.release_setting('steam/7',0)");
    assert.equal((await step()).state, "idle");
    subscribe();
    const entry = sql(
      "select public.add_console_game('Fixture',51,null,'Wishlist')",
    );
    const target = "game/" + entry;
    sql("select public.release_setting(" + quote(target) + ",167)");
    mode = "manual";
    outcome = "accepted";
    day = 11;
    due();
    // Two independent sessions compete for the same due target.
    const stamp = Math.floor(Date.now() / 1000);
    const race = async () => {
      const { stdout } = await promisify(execFile)("docker", [
        "--host",
        "unix:///var/run/docker.sock",
        "exec",
        lab.id,
        "psql",
        "-XqAt",
        "-h",
        "/tmp",
        "-U",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        "begin;set local role service_role;select public.release_take(" +
          stamp +
          ");select pg_sleep(0.25);commit;",
      ]);
      return stdout.trim() ? JSON.parse(stdout) : null;
    };
    const owners = (await Promise.all([race(), race()])).filter(Boolean);
    assert.equal(owners.length, 1);
    const [ticket] = owners;
    sql(
      "update vault_private.release_clock set until_at=now()-interval '1 second',resume_at=null,last_tick=null",
    );
    assert.equal((await tick()).state, "idle");
    assert.equal(
      sql(
        "select outcome from vault_private.release_log where ticket=" +
          quote(ticket.ticket),
      ),
      "interrupted",
    );
    assert.deepEqual(
      await rpc("release_apply", { p_ticket: ticket.ticket, p_result: {} }),
      { state: "stale", ids: [] },
    );
    assert.equal((await step()).state, "processed");
    assert.equal(sent.length, 4);
    day = 12;
    await step();
    assert.equal(sent[4].target, target);
    await worker(sent[4]);
    day = 13;
    outcome = "retry";
    await step();
    sql(
      "select public.release_setting(" +
        quote(target) +
        ",0);update vault_private.push_control set retry_until=null,last_tick=null;update vault_private.push_test_deliveries set next_attempt=now() where state='queued'",
    );
    await tick("retry");
    assert.equal(sent.length, 6);
    // Two independently scoped records in a single bounded sweep.
    sql(
      "select public.release_setting(" +
        quote(target) +
        ",167);select public.release_setting('steam/7',6)",
    );
    const batch = await step();
    assert.equal(batch.checked, 2);
    assert.equal(sent.length, 6);
    // Single-device test notifications must still use the original body.
    const deviceId = sql("select id from vault_private.push_devices");
    const requestId = "20000000-0000-4000-8000-000000000003";
    assert.equal(
      await rpc("vault_push_enqueue", {
        p_device: deviceId,
        p_request: requestId,
        p_key: key,
      }),
      "queued",
    );
    const reservation = await rpc("vault_push_claim", {
      p_key: key,
      p_request: requestId,
    });
    const test = await rpc("vault_push_start", {
      p_id: requestId,
      p_claim: reservation.claim,
      p_key: key,
    });
    assert.deepEqual(JSON.parse(pushPayload(test)), {
      type: "vault-test",
      id: requestId,
    });
    assert.equal(
      sql(
        "select has_function_privilege('authenticated','public.release_apply(uuid,jsonb)','execute'),has_table_privilege('authenticated','vault_private.release_log','select')",
      ),
      "f|f",
    );
    await rpc("vault_push_finish", {
      p_id: requestId,
      p_claim: reservation.claim,
      p_result: "accepted",
    });
    const kept = counts();
    sql(
      readFileSync("supabase/operations/rollback_oracle_delivery.sql", "utf8"),
    );
    assert.equal(counts(), kept);
    assert.equal(
      sql(
        "select has_function_privilege('service_role','public.release_take(bigint,uuid)','execute')",
      ),
      "f",
    );
    sql(migration(files.find((f) => f.includes("0025_oracle"))));
    assert.equal(counts(), kept);
  } finally {
    lab.stop();
  }
});
async function worker(payload) {
  const listeners = {},
    scope = "https://example.test/vault/";
  let shown, opened, pending;
  const self = {
    registration: {
      scope,
      showNotification: async (title, options) => {
        shown = { title, ...options };
      },
    },
    clients: {
      matchAll: async () => [],
      openWindow: async (url) => {
        opened = String(url);
      },
    },
    addEventListener: (name, fn) => {
      listeners[name] = fn;
    },
  };
  runInNewContext(readFileSync("pwa/worker.js", "utf8"), {
    self,
    URL,
    shell: { version: "test", assets: [] },
  });
  const waitUntil = (p) => {
    pending = p;
  };
  listeners.push({ data: { json: () => payload }, waitUntil });
  await pending;
  assert.match(shown.body, /2028-03-11.*2028-03-12/);
  listeners.notificationclick({
    notification: { ...shown, close() {} },
    waitUntil,
  });
  await pending;
  assert.equal(opened, scope + "#" + payload.target);
}

test("schedule query plans compile against offline stubs without scheduling or sending", () => {
  const lab = cluster();
  try {
    const source = readFileSync(
      "supabase/operations/enable_oracle_delivery.sql",
      "utf8",
    );
    const queries = source.split("$job$").filter((_, i) => i % 2 === 1);
    assert.equal(queries.length, 2);
    // Only prepare the two SELECT statements; no cron, HTTP or secrets extensions.
    lab.sql(`create schema vault;create table vault.decrypted_secrets(name text,decrypted_secret text);
 create schema vault_private;create table vault_private.release_watch(enabled boolean,due timestamptz);
 create table vault_private.push_test_deliveries(state text,release_id uuid,next_attempt timestamptz,created_at timestamptz);
 create schema extensions;create function extensions.hmac(text,text,text) returns bytea language sql as $$select null::bytea$$;
 create schema net;create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer)
 returns bigint language sql as $$select null::bigint$$;
 prepare check_tick as ${queries[0]};prepare retry_tick as ${queries[1]};`);
  } finally {
    lab.stop();
  }
});
