import { expect, test } from "@playwright/test";
import type { Page, TestInfo } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

function nav(page: Page, name: string) {
  return page
    .getByRole("navigation", { name: "Archive", exact: true })
    .getByRole("link", { name, exact: true });
}

async function shot(page: Page, info: TestInfo, name: string) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width);
  if (!process.env["MEMORY_CORE_CAPTURE"]) return;
  if (info.project.name.startsWith("desktop")) await page.mouse.move(1, 1);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .map((animation) => animation.finished.catch(() => undefined)),
    );
    const surface =
      document.querySelector("dialog[open]:last-of-type") ?? document;
    await Promise.all(
      Array.from(
        surface.querySelectorAll<HTMLImageElement>('img[loading="eager"]'),
      ).map((image) => image.decode()),
    );
  });
  await page.screenshot({
    path: resolve(
      "test-results/memory-core-11d2-screenshots",
      info.project.name,
      `${name}.png`,
    ),
    animations: "disabled",
    scale: "css",
  });
}

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in with GitHub" }).click();
  await expect(
    page.getByRole("heading", { name: "Everything leaves a trace." }),
  ).toBeVisible();
}

async function waitForSculpture(page: Page, requireWebGL: boolean) {
  const core = page.locator(".core-surface");
  await expect
    .poll(() =>
      page
        .locator(".core-print")
        .evaluate((canvas: HTMLCanvasElement) => canvas.width),
    )
    .toBeGreaterThan(300);
  if (requireWebGL) await expect(core).toHaveAttribute("data-renderer", "live");
  if ((await core.getAttribute("data-renderer")) === "live") {
    await expect
      .poll(async () =>
        Number(await page.locator(".core-live").getAttribute("data-frames")),
      )
      .toBeGreaterThan(31);
  }
}

test.beforeEach(async ({ page, context }) => {
  const unexpected: string[] = [];
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === "http://127.0.0.1:4174") return route.continue();
    unexpected.push(url.origin);
    return route.abort();
  });
  page.on("pageerror", (error) => unexpected.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") unexpected.push(message.text());
  });
  page.on("websocket", (socket) => unexpected.push(socket.url()));
  test.info().annotations.push({
    type: "network",
    description: "Only the isolated local origin is allowed",
  });
  // Keep the list live for the duration of this test.
  pageErrors.set(page, unexpected);
});

const pageErrors = new WeakMap<Page, string[]>();

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
  expect(
    await page.evaluate(
      async () =>
        (await navigator.serviceWorker?.getRegistrations())?.length ?? 0,
    ),
  ).toBe(0);
});

