import { waitForOpening } from "./opening";
import { readFile } from "node:fs/promises";
import {
  expect,
  test,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";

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
    else if (path.endsWith("/functions/v1/vault-push")) body = { key: null };
    else if (
      ["/rest/v1/steam_library", "/rest/v1/steam_achievement_summary"].includes(
        path,
      ) &&
      [
        "app_id",
        "app_id,attempted_at,definitions_at,progress_at,availability",
      ].includes(
        new URL(route.request().url()).searchParams.get("select") ?? "",
      )
    )
      return route.fulfill({ json: [] });
    else throw new Error("Unexpected fixture request: " + path);
    return route.fulfill({ status, json: body });
  });
  return () => reads;
}

test("owner can enable, send a test and disable push on this device", ({
  page,
  context,
}, info) => exercisePush(page, context, info, false));

test("a delayed push registration from another tab cannot undo disable", ({
  page,
  context,
}, info) => exercisePush(page, context, info, true));

async function exercisePush(
  page: Page,
  context: BrowserContext,
  info: TestInfo,
  multiTab: boolean,
) {
  await providerFixture(context, true);
  const key = Buffer.from([4, ...new Uint8Array(64)]).toString("base64url");
  const endpoint = "https://fcm.googleapis.com/fcm/send/fixture";
  const device = "10000000-0000-4000-8000-000000000001";
  const actions: string[] = [];
  let enabled = false;
  let epoch = "10000000-0000-4000-8000-000000000010";
  let holdNext = false;
  let markHeld = () => {};
  let allowRegistration = () => {};
  const held = new Promise<void>((resolve) => {
    markHeld = resolve;
  });
  const resume = new Promise<void>((resolve) => {
    allowRegistration = resolve;
  });
  await context.route(
    "https://fixture.supabase.co/functions/v1/vault-push",
    async (route) => {
      const body = route.request().postDataJSON();
      actions.push(body.action);
      if (body.action === "config")
        return route.fulfill({ json: { key, epoch } });
      if (body.action === "status")
        return route.fulfill({
          json: enabled
            ? { state: "active", id: device, key }
            : { state: "inactive" },
        });
      if (body.action === "subscribe") {
        expect(body).toMatchObject({ endpoint, key, expires: null });
        if (holdNext) {
          holdNext = false;
          markHeld();
          await resume;
        }
        if (body.epoch !== epoch)
          return route.fulfill({ json: { state: "stale" } });
        enabled = true;
        return route.fulfill({ json: { state: "active", id: device, key } });
      }
      if (body.action === "test") {
        expect(enabled).toBe(true);
        expect(body).toEqual({
          action: "test",
          device,
          id: expect.any(String),
        });
        return route.fulfill({ json: { state: "accepted" } });
      }
      expect(body).toEqual({ action: "disable", endpoint });
      enabled = false;
      epoch = "10000000-0000-4000-8000-000000000011";
      return route.fulfill({ json: { state: "inactive" } });
    },
  );
  // Only this test replaces the browser push APIs. The actual worker's
  // handlers are exercised separately; this cannot certify real delivery.
  await context.addInitScript(
    ({ endpoint }) => {
      Object.defineProperty(AbortSignal, "any", { value: undefined });
      let subscription: object | null = null;
      let permission = "default";
      const registration = {
        active: {
          postMessage: (_: string, [port]: MessagePort[]) =>
            port?.postMessage(1),
        },
        pushManager: {
          getSubscription: async () => subscription,
          subscribe: async ({
            applicationServerKey,
          }: PushSubscriptionOptionsInit) => {
            permission = "granted";
            subscription = {
              endpoint,
              expirationTime: null,
              options: { applicationServerKey },
              toJSON: () => ({ keys: { p256dh: "fixture", auth: "fixture" } }),
              unsubscribe: async () => {
                subscription = null;
                return true;
              },
            };
            return subscription;
          },
        },
      };
      const serviceWorker = Object.assign(new EventTarget(), {
        ready: Promise.resolve(registration),
        register: async () => registration,
      });
      Object.defineProperty(navigator, "standalone", { value: true });
      Object.defineProperty(navigator, "serviceWorker", {
        value: serviceWorker,
      });
      Object.defineProperty(window, "PushManager", { value: {} });
      Object.defineProperty(window, "Notification", {
        value: {
          get permission() {
            return permission;
          },
        },
      });
    },
    { endpoint },
  );
  await login(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const notifications = page.getByRole("region", { name: "Notifications" });
  const enable = notifications.getByRole("button", {
    name: "Enable on this device",
  });
  await expect(enable).toBeEnabled();
  expect(actions).toEqual(["config"]);
  await enable.click();
  await expect(
    notifications.getByText("Enabled on this device.", { exact: true }),
  ).toBeVisible();
  await notifications
    .getByRole("button", { name: "Send test notification" })
    .click();
  await expect(
    notifications.getByText("Accepted by the push service.", { exact: false }),
  ).toBeVisible();
  await notifications.screenshot({
    path: info.outputPath("push-settings.png"),
    animations: "disabled",
  });
  if (multiTab) {
    const other = await context.newPage();
    await other.goto(base + "#settings");
    await waitForOpening(other);
    const otherSettings = other.getByRole("region", { name: "Notifications" });
    const otherEnable = otherSettings.getByRole("button", {
      name: "Enable on this device",
    });
    await expect(otherEnable).toBeEnabled();
    holdNext = true;
    await otherEnable.click();
    await held;
    try {
      await notifications
        .getByRole("button", { name: "Disable on this device" })
        .click();
      await expect(enable).toBeEnabled();
    } finally {
      allowRegistration();
    }
    await expect(
      otherSettings.getByText("A subscription was disabled", { exact: false }),
    ).toBeVisible();
    await expect(otherEnable).toBeEnabled();
    expect(enabled).toBe(false);
    await otherEnable.click();
    await expect(
      otherSettings.getByText("Enabled on this device.", { exact: true }),
    ).toBeVisible();
    expect(enabled).toBe(true);
    return;
  }
  await notifications
    .getByRole("button", { name: "Disable on this device" })
    .click();
  await expect(enable).toBeEnabled();
  expect(
    actions.filter((action) =>
      ["subscribe", "test", "disable"].includes(action),
    ),
  ).toEqual(["subscribe", "test", "disable"]);
}
async function login(page: Page) {
  await page.goto(base);
  await waitForOpening(page);
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await page.waitForURL("https://fixture.supabase.co/auth/v1/authorize**");
  expect(new URL(page.url()).searchParams.get("redirect_to")).toBe(base);
  await page.goto(base + "?code=fixture-code");
  await waitForOpening(page);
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
  const savedTitle = page
    .locator(".media-grid")
    .getByRole("button", { name: /Synthetic archive title/ });
  await page.getByRole("link", { name: "Movies", exact: true }).click();
  await expect(savedTitle).toBeVisible();
  await page.reload();
  await expect(savedTitle).toBeVisible();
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
  await page.getByRole("link", { name: "Movies", exact: true }).click();
  await expect(savedTitle).toBeVisible();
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
  await waitForOpening(page);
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
  await page.getByRole("link", { name: "Movies", exact: true }).click();
  await expect(
    page
      .locator(".media-grid")
      .getByRole("button", { name: /Synthetic archive title/ }),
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
test("archive navigation, filters, keyboard detail and search", async ({
  page,
  context,
}, info) => {
  await providerFixture(context, true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page);
  await expect(
    page.getByRole("heading", { name: "Recently added" }),
  ).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("dashboard.png"),
    fullPage: true,
  });
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Movies" })
    .click();
  await page
    .getByRole("combobox", { name: "Filter by status" })
    .selectOption("Watchlist");
  await expect(page.getByText("No titles in this view.")).toBeVisible();
  await page
    .getByRole("combobox", { name: "Filter by status" })
    .selectOption("Watched");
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
  await page.getByRole("searchbox", { name: "Search titles" }).fill("missing");
  await expect(page.getByText("No matching titles.")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 820, height: 1180 });
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Games" })
    .click();
  await expect(
    page.getByText("No games in Xbox / PlayStation yet."),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath("games-tablet.png") });
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Digital memories.", exact: true }),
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
    page.locator(".queue-watching").getByText("No titles in this queue."),
  ).toBeVisible();
  await expect(page.locator(".metrics b")).toHaveText(["0", "0", "0", "0"]);
  await expect(page.locator(".metrics a")).toHaveText([
    "0 Movies",
    "0 TV Shows",
    "0 Steam Games",
    "0 Perfect Games",
  ]);
});

