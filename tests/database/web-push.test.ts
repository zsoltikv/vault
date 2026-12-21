import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

const db = new PGlite();
const endpoint = "https://fcm.googleapis.com/fcm/send/fixture";
const key = "a".repeat(87);
const request = "10000000-0000-4000-8000-000000000001";
const epoch = async () =>
  (
    await db.query<{ epoch: string }>(
      "select public.vault_push_device('registration_epoch',null)->>'epoch' as epoch",
    )
  ).rows[0]!.epoch;
const device = async (version?: string, target = endpoint) =>
  db.query<{ data: { id: string; state: string } }>(
    "select public.vault_push_device('subscribe',$1,$2,$3,$2,p_epoch => $4) as data",
    [target, key, "a".repeat(22), version ?? (await epoch())],
  );

beforeAll(async () => {
  await db.exec(
    "create schema vault_private; create role anon; create role authenticated; create role service_role;",
  );
  await db.exec(
    await readFile("supabase/migrations/202612210016_web_push.sql", "utf8"),
  );
  await db.exec(
    await readFile(
      "supabase/migrations/202612210017_web_push_control_updates.sql",
      "utf8",
    ),
  );
});
afterAll(() => db.close());
beforeEach(() =>
  db.exec(
    "truncate vault_private.push_devices, vault_private.push_test_deliveries; update vault_private.push_control set last_test_at = null, retry_until = null, last_tick = null",
  ),
);
const disable = () =>
  db.query("select public.vault_push_device('disable',$1)", [endpoint]);
const start = (id: string, token: string) =>
  db.query<{ data: { endpoint: string } | string }>(
    "select public.vault_push_start($1,$2,$3) as data",
    [id, token, key],
  );
const reserve = async (id: string) =>
  (
    await db.query<{ data: { claim: string } | null }>(
      "select public.vault_push_claim($1,$2) as data",
      [key, id],
    )
  ).rows[0]!.data;

it("rolls back the enqueue if the control update affects no rows", async () => {
  const { id } = (await device()).rows[0]!.data;
  await expect(
    db.transaction(async (tx) => {
      await tx.exec(`
        create function vault_private.skip_control_update() returns trigger
        language plpgsql as $$begin return null; end$$;
        create trigger skip_control_update before update on vault_private.push_control
        for each row execute function vault_private.skip_control_update();
      `);
      await tx.query("select public.vault_push_enqueue($1,$2,$3)", [
        id,
        request,
        key,
      ]);
    }),
  ).rejects.toThrow("Expected exactly one Web Push control row");
  expect(
    (await db.query("select id from vault_private.push_test_deliveries")).rows,
  ).toEqual([]);
});

it("isolates device keys, deduplicates claims and revokes queued work", async () => {
  for (const role of ["anon", "authenticated", "service_role"]) {
    await expect(
      db.transaction(async (tx) => {
        await tx.exec("set local role " + role);
        await tx.query("select endpoint from vault_private.push_devices");
      }),
    ).rejects.toThrow("permission denied");
  }
  await expect(
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select public.vault_push_device('status',$1)", [
        endpoint,
      ]);
    }),
  ).rejects.toThrow("permission denied");

  const { id } = (await device()).rows[0]!.data;
  expect((await device()).rows[0]!.data.id).toBe(id);
  const enqueue = () =>
    db.query<{ state: string }>(
      "select public.vault_push_enqueue($1,$2,$3) as state",
      [id, request, key],
    );
  expect((await enqueue()).rows[0]?.state).toBe("queued");
  expect((await enqueue()).rows[0]?.state).toBe("queued");
  const claim = () =>
    db.query<{ data: { claim: string; endpoint: string } | null }>(
      "select public.vault_push_claim($1,$2) as data",
      [key, request],
    );
  const first = (await claim()).rows[0]!.data!;
  expect(first).not.toHaveProperty("endpoint");
  expect((await start(request, first.claim)).rows[0]?.data).toMatchObject({
    endpoint,
  });
  expect((await claim()).rows[0]?.data).toBeNull();

  // Retry-After survives duplicate requests and prevents another outbound claim.
  await db.query("select public.vault_push_finish($1,$2,'retry',60)", [
    request,
    first.claim,
  ]);
  expect((await claim()).rows[0]?.data).toBeNull();
  await db.exec(
    "update vault_private.push_control set retry_until = now() - interval '1 second'; update vault_private.push_test_deliveries set next_attempt = now() - interval '1 second'",
  );
  const retry = (await claim()).rows[0]!.data!;
  expect(retry.claim).not.toBe(first.claim);
  await start(request, retry.claim);
  await db.query("select public.vault_push_finish($1,$2,'accepted')", [
    request,
    first.claim,
  ]);
  expect((await enqueue()).rows[0]?.state).toBe("sending");
  await db.exec(
    "update vault_private.push_test_deliveries set next_attempt = now() - interval '1 second'",
  );
  expect((await enqueue()).rows[0]?.state).toBe("unconfirmed");
  expect((await claim()).rows[0]?.data).toBeNull();

  await db.query("select public.vault_push_device('disable',$1)", [endpoint]);
  expect((await enqueue()).rows[0]?.state).toBe("inactive");
  expect((await claim()).rows[0]?.data).toBeNull();
  const replacement = (await device()).rows[0]!.data.id;
  expect(replacement).not.toBe(id);

  // A retry tick may claim an owner-created test only once, even if it is
  // replayed after that delivery becomes eligible again.
  await db.exec(
    "update vault_private.push_control set last_test_at = null, retry_until = null",
  );
  const secondRequest = "10000000-0000-4000-8000-000000000002";
  await db.query("select public.vault_push_enqueue($1,$2,$3)", [
    replacement,
    secondRequest,
    key,
  ]);
  const { tick } = (
    await db.query<{ tick: string }>(
      "select floor(extract(epoch from clock_timestamp()))::bigint::text as tick",
    )
  ).rows[0]!;
  const claimTick = (epoch: string | number) =>
    db.query<{ data: { claim: string } | null }>(
      "select public.vault_push_claim($1,p_tick => $2) as data",
      [key, epoch],
    );
  const firstTick = (await claimTick(tick)).rows[0]!.data!;
  await start(secondRequest, firstTick.claim);
  await db.query("select public.vault_push_finish($1,$2,'retry',1)", [
    secondRequest,
    firstTick.claim,
  ]);
  await db.exec(
    "update vault_private.push_control set retry_until = null; update vault_private.push_test_deliveries set next_attempt = now()",
  );
  expect((await claimTick(tick)).rows[0]?.data).toBeNull();
  const laterTick = (await claimTick(Number(tick) + 1)).rows[0]!.data!;
  await start(secondRequest, laterTick.claim);
  await db.query("select public.vault_push_finish($1,$2,'gone')", [
    secondRequest,
    laterTick.claim,
  ]);
  expect(
    (await db.query("select id from vault_private.push_devices")).rows,
  ).toEqual([]);
});