test("origin, overview, global search, keyboard dismissal and browser back", async ({
  page,
}, info) => {
  await page.goto("/");
  const desktop = info.project.name.startsWith("desktop");
  await waitForSculpture(page, desktop);
  await expect(page.getByText("213", { exact: true })).toHaveCount(0);
  await shot(page, info, "01-origin");
  const entry = page.getByRole("button", { name: "Sign in with GitHub" });
  if (desktop) await entry.click();
  else await entry.tap();
  await expect(
    page.getByRole("heading", { name: "Everything leaves a trace." }),
  ).toBeVisible();
  await waitForSculpture(page, desktop);
  if (!desktop) {
    const canvas = page.locator(".core-surface");
    await canvas.tap({ position: { x: 65, y: 80 } });
  }
  await shot(page, info, "02-overview");

  const trigger = page.getByRole("button", { name: /Search your archive/ });
  await trigger.focus();
  await page.keyboard.press("Control+k");
  const search = page.getByRole("searchbox", { name: "Search titles" });
  await expect(search).toBeFocused();
  await expect(
    page.getByText("Search for a film", { exact: false }),
  ).toBeVisible();
  await search.fill("never-occurs");
  await expect(page.getByText(/No titles found/)).toBeVisible();
  await search.fill("emberfall");
  await expect(
    page.getByRole("heading", { name: "My Collection" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Steam Collection" }),
  ).toBeVisible();
  await shot(page, info, "10-search");
  const result = page.getByRole("button", { name: /Emberfall.*Backlog/ });
  await result.click();
  await expect(page.getByRole("dialog", { name: "Emberfall" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search).toHaveValue("emberfall");
  await expect(result).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();

  await nav(page, "Movies").click();
  await expect(page).toHaveURL(/#\/movies$/);
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Everything leaves a trace." }),
  ).toBeVisible();
});

test("search access, in-memory recents, and route-specific sculpture presets", async ({
  page,
  browserName,
}, info) => {
  await page.goto("/");
  await expect(page.locator("figure[data-core-variant]")).toHaveAttribute(
    "data-core-variant",
    "origin",
  );
  await page.getByRole("button", { name: "Sign in with GitHub" }).click();
  await expect(page.locator("figure[data-core-variant]")).toHaveAttribute(
    "data-core-variant",
    "overview",
  );
  const searchTrigger = page.getByRole("button", { name: "Open search" });
  await searchTrigger.click();
  const search = page.getByRole("searchbox", { name: "Search titles" });
  await expect(search).toBeFocused();
  await expect(page.locator(".search-input")).toHaveCSS(
    "border-top-color",
    "rgb(255, 86, 113)",
  );
  await page.keyboard.press("Tab");
  const browse = page.getByRole("navigation", { name: "Browse collections" });
  if (browserName === "chromium") {
    await expect(
      browse.getByRole("link", { name: "Movies", exact: true }),
    ).toBeFocused();
  } else {
    expect(
      await page
        .getByRole("dialog")
        .evaluate((dialog) => dialog.contains(document.activeElement)),
    ).toBe(true);
  }
  await search.fill("emberfall");
  await search.press("Enter");
  await search.fill("");
  await shot(page, info, "14-search-access");
  await page.getByRole("button", { name: "emberfall", exact: true }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("emberfall");
  await search.fill("");

  await page
    .getByRole("navigation", { name: "Browse collections" })
    .getByRole("link", { name: "Movies", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("main")).toBeFocused();
  for (const [label, variant] of [
    ["Movies", "movies"],
    ["TV Shows", "tv"],
    ["Games", "games"],
  ] as const) {
    if (variant !== "movies") await nav(page, label).click();
    await expect(nav(page, label)).toHaveAttribute("aria-current", "page");
    const core = page.locator(`[data-core-variant="${variant}"] .core-surface`);
    await expect(core).toHaveCount(1);
    if (browserName === "chromium")
      await expect(core).toHaveAttribute("data-renderer", "live");
  }
  await nav(page, "Settings").click();
  const dormant = page.locator('[data-core-variant="settings"]');
  await expect(dormant).toHaveCount(1);
  await expect(dormant.locator(".core-live")).not.toHaveAttribute(
    "data-frames",
  );
  const motion = page.getByRole("checkbox", { name: /Pause the sculpture/ });
  await motion.focus();
  await expect(motion).toBeFocused();
  await page.keyboard.press("Space");
  await expect(motion).toBeChecked();
  await nav(page, "Movies").click();
  await expect(page.locator(".core-surface")).toHaveAttribute(
    "data-renderer",
    "still",
  );
});

test("movies filter and edit, catalog add, and TV season progress", async ({
  page,
}, info) => {
  await signIn(page);
  await nav(page, "Movies").click();
  await expect(
    page.getByRole("heading", { name: "Cinematic memories." }),
  ).toBeVisible();
  await shot(page, info, "03-movies");
  await page
    .getByRole("combobox", { name: "Filter by status" })
    .selectOption("Watched");
  await expect(page.getByRole("button", { name: /Marble City/ })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: /The Long Field/ }).click();
  await shot(page, info, "04-movie-detail");
  await page.getByLabel("Collection status").selectOption("Watchlist");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(/Changes saved/)).toBeVisible();
  await page.getByRole("button", { name: "Close The Long Field" }).click();
  await expect(
    page.getByRole("button", { name: /The Long Field/ }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Find a title" }).click();
  await expect(page.getByText("Available to add")).toBeVisible();
  await expect(page.getByRole("button", { name: /Silver Tide/ })).toBeVisible();
  await page
    .getByRole("searchbox", { name: "Search titles" })
    .fill("silver tide");
  await page.getByRole("button", { name: /Silver Tide/ }).click();
  await page.getByRole("button", { name: "Add to archive" }).click();
  await expect(page.getByText(/Added to your demo archive/)).toBeVisible();
  await page.getByRole("button", { name: "Close Silver Tide" }).click();
  await page.getByRole("button", { name: /Close Find titles/ }).click();
  await page
    .getByRole("combobox", { name: "Filter by status" })
    .selectOption("Watchlist");
  await expect(page.getByRole("button", { name: /Silver Tide/ })).toBeVisible();

  await nav(page, "TV Shows").click();
  await expect(
    page.getByRole("heading", { name: "Continuing stories." }),
  ).toBeVisible();
  await shot(page, info, "05-tv");
  await page.getByRole("button", { name: /The Northward Road/ }).click();
  await shot(page, info, "06-season-detail");
  await page.getByRole("checkbox", { name: /Season 2/ }).check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "Close The Northward Road" }).click();
  await nav(page, "Overview").click();
  await expect(
    page.getByRole("button", { name: /The Northward Road.*2\/3 seasons/ }),
  ).toBeVisible();
});

test("independent game statuses, telemetry, perfect games, and simulated sync", async ({
  page,
}, info) => {
  await signIn(page);
  await nav(page, "Games").click();
  await expect(
    page.getByRole("heading", { name: "Digital memories." }),
  ).toBeVisible();
  await shot(page, info, "07-my-collection");
  await page.getByRole("searchbox", { name: "Filter titles" }).fill("ember");
  await page.getByRole("button", { name: /Emberfall/ }).click();
  await page.getByLabel("Collection status").selectOption("Completed");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "Close Emberfall" }).click();
  await expect(
    page.getByRole("button", { name: /Emberfall.*Completed/ }),
  ).toBeVisible();

  await page
    .getByRole("link", { name: "Steam Collection", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Steam Collection." }),
  ).toBeVisible();
  await shot(page, info, "08-steam");
  await page.getByRole("button", { name: /Emberfall.*Playing/ }).click();
  const dialog = page.getByRole("dialog", { name: "Emberfall" });
  await expect(dialog.getByText("4 of 4 unlocked")).toBeVisible();
  await expect(dialog.getByText("1.8%")).toBeVisible();
  await expect(dialog.getByText("December 9, 2026")).toBeVisible();
  await dialog
    .getByRole("heading", { name: "Steam telemetry" })
    .evaluate((heading) => heading.scrollIntoView({ block: "start" }));
  await shot(page, info, "09-steam-achievements");
  await dialog.getByRole("button", { name: "Close Emberfall" }).click();
  await page.getByRole("button", { name: /Deep Signal/ }).click();
  await expect(page.getByText("2 of 4 unlocked")).toBeVisible();
  await expect(page.getByText("Locked", { exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "Close Deep Signal" }).click();
  await page.getByRole("button", { name: /Red Transit/ }).click();
  await expect(
    page.getByText("Achievement and rarity data unavailable."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close Red Transit" }).click();
  await page.getByRole("button", { name: "Sync Steam demo" }).click();
  await expect(page.getByText(/Demo sync complete/)).toBeVisible();
  await page.getByRole("link", { name: "Perfect Games", exact: true }).click();
  await expect(page.locator(".steam-row")).toHaveCount(7);
  await shot(page, info, "11-perfect-games");
});

test("settings preferences, backup cancel and download, and sign-out", async ({
  page,
}, info) => {
  await signIn(page);
  await nav(page, "Settings").click();
  await expect(
    page.getByRole("heading", { name: "Archive control." }),
  ).toBeVisible();
  await shot(page, info, "12-settings");
  await page.getByRole("checkbox", { name: /Pause the sculpture/ }).check();
  await page.getByRole("checkbox", { name: /Brighter labels/ }).check();
  await expect(page.locator(".app-shell")).toHaveClass(/brighter/);
  const preview = page.getByRole("button", { name: "Preview export" });
  await preview.click();
  await expect(
    page.getByRole("dialog", { name: "Backup preview" }),
  ).toBeVisible();
  await shot(page, info, "13-backup");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(preview).toBeFocused();
  await preview.click();
  const downloadPending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download demo JSON" }).click();
  const download = await downloadPending;
  expect(download.suggestedFilename()).toBe("vault-memory-core-demo.json");
  const payload = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(payload).toMatchObject({
    format: "vault-memory-core-demo",
    synthetic: true,
    version: 1,
  });
  expect(payload.entries).toHaveLength(21);
  await nav(page, "Overview").click();
  await expect(page.locator(".core-surface")).toHaveAttribute(
    "data-renderer",
    "still",
  );
  await nav(page, "Settings").click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("button", { name: "Sign in with GitHub" }),
  ).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Archive" })).toHaveCount(
    0,
  );
});

test("system reduced motion and unavailable WebGL retain drawable fallback", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page);
  await expect(page.locator(".core-surface")).toHaveAttribute(
    "data-renderer",
    "still",
  );
  await expect(page.locator(".core-live")).not.toHaveAttribute("data-frames");
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      return type === "webgl"
        ? null
        : Reflect.apply(getContext, this, [type, ...args]);
    } as typeof getContext;
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await signIn(page);
  const still = page.locator(".core-print");
  await expect(page.locator(".core-surface")).toHaveAttribute(
    "data-renderer",
    "still",
  );
  await expect
    .poll(() =>
      still.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL().length),
    )
    .toBeGreaterThan(5000);
});

