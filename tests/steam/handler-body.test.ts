import { expect, it, vi } from "vitest";
import { createHandler } from "../../supabase/functions/steam/handler";

const operations = ["sync", "sync-achievements", "sync-stats"];

function fixture() {
  const upstream = vi.fn<typeof fetch>(async () => {
    throw new Error("Unexpected upstream request");
  });

  const handler = createHandler({
    authorize: async () => 200,
    credentials: () => ({}),
    fetch: upstream,
  });

  return { handler, upstream };
}

it.each(operations)(
  "accepts bodyless and empty-stream requests for %s",
  async (op) => {
    const { handler, upstream } = fixture();
    const url = "https://fixture.invalid/steam?op=" + op;
    const headers = { authorization: "Bearer synthetic-owner" };

    const bodyless = new Request(url, {
      method: "POST",
      headers,
    });

    const empty = new Request(url, {
      method: "POST",
      headers,
      body: "",
    });

    expect(bodyless.body).toBeNull();
    expect(empty.body).not.toBeNull();

    for (const request of [bodyless, empty]) {
      const response = await handler(request);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        error: "Steam synchronization unavailable",
      });
    }

    expect(upstream).not.toHaveBeenCalled();
  },
);

it.each(operations)("rejects nonempty request bodies for %s", async (op) => {
  const { handler, upstream } = fixture();

  const response = await handler(
    new Request("https://fixture.invalid/steam?op=" + op, {
      method: "POST",
      headers: { authorization: "Bearer synthetic-owner" },
      body: "{}",
    }),
  );

  expect(response.status).toBe(405);
  expect(upstream).not.toHaveBeenCalled();
});