it("rejects a start after disable, even if the same endpoint was re-enabled", async () => {
  const { id } = (await device()).rows[0]!.data;
  await db.query("select public.vault_push_enqueue($1,$2,$3)", [
    id,
    request,
    key,
  ]);
  const reserved = (await reserve(request))!;
  await disable();
  expect((await device()).rows[0]!.data.id).not.toBe(id);
  expect((await start(request, reserved.claim)).rows[0]?.data).toBe("inactive");
  expect(await reserve(request)).toBeNull();
});

it("fences stale registration across tabs and accepts a fresh explicit registration", async () => {
  const old = await epoch();
  await device(old);
  await disable();
  expect((await device(old)).rows[0]?.data).toEqual({ state: "stale" });
  expect(
    (await db.query("select id from vault_private.push_devices")).rows,
  ).toEqual([]);
  expect((await device()).rows[0]?.data.state).toBe("active");
  expect((await device(old)).rows[0]?.data).toEqual({ state: "stale" });
});

it.each(["retry", "unconfirmed"])(
  "keeps cooldown after revocation without requeuing a %s outcome",
  async (result) => {
    const { id } = (await device()).rows[0]!.data;
    await db.query("select public.vault_push_enqueue($1,$2,$3)", [
      id,
      request,
      key,
    ]);
    const { claim } = (await reserve(request))!;
    await start(request, claim);
    await disable();
    await db.query("select public.vault_push_finish($1,$2,$3,120)", [
      request,
      claim,
      result,
    ]);
    expect(
      (
        await db.query(
          "select state, device_id from vault_private.push_test_deliveries where id = $1",
          [request],
        )
      ).rows,
    ).toEqual([{ state: "failed", device_id: null }]);
    expect(
      (
        await db.query(
          "select retry_until > now() as cooling from vault_private.push_control",
        )
      ).rows,
    ).toEqual([{ cooling: true }]);
    const second = (await device(undefined, endpoint + "-second")).rows[0]!
      .data;
    const secondRequest = "10000000-0000-4000-8000-000000000003";
    await db.exec("update vault_private.push_control set last_test_at = null");
    await db.query("select public.vault_push_enqueue($1,$2,$3)", [
      second.id,
      secondRequest,
      key,
    ]);
    expect(await reserve(secondRequest)).toBeNull();
  },
);

it("never reclaims an unconfirmed 503 delivery even after its cooldown", async () => {
  const { id } = (await device()).rows[0]!.data;
  await db.query("select public.vault_push_enqueue($1,$2,$3)", [
    id,
    request,
    key,
  ]);
  const { claim } = (await reserve(request))!;
  await start(request, claim);
  await db.query("select public.vault_push_finish($1,$2,'unconfirmed',60)", [
    request,
    claim,
  ]);
  await db.exec(
    "update vault_private.push_control set retry_until = now() - interval '1 second'",
  );
  expect(await reserve(request)).toBeNull();
  expect(
    (await db.query("select state from vault_private.push_test_deliveries"))
      .rows,
  ).toEqual([{ state: "unconfirmed" }]);
});
