import { expect, test } from "@playwright/test";
test("launch is readable on direct navigation and reload under the repository path", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) errors.push(response.url());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./#launch");
  await page.reload();
  await expect(page.locator(".opening")).toHaveCount(0);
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

test("one opening per document, independent of animation events", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.install({ time: new Date("2026-01-01T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T10:00:02Z"));
  await page.goto("./#launch");
  const opening = page.locator(".opening");
  await expect(opening).toHaveAttribute("data-phase", "playing");
  await expect(opening.getByRole("status")).toHaveText("Opening your archive…");
  await expect(page.locator("[inert] .origin")).toHaveCount(1);
  await expect(page.getByRole("main")).toHaveCount(0);
  expect(
    await opening.evaluate((element) =>
      element
        .getAnimations({ subtree: true })
        .map((a) => (a as CSSAnimation).animationName),
    ),
  ).toEqual(
    expect.arrayContaining([
      "opening-shaft",
      "opening-ignite",
      "opening-drift",
      "opening-sweep",
    ]),
  );
  await opening.evaluate((element) =>
    element.getAnimations({ subtree: true }).forEach((a) => a.cancel()),
  );
  await page.clock.fastForward(2500);
  await expect(opening).toHaveAttribute("data-phase", "leaving");
  await page.clock.fastForward(640);
  await expect(opening).toHaveCount(0);
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page).toHaveURL(/#launch$/);
  await page.reload();
  await expect(opening).toHaveAttribute("data-phase", "playing");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(opening).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // A stale timer must not bring the opening back, or keep consuming Escape.
  await page.clock.fastForward(30_000);
  expect(
    await page.evaluate(() =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", cancelable: true }),
      ),
    ),
  ).toBe(true);
  await expect(page.getByRole("main")).toBeVisible();
  await expect(opening).toHaveCount(0);
});

test("the mark and handoff survive a missing light plate", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.install({ time: new Date("2026-01-01T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T10:00:02Z"));
  const plate = "**/vault/assets/shaft-*.webp";
  await page.route(plate, (route) => route.abort());
  const request = page.waitForRequest(plate);
  await page.goto("./#launch");
  await request;
  const logo = page.locator(".opening-lockup svg");
  await expect(logo).toBeVisible();
  await expect(logo.locator("text")).toHaveText("VAULT");
  await expect(logo.locator("#opening-emblem path")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.locator(".opening")).toHaveCount(0);
});