test("live render responds, stops offscreen, pauses and falls back on context loss", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Explicit WebGL context-loss injection is verified in Chromium.",
  );
  await signIn(page);
  const core = page.locator(".core-surface");
  const canvas = page.locator(".core-live");
  await expect(core).toHaveAttribute("data-renderer", "live");
  await expect(canvas).toHaveAttribute("data-frames", /[1-9]/);
  const initial = Number(await canvas.getAttribute("data-frames"));
  await core.hover({ position: { x: 70, y: 80 } });
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-frames")))
    .toBeGreaterThan(initial);
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  // Force the intersection boundary when the viewport is taller than the overview content.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>(".watching")!.style.minHeight = "160vh";
  });
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await expect
    .poll(async () => {
      const before = await canvas.getAttribute("data-frames");
      await new Promise((resolve) => setTimeout(resolve, 110));
      return before === (await canvas.getAttribute("data-frames"));
    })
    .toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole("button", { name: "Pause sculpture" }).click();
  await expect(core).toHaveAttribute("data-renderer", "still");
  await page.getByRole("button", { name: "Play sculpture" }).click();
  await expect(core).toHaveAttribute("data-renderer", "live");
  expect(
    await canvas.evaluate((element: HTMLCanvasElement) => {
      const extension = element
        .getContext("webgl")
        ?.getExtension("WEBGL_lose_context");
      extension?.loseContext();
      return Boolean(extension);
    }),
  ).toBe(true);
  await expect(core).toHaveAttribute("data-renderer", "still");
});

