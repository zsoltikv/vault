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
