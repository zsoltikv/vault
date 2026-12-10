import { readFile } from "node:fs/promises";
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
  archiveUnavailable = () => false,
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
      if (archiveUnavailable())
        return route.fulfill({ status: 502, json: { message: "Unavailable" } });
      body = [
        {
          id: "fixture",
          kind: "movie",
          title: "Synthetic archive title",
          status: "Watched",
          added_at: "2000-01-01T00:00:00Z",
        },
      ];
    } else if (
      path.endsWith("/logout") ||
      path.endsWith("/external_identifiers") ||
      path.endsWith("/tmdb_metadata")
    )
      body = path.endsWith("/logout") ? {} : [];
    else if (path.endsWith("/functions/v1/igdb"))
      body = { page: 1, hasMore: false, results: [] };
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
  browserName,
}) => {
  const reads = await providerFixture(context, true);
  if (browserName === "chromium") {
    await page.goto(base);
    await expect
      .poll(() =>
        page.evaluate(() => navigator.serviceWorker.controller?.scriptURL),
      )
      .toBe(base + "sw.js");
  }
  await login(page);
  await expect(page).toHaveURL(base);
  await expect(page.getByText("Synthetic archive title")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Synthetic archive title")).toBeVisible();
  const cached = await page.evaluate(async () =>
    (
      await Promise.all(
        (await caches.keys()).map(async (name) =>
          (await (await caches.open(name)).keys()).map(
            (request) => request.url,
          ),
        ),
      )
    ).flat(),
  );
  if (browserName === "chromium") expect(cached.length).toBeGreaterThan(0);
  for (const url of cached)
    expect(url).toMatch(/\/vault\/assets\/[\w-]+\.(js|css)$/);
  await page.evaluate(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await Promise.all((await caches.keys()).map((name) => caches.delete(name)));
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
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("button", { name: "Continue with GitHub" }),
  ).toBeVisible();
});

test("OAuth cancellation and archive connectivity failure can recover without a stored archive", async ({
  page,
  context,
}) => {
  let unavailable = true;
  await providerFixture(context, true, false, () => unavailable);
  await page.goto(base + "?error=access_denied");
  await expect(page.getByRole("alert")).toContainText(
    "account request did not finish",
  );
  await expect(page).toHaveURL(base);
  await login(page);
  await expect(page.getByRole("alert")).toContainText(
    "archive could not be loaded",
  );
  await expect(page.getByText("Synthetic archive title")).toHaveCount(0);
  unavailable = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Synthetic archive title")).toBeVisible();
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
test("archive navigation, filters, keyboard detail and search", async ({
  page,
  context,
}, info) => {
  await providerFixture(context, true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page);
  await expect(
    page.getByRole("heading", { name: "Recently added" }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("dashboard.png"),
    fullPage: true,
  });
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Movies" })
    .click();
  await page.getByRole("button", { name: "Watchlist", exact: true }).click();
  await expect(page.getByText("No titles in this view.")).toBeVisible();
  await page.getByRole("button", { name: "Watched", exact: true }).click();
  const card = page.getByRole("button", { name: /Synthetic archive title/ });
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  const dialog = page.getByRole("dialog");
  const box = (await dialog.boundingBox())!;
  // Padding is part of the dialog, not the backdrop.
  const point = { x: box.x + 5, y: box.y + 5 };
  if (info.project.name === "iphone")
    await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toBeFocused();
  await page
    .getByRole("button", { name: "Search collection", exact: true })
    .click();
  await page.getByRole("searchbox").fill("missing");
  await expect(page.getByText("No matching titles.")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 820, height: 1180 });
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Games" })
    .click();
  await expect(page.getByText("No games in My Collection yet.")).toBeVisible();
  await page.screenshot({ path: info.outputPath("games-tablet.png") });
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Games", exact: true }),
  ).toBeVisible();
  expect(
    await page
      .locator("article")
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");
  for (const [width, height] of [
    [820, 1180],
    [667, 375],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(
    page.getByRole("heading", { name: "About & Credits" }),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath("settings-desktop.png") });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.screenshot({ path: info.outputPath("settings-phone.png") });
});
test("empty archive shows real zeros, not invented titles", async ({
  page,
  context,
}) => {
  await providerFixture(context, true);
  await context.route("**/rest/v1/collection_entries?**", (route) =>
    route.fulfill({ json: [] }),
  );
  await login(page);
  await expect(
    page.getByText("Your archive is empty. Saved titles will appear here."),
  ).toBeVisible();
  await expect(page.locator(".metrics b")).toHaveText(["0", "0", "0"]);
  await expect(page.locator(".metrics a")).toHaveText([
    "0 Movies",
    "0 TV Shows",
    "0 Games",
  ]);
});

test("desktop Image Gateway animates in bounded bursts and suspends over dialogs", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== "desktop");
  await providerFixture(context, true);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await login(page);

  const supported = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl"));
  });
  test.skip(!supported, "WebGL is unavailable in this browser.");

  const canvas = page.locator(".image-gateway canvas");
  await expect(canvas).toHaveAttribute("data-ready", "", { timeout: 5000 });
  await expect(canvas).toHaveAttribute("data-ambient", "complete", {
    timeout: 6000,
  });

  await page.mouse.move(300, 240);
  await expect
    .poll(() =>
      page
        .locator(".gateway-stage")
        .evaluate((element) =>
          Math.abs(
            parseFloat(
              getComputedStyle(element).getPropertyValue("--gateway-far-x"),
            ),
          ),
        ),
    )
    .toBeGreaterThan(0.5);

  await page.mouse.move(10, 10);
  await page.waitForTimeout(600);
  const idleStart = Number(await canvas.getAttribute("data-draw-count"));
  await page.waitForTimeout(250);
  const idleEnd = Number(await canvas.getAttribute("data-draw-count"));
  expect(idleEnd).toBe(idleStart);

  await page.getByRole("button", { name: "Search collection" }).click();
  await expect(canvas).toHaveAttribute("data-suspended", "");
  const suspendedAt = Number(await canvas.getAttribute("data-draw-count"));
  await page.waitForTimeout(250);
  expect(Number(await canvas.getAttribute("data-draw-count"))).toBe(
    suspendedAt,
  );
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(canvas).not.toHaveAttribute("data-suspended");
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-draw-count")))
    .toBeGreaterThan(suspendedAt);
  await expect(canvas).not.toHaveAttribute("data-ambient", "complete", {
    timeout: 12_000,
  });
});

