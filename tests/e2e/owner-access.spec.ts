import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const base = "http://127.0.0.1:4174/vault/";
const user = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "github" },
  user_metadata: {},
  created_at: "2000-01-01T00:00:00Z",
};
async function providerFixture(
  context: BrowserContext,
  authorized: boolean,
  expired = false,
) {
  const claims = {
    sub: user.id,
    role: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
  const token =
    [{ alg: "HS256", typ: "JWT" }, claims]
      .map((x) => Buffer.from(JSON.stringify(x)).toString("base64url"))
      .join(".") + ".ZmFrZQ";
  let reads = 0;
  await context.route("https://fixture.supabase.co/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/authorize"))
      return route.fulfill({ contentType: "text/html", body: "Test provider" });
    let body: unknown;
    let status = 200;
    if (path.endsWith("/token"))
      body = {
        access_token: token,
        refresh_token: "fixture-only",
        expires_in: 3600,
        token_type: "bearer",
        user,
      };
    else if (path.endsWith("/user")) body = user;
    else if (path.endsWith("/is_vault_owner")) {
      body = authorized;
      if (expired) {
        status = 401;
        body = { message: "expired" };
      }
    } else if (path.endsWith("/collection_entries")) {
      reads++;
      body = [{ title: "Synthetic archive title" }];
    } else if (path.endsWith("/logout")) body = {};
    else throw new Error("Unexpected fixture request: " + path);
    return route.fulfill({ status, json: body });
  });
  return () => reads;
}
async function login(page: Page) {
  await page.goto(base);
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await page.waitForURL("https://fixture.supabase.co/auth/v1/authorize**");
  expect(new URL(page.url()).searchParams.get("redirect_to")).toBe(base);
  await page.goto(base + "?code=fixture-code");
}
test("owner restoration reads from the server after reload and fresh login after deletion (mock transport)", async ({
  page,
  context,
}) => {
  const reads = await providerFixture(context, true);
  await login(page);
  await expect(page.getByText("Synthetic archive title")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Synthetic archive title")).toBeVisible();
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await context.clearCookies();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Continue with GitHub" }),
  ).toBeVisible();
  await expect(page.getByText("Synthetic archive title")).toHaveCount(0);
  await login(page);
  await expect(page.getByText("Synthetic archive title")).toBeVisible();
  expect(reads()).toBeGreaterThanOrEqual(3);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("button", { name: "Continue with GitHub" }),
  ).toBeVisible();
});
for (const expired of [false, true]) {
  test(
    expired
      ? "expired server session reveals no titles"
      : "different account cannot open the archive",
    async ({ page, context }) => {
      const reads = await providerFixture(context, false, expired);
      await login(page);
      await expect(
        page.getByText(
          expired
            ? "Your session has expired. Sign in again."
            : "This account does not have access to VAULT.",
        ),
      ).toBeVisible();
      expect(reads()).toBe(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    },
  );
}