test("Memory Core responds to pointer or touch and suspends behind search", async ({
  page,
  context,
  browserName,
}) => {
  await page.setViewportSize(
    browserName === "webkit"
      ? { width: 390, height: 844 }
      : { width: 1440, height: 900 },
  );
  await providerFixture(context, true);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await login(page);
  const surface = page.locator('[data-core-variant="overview"] .core-surface');
  const canvas = surface.locator(".core-live");
  await expect(surface).toHaveAttribute("data-renderer", "live");
  if (browserName === "webkit") {
    const before = Number(await canvas.getAttribute("data-frames"));
    await page.waitForTimeout(1750);
    const draws = Number(await canvas.getAttribute("data-frames")) - before;
    expect(draws).toBeGreaterThan(0);
    expect(draws).toBeLessThanOrEqual(44);
    const buffer = await canvas.evaluate((el: HTMLCanvasElement) => [
      el.width,
      el.height,
    ]);
    console.log(
      "WebKit 390 × 844 Overview / 1.75 s:",
      draws,
      "draws; backing buffer",
      buffer,
    );
  }
  const gesture = () =>
    canvas.evaluate((el: HTMLCanvasElement) => {
      const gl = el.getContext("webgl")!;
      const program = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram;
      return Array.from(
        gl.getUniform(
          program,
          gl.getUniformLocation(program, "gesture")!,
        ) as Float32Array,
      );
    });
  const bounds = (await surface.boundingBox())!;
  const point = {
    clientX: bounds.x + bounds.width * 0.8,
    clientY: bounds.y + bounds.height * 0.7,
  };
  await surface.dispatchEvent("pointermove", {
    ...point,
    pointerType: browserName === "webkit" ? "touch" : "mouse",
  });
  await expect.poll(async () => (await gesture())[0]).toBeGreaterThan(0.1);
  await surface.dispatchEvent("pointercancel");
  await expect
    .poll(async () => Math.abs((await gesture())[0]!))
    .toBeLessThan(0.05);
  await page.getByRole("button", { name: "Search collection" }).click();
  await expect(surface).toHaveAttribute("data-renderer", "still");
  const suspendedAt = Number(await canvas.getAttribute("data-frames"));
  await page.waitForTimeout(250);
  expect(Number(await canvas.getAttribute("data-frames"))).toBe(suspendedAt);
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(surface).toHaveAttribute("data-renderer", "live");
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-frames")))
    .toBeGreaterThan(suspendedAt);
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
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "TV Shows" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Continuing stories." }),
  ).toBeVisible();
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
    "Overview",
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
  await expect(
    page.getByRole("searchbox", { name: "Search titles" }),
  ).toBeFocused();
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
  const captureBackup = async (label: string) => {
    if (process.env.VAULT_11F_CAPTURE !== "after") return;
    const sizes =
      browserName === "webkit"
        ? [
            [390, 844],
            [430, 932],
          ]
        : [
            [1440, 900],
            [1920, 1080],
          ];
    for (const [width, height] of sizes as [number, number][]) {
      await page.setViewportSize({ width, height });
      await section.screenshot({
        path: `test-results/phase-11f-after/${width}x${height}/${label}.png`,
        scale: "css",
      });
    }
  };
  await expect(
    section.getByRole("link", { name: "Download JSON" }),
  ).toBeVisible();
  await captureBackup("backup-export");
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
  await captureBackup("backup-preview");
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

for (const mode of ["slow", "skip", "activate", "reduce", "timeout"] as const) {
  test(`opening respects archive readiness: ${mode}`, async ({
    page,
    context,
  }) => {
    await providerFixture(context, true);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await login(page);
    await expect(page.getByRole("main")).toBeVisible();
    await page.emulateMedia({
      reducedMotion: mode === "reduce" ? "reduce" : "no-preference",
    });
    const now = Date.now();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now + 2000);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await context.route(
      "**/rest/v1/collection_entries?*",
      async (route) => {
        await gate;
        await route.fallback();
      },
      { times: 1 },
    );
    const read = page.waitForRequest("**/rest/v1/collection_entries?*");
    await page.goto("about:blank");
    await page.goto(base);
    await read;
    const opening = page.locator(".opening");
    await expect(opening).toHaveAttribute("data-cut", "full");
    await page.clock.fastForward(350);
    await expect(opening.locator(".opening-mark")).toBeVisible();
    if (mode === "activate") {
      if (test.info().project.use.hasTouch)
        await page.touchscreen.tap(155, 260);
      else {
        await page.keyboard.press("Tab");
        await page.keyboard.press("Enter");
      }
    } else if (mode === "skip") {
      await page.keyboard.press("Escape");
    }
    await expect(opening).toHaveAttribute("data-phase", "playing");
    await page.clock.fastForward(4010);
    await expect(opening).toHaveAttribute("data-phase", "settled");
    await expect(opening.locator(".opening-type")).toBeVisible();
    await expect(opening.locator("[stroke-dasharray]")).toHaveCount(0);
    await expect(opening.locator("canvas,button")).toHaveCount(0);
    await expect(opening.getByRole("status")).toHaveClass("sr-only");
    await expect(page.getByRole("main")).toHaveCount(0);
    if (mode === "timeout") {
      await page.clock.fastForward(30_000);
    } else {
      await page.clock.fastForward(4000);
      await expect(opening).toHaveAttribute("data-frame", "259");
      release();
    }
    await expect(opening).toHaveAttribute("data-phase", "leaving");
    await page.clock.fastForward(140);
    await expect(opening).toHaveCount(0);
    if (mode === "timeout") {
      await expect(page.getByRole("alert")).toContainText(
        "could not be loaded",
      );
      await page.getByRole("button", { name: "Try again" }).click();
      release();
    }
    await expect(page.getByRole("main")).toBeFocused();
    await page.getByRole("link", { name: "Movies", exact: true }).click();
    await expect(
      page.getByRole("button", { name: /Synthetic archive title/ }),
    ).toBeVisible();
    await expect(opening).toHaveCount(0);
  });
}