test("the archive keeps one sculpture through morphs, rapid navigation and browser history", async ({
  page,
  browserName,
}, info) => {
  await signIn(page);
  await waitForSculpture(page, browserName === "chromium");
  const live = page.locator(".core-live");
  await live.evaluate((canvas) => {
    canvas.dataset.testIdentity = "original";
  });
  await nav(page, "Movies").click();
  await expect(
    page.getByRole("heading", { name: "Cinematic memories." }),
  ).toBeVisible();
  await expect(live).toHaveAttribute("data-test-identity", "original");

  if (
    process.env["MEMORY_CORE_CAPTURE"] &&
    info.project.name === "desktop-1440"
  ) {
    const path = resolve("test-results/memory-core-11d2-screenshots/morph");
    for (const [index, time] of [0, 210, 630].entries()) {
      // These timestamps are for visual evidence, not navigation timing assertions.
      await page.waitForTimeout(time);
      await page.screenshot({
        path: resolve(path, `0${index + 1}-overview-to-movies.png`),
        scale: "css",
      });
    }
  }

  await nav(page, "TV Shows").click();
  await nav(page, "Games").click();
  await nav(page, "Overview").click();
  await expect(page.locator("canvas.core-live")).toHaveCount(1);
  await expect(live).toHaveAttribute("data-test-identity", "original");
  if (browserName === "chromium") {
    const initial = Number(await live.getAttribute("data-frames"));
    await expect
      .poll(async () => Number(await live.getAttribute("data-frames")))
      .toBeGreaterThan(initial);
  }
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Digital memories." }),
  ).toBeVisible();
  await page.goForward();
  await expect(
    page.getByRole("heading", { name: "Everything leaves a trace." }),
  ).toBeVisible();
  await nav(page, "Settings").click();
  await expect(page.locator(".core-surface")).toHaveAttribute(
    "data-renderer",
    "still",
  );
  await expect(live).not.toHaveAttribute("data-frames");
  await expect(live).toHaveAttribute("data-test-identity", "original");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await nav(page, "Movies").click();
  await expect(page.locator(".core-surface")).toHaveAttribute(
    "data-renderer",
    "still",
  );
  expect(
    await page
      .locator(".core-visual")
      .evaluate((element) => element.getAnimations().length),
  ).toBe(0);
});

