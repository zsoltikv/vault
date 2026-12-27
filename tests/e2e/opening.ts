import { expect, test, type Page } from "@playwright/test";

// OAuth leaves the site and creates a second document. Budget each real
// playback separately from existing interaction and assertion deadlines.
export async function waitForOpening(page: Page) {
  const { timeout } = test.info();
  if (timeout) test.setTimeout(timeout + 4500);
  await expect(page.locator(".opening")).toHaveCount(0, { timeout: 6500 });
}