test("mobile-sized Gateway responds to scroll and touch without WebGL", async ({
  page,
  context,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await providerFixture(context, true);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await login(page);

  const gateway = page.locator(".image-gateway");
  await expect(gateway.locator("picture.gateway-near img")).toBeVisible();
  await expect(gateway.locator("canvas")).toHaveCount(0);
  const offset = (axis: "x" | "y", layer = "near") =>
    gateway.evaluate(
      (element, name) => getComputedStyle(element).getPropertyValue(name),
      `--gateway-${layer}-${axis}`,
    );
  await expect.poll(() => offset("y")).not.toBe("");
  const before = await offset("y");
  await page.screenshot({ path: info.outputPath("gateway-mobile-before.png") });
  await page.evaluate(() => window.scrollTo(0, 180));
  await expect.poll(() => offset("y")).not.toBe(before);
  const stage = page.locator(".gateway-stage");
  const bounds = await stage.boundingBox();
  if (!bounds) throw new Error("Gateway stage is not visible.");
  await stage.dispatchEvent("pointermove", {
    pointerType: "touch",
    clientX: bounds.x + bounds.width,
    clientY: bounds.y + bounds.height,
  });
  await expect.poll(() => offset("x")).toBe("8px");
  await expect.poll(() => offset("x", "far")).toBe("-5px");
  await page.screenshot({ path: info.outputPath("gateway-mobile-touch.png") });
  await stage.dispatchEvent("pointercancel", { pointerType: "touch" });
  await expect.poll(() => offset("x")).toBe("0px");

  await page.getByRole("button", { name: "Search collection" }).click();
  await expect(gateway).toHaveAttribute("data-motion-suspended", "");
  await expect.poll(() => offset("y")).toBe("");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(gateway).not.toHaveAttribute("data-motion-suspended");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => offset("y")).toBe("");
});

test("TV detail displays stored season-level progress", async ({
  page,
  context,
}) => {
  await providerFixture(context, true);
  await context.route("**/rest/v1/collection_entries?**", (route) =>
    route.fulfill({
      json: [
        {
          id: "fixture-tv",
          kind: "tv",
          title: "Test series",
          status: "Watching",
        },
      ],
    }),
  );
  await context.route("**/rest/v1/season_progress?**", (route) =>
    route.fulfill({
      json: [{ entry_id: "fixture-tv", season_number: 2, watched: true }],
    }),
  );
  await login(page);
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "TV Shows" })
    .click();
  await expect(page.getByRole("heading", { name: "TV Shows" })).toBeVisible();
  await page.getByRole("button", { name: "Test series Watching" }).click();
  await expect(page.getByText("Season 2 · Watched")).toBeVisible();
});

test("editorial navigation preserves focus, active route and browser history", async ({
  page,
  context,
}, info) => {
  await providerFixture(context, true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  const nav = page.getByRole("navigation", { name: "Archive" });
  const links = nav.getByRole("link");
  await expect(links).toHaveText([
    "Dashboard",
    "Movies",
    "TV Shows",
    "Games",
    "Settings",
  ]);
  await expect(nav).toHaveCSS("position", "static");
  const movies = nav.getByRole("link", { name: "Movies" });
  await movies.focus();
  await page.keyboard.press("Enter");
  await expect(movies).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("main")).toBeFocused();
  await page.setViewportSize({ width: 375, height: 667 });
  await expect(nav).toHaveCSS("position", "fixed");
  for (const link of await links.all()) {
    expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  await nav.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(
    page.getByText("TMDB and IGDB catalogs are connected."),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath("settings-375x667.png") });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: info.outputPath("settings-1440x900.png") });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goBack();
  await expect(movies).toHaveAttribute("aria-current", "page");
  await page.goBack();
  const search = page.getByRole("button", { name: "Search collection" });
  await expect(search).toHaveCount(1);
  await search.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("searchbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
});