test("compact preference, long titles, missing plates and a 264-title archive", async ({
  page,
}, info) => {
  await page.goto("/?stress=1");
  await page.getByRole("button", { name: "Sign in with GitHub" }).click();
  await nav(page, "Movies").click();
  await expect(
    page.getByText("Synthetic layout test · not owner data"),
  ).toBeVisible();
  const view = page.getByRole("combobox", { name: "Collection view" });
  const tile = page.locator(".gallery-grid .media-tile");
  const toggle = page.getByRole("button", { name: "Show more titles" });
  await expect(tile).toHaveCount(48);
  await expect(page.getByText("48 of 264 titles")).toBeVisible();
  await expect(view).toHaveValue("gallery");
  await view.selectOption("compact");
  await expect(page.locator(".gallery-grid")).toHaveAttribute(
    "data-density",
    "compact",
  );
  const columns = await page
    .locator(".gallery-grid")
    .evaluate(
      (grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length,
    );
  if (info.project.name.startsWith("desktop")) {
    expect(columns).toBeGreaterThanOrEqual(6);
    expect(columns).toBeLessThanOrEqual(8);
  } else {
    expect(columns).toBe(3);
  }
  await expect(
    page.getByRole("button", { name: /Archive Study 001.*Long Title/ }),
  ).toBeVisible();
  await shot(page, info, "15-compact-movies-large");
  await toggle.click();
  await expect(tile).toHaveCount(96);
  await expect(tile.nth(48)).toBeFocused();
  await page
    .getByRole("searchbox", { name: "Filter titles" })
    .fill("Archive Study 260");
  await expect(tile).toHaveCount(1);
  await page
    .getByRole("searchbox", { name: "Filter titles" })
    .fill("Archive Study 001");
  await expect(page.getByText("No artwork", { exact: true })).toBeVisible();
  await tile.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("No artwork", { exact: true })).toBeVisible();
  await dialog.getByLabel("Collection status").selectOption("Watched");
  await dialog.getByRole("button", { name: "Discard changes" }).click();
  await expect(dialog.getByLabel("Collection status")).toHaveValue("Watchlist");
  await expect(
    dialog.getByRole("button", { name: "Save changes" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(tile).toBeFocused();
  await nav(page, "TV Shows").click();
  await expect(view).toHaveValue("compact");
  await shot(page, info, "16-compact-tv");
  await nav(page, "Games").click();
  await expect(view).toHaveValue("compact");
  await shot(page, info, "17-compact-games");
  await page.getByRole("button", { name: /Goldkeep/ }).click();
  await expect(page.getByRole("dialog", { name: "Goldkeep" })).toBeVisible();
  await shot(page, info, "18-manual-game-detail");
  await page.keyboard.press("Escape");
  await page
    .getByRole("link", { name: "Steam Collection", exact: true })
    .click();
  await expect(view).toHaveCount(0);
  await page.getByRole("link", { name: "My Collection", exact: true }).click();
  await expect(view).toHaveValue("compact");
});
