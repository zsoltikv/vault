import { expect, test, type Page } from "@playwright/test";

async function start(page: Page) {
  const now = new Date("2026-01-01T10:00:00Z");
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 2000));
  await page.goto("./#launch");
  await expect(page.locator(".opening")).toHaveAttribute("data-cut", "full");
}

test("launch is readable on direct navigation and reload under the repository path", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) errors.push(response.url());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Playwright clock mocks navigation timing entries; exercise a real reload.
  await page.goto("./#launch");
  await expect(page.locator(".opening")).toHaveAttribute("data-cut", "full");
  await page.reload();
  const opening = page.locator(".opening");
  await expect(opening).toHaveAttribute("data-cut", "short");
  await expect(opening).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("VAULT");
  await expect(page.getByText("Everything leaves a trace.")).toBeVisible();
  await expect(page.locator(".core-print")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("full silent signal: stepped outlines, register loss, parallel rails and clean handoff", async ({
  page,
}) => {
  const media: string[] = [];
  page.on("request", (r) => {
    if (r.resourceType() === "media") media.push(r.url());
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await start(page);
  const opening = page.locator(".opening");
  await expect(opening.getByRole("status")).toHaveText("Opening your archive…");
  await expect(page.locator("[inert] .origin")).toHaveCount(1);
  await expect(page.getByRole("main")).toHaveCount(0);
  await expect(opening.locator("button,video,audio,svg")).toHaveCount(0);
  await page.clock.fastForward(370);
  await expect(opening.locator(".opening-mark path")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.fastForward(260);
  await expect(opening.locator(".opening-mark path")).toHaveCount(3);
  await expect(opening.locator(".opening-type")).toHaveCount(0);
  await page.clock.fastForward(570);
  await expect(opening.locator(".opening-mark path")).toHaveCount(1);
  await page.clock.fastForward(440);
  await expect(opening.locator("svg")).toHaveCount(0);
  await expect(opening.locator("canvas")).toBeVisible();
  await page.clock.fastForward(110);
  await expect(opening.locator(".opening-type")).toBeVisible();
  await expect(opening.locator("svg text, .opening-mark")).toHaveCount(0);
  const rails = opening.locator("[stroke-dasharray]");
  const first = await rails.count();
  expect(first).toBeGreaterThan(0);
  await page.clock.fastForward(900);
  await expect(rails).not.toHaveCount(first);
  expect(await rails.count()).toBeGreaterThan(first);
  await page.clock.fastForward(1150);
  expect(
    await opening
      .locator("[data-letter]")
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getAttribute("data-letter")).join(""),
      ),
  ).toBe("VAULT");
  await expect(rails).toHaveCount(0);
  await opening.evaluate((el) =>
    el.getAnimations({ subtree: true }).forEach((a) => a.cancel()),
  );
  await page.clock.fastForward(560);
  await expect(opening).toHaveAttribute("data-phase", "leaving");
  await page.clock.fastForward(140);
  await expect(opening).toHaveCount(0);
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page).toHaveURL(/#launch$/);
  expect(media).toEqual([]);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.fastForward(30_000);
  expect(
    await page.evaluate(() =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", cancelable: true }),
      ),
    ),
  ).toBe(true);
  await expect(opening).toHaveCount(0);
});

test("return events coalesce, interrupt safely and release all opening resources", async ({
  page,
}) => {
  await start(page);
  const opening = page.locator(".opening");
  await page.clock.fastForward(4360);
  await expect(opening).toHaveAttribute("data-phase", "leaving");
  await page.clock.fastForward(140);
  await expect(opening).toHaveCount(0);
  await page.evaluate(() => {
    location.hash = "dashboard";
    window.dispatchEvent(new Event("focus"));
  });
  await expect(opening).toHaveCount(0);
  for (const event of ["visibilitychange", "pagehide"]) {
    await page.evaluate((type) => {
      if (type === "visibilitychange")
        Object.defineProperty(document, "hidden", {
          configurable: true,
          value: true,
        });
      (type === "pagehide" ? window : document).dispatchEvent(new Event(type));
    }, event);
    await expect(page.locator("[inert] .origin")).toHaveCount(1);
    await expect(opening).toHaveCount(0);
    await page.clock.fastForward(90_000);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: false,
      });
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(
        new PageTransitionEvent("pageshow", { persisted: true }),
      );
    });
    await expect(opening).toHaveAttribute("data-cut", "short");
    await page.clock.fastForward(350);
    await expect(opening.locator(".opening-mark")).toBeVisible();
  }
  await page.clock.fastForward(555);
  await expect(
    opening.locator(".opening-type [stroke-dasharray]").first(),
  ).toBeAttached();
  await page.clock.fastForward(805);
  await expect(opening.locator(".opening-type")).toBeVisible();
  await expect(opening.locator("[stroke-dasharray]")).toHaveCount(0);
  await page.clock.fastForward(170);
  await expect(opening).toHaveAttribute("data-phase", "leaving");
  await page.clock.fastForward(120);
  await expect(opening).toHaveCount(0);
  await expect(page.getByRole("main")).toBeVisible();
  expect(
    await page.evaluate(() =>
      document
        .getAnimations()
        .some((a) => (a as CSSAnimation).animationName === "phosphor-voltage"),
    ),
  ).toBe(false);
});

test("vector composition stays centered on resize and survives unavailable raster effects", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const context = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value: function (this: HTMLCanvasElement, ...args: unknown[]) {
        return this.closest(".opening")
          ? null
          : Reflect.apply(context, this, args);
      },
    });
  });
  await start(page);
  await page.clock.fastForward(995);
  for (const [selector, aspect] of [
    [".opening-mark", 82 / 16],
    [".opening-type", 358 / 100],
  ] as const) {
    for (const viewport of [
      { width: 320, height: 640 },
      { width: 844, height: 390 },
      { width: 768, height: 1024 },
      { width: 1366, height: 768 },
    ]) {
      await page.setViewportSize(viewport);
      const box = (await page.locator(selector).boundingBox())!;
      expect(box.width / box.height).toBeCloseTo(aspect, 1);
      expect(box.x).toBeGreaterThan(0);
      expect(box.y).toBeGreaterThan(0);
      expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(
        1,
      );
      expect(box.y + box.height).toBeLessThan(viewport.height);
    }
    if (selector === ".opening-mark") await page.clock.fastForward(2805);
  }
  await page.clock.fastForward(560);
  await expect(page.locator(".opening")).toHaveAttribute(
    "data-phase",
    "leaving",
  );
  await page.clock.fastForward(140);
  await expect(page.getByRole("main")).toBeVisible();
});