test("downloads a private backup and confirms a validated restore in Settings", async ({
  page,
  context,
  browserName,
}, info) => {
  const reads = await providerFixture(context, true);
  const document = {
    format: "vault-archive",
    version: 1,
    exported_at: "2026-01-02T03:04:05Z",
    entries: [],
    identifiers: [],
    seasons: [],
    tmdb: [],
    tmdb_seasons: [],
    igdb: [],
    ownership: [],
    steam_statuses: [{ app_id: 42, status: "Playing" }],
  };
  const blank = { add: 0, match: 0, keep: 0, update: 0 };
  const preview = {
    revision: "fixture-revision",
    blocked: 0,
    missingSteamAppIds: [],
    counts: {
      entries: blank,
      identifiers: blank,
      seasons: blank,
      tmdb: blank,
      tmdb_seasons: blank,
      igdb: blank,
      ownership: blank,
      steam_statuses: { ...blank, update: 1 },
    },
  };
  let applied = 0;
  let previewed = 0;
  await context.route(
    "https://fixture.supabase.co/rest/v1/rpc/*vault_*",
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("export_vault_backup"))
        return route.fulfill({ json: document });
      if (path.endsWith("preview_vault_restore")) {
        expect(route.request().postDataJSON()).toEqual({ p_backup: document });
        previewed++;
        return route.fulfill({
          json:
            previewed === 1
              ? {
                  ...preview,
                  counts: { ...preview.counts, steam_statuses: blank },
                  missingSteamAppIds: [42],
                }
              : preview,
        });
      }
      if (path.endsWith("apply_vault_restore")) {
        expect(route.request().postDataJSON()).toEqual({
          p_backup: document,
          p_revision: preview.revision,
        });
        applied++;
        return route.fulfill({ json: preview });
      }
      return route.fallback();
    },
  );
  await login(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  if (browserName === "chromium") {
    await expect
      .poll(() =>
        page.evaluate(() => navigator.serviceWorker.controller?.scriptURL),
      )
      .toBe(base + "sw.js");
  }
  const section = page.getByRole("region", { name: "Backup & Restore" });
  await expect(section.getByText(/not encrypted/)).toBeVisible();
  await section.getByRole("button", { name: "Export backup" }).click();
  const downloadEvent = page.waitForEvent("download");
  await section.getByRole("link", { name: "Download JSON" }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe(
    "vault-backup-2026-01-02T03-04-05Z.json",
  );
  const file = (await download.path())!;
  expect(JSON.parse(await readFile(file, "utf8"))).toEqual(document);

  const input = section.getByLabel("Choose a VAULT JSON backup");
  await input.setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from("{"),
  });
  await expect(section.getByRole("alert")).toContainText(
    "not valid UTF-8 JSON",
  );
  expect(previewed).toBe(0);
  await input.setInputFiles(file);
  await expect(
    section.getByRole("heading", { name: "Restore preview" }),
  ).toBeVisible();
  await expect(section.getByRole("alert")).toContainText(
    "Steam AppIDs before restoring: 42",
  );
  await expect(
    section.getByRole("button", { name: "Confirm restore" }),
  ).toBeDisabled();
  await section.getByRole("button", { name: "Cancel" }).click();
  await expect(input).toBeFocused();
  expect(applied).toBe(0);
  await input.setInputFiles(file);
  await expect(
    section.getByRole("listitem").filter({ hasText: "Steam statuses:" }),
  ).toContainText("1 to update");
  await page.screenshot({
    path: info.outputPath("backup-preview.png"),
    fullPage: true,
  });
  const previous = reads();
  await section.getByRole("button", { name: "Confirm restore" }).click();
  await expect(section.getByRole("status")).toContainText(
    "Restored Steam statuses: 1",
  );
  expect(applied).toBe(1);
  await expect.poll(reads).toBeGreaterThan(previous);

  const stored = await page.evaluate(async () =>
    (
      await Promise.all(
        (await caches.keys()).map(async (name) =>
          (await (await caches.open(name)).keys()).map(
            (request) => request.url,
          ),
        ),
      )
    ).flat(),
  );
  if (browserName === "chromium") expect(stored.length).toBeGreaterThan(0);
  for (const url of stored)
    expect(url).toMatch(/\/vault\/assets\/[\w-]+\.(js|css)$/);
});
