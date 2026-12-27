import { waitForOpening } from "./opening";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "allow" });

test("Pages manifest resolves installation assets inside the repository scope", async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto("./");
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute(
    "content",
    "no-referrer",
  );
  const baseURI = await page.evaluate(() => {
    const externalBase = document.createElement("base");
    externalBase.href = "https://fixture.invalid/";
    document.head.append(externalBase);
    const uri = document.baseURI;
    externalBase.remove();
    return uri;
  });
  expect(baseURI).toBe(baseURL);
  const manifestURL = await page
    .locator('link[rel="manifest"]')
    .evaluate((node: HTMLLinkElement) => node.href);
  expect(manifestURL).toBe(baseURL + "manifest.webmanifest");
  const response = await request.get(manifestURL);
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  for (const property of ["start_url", "scope", "id"])
    expect(new URL(manifest[property], manifestURL).href).toBe(baseURL);
  expect(manifest).toMatchObject({
    name: "VAULT",
    display: "standalone",
    theme_color: "#050505",
  });
  expect(
    manifest.icons.some(
      (icon: { purpose?: string }) => icon.purpose === "maskable",
    ),
  ).toBe(true);
  for (const icon of manifest.icons) {
    const url = new URL(icon.src, manifestURL).href;
    expect(url.startsWith(baseURL!)).toBe(true);
    const dimensions = await page.evaluate(async (url) => {
      const icon = new Image();
      icon.src = url;
      await icon.decode();
      return `${icon.naturalWidth}x${icon.naturalHeight}`;
    }, url);
    expect(dimensions).toBe(icon.sizes);
  }
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    "href",
    "/vault/icon-180.png",
  );
});

test("the production worker controls the scope and recovers from offline navigation", async ({
  page,
  context,
  baseURL,
}) => {
  await page.goto("./");
  await expect
    .poll(() =>
      page.evaluate(() => navigator.serviceWorker.controller?.scriptURL),
    )
    .toBe(baseURL + "sw.js");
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
  expect(cached.length).toBeGreaterThan(0);
  for (const url of cached) {
    expect(url.startsWith(baseURL + "assets/")).toBe(true);
    expect(url).toMatch(/\.(js|css)$/);
  }
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Connection unavailable" }),
  ).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page.locator(".opening")).toHaveAttribute("data-cut", "full");
  await waitForOpening(page);
  await expect(page.getByRole("heading", { name: "VAULT" })).toBeVisible();
});

test("an update waits for the old page, then removes only its previous shell", async ({
  page,
  context,
}) => {
  const worker = await readFile(
    new URL("../../pwa/worker.js", import.meta.url),
    "utf8",
  );
  let release = "first";
  const server = createServer((request, response) => {
    if (request.url === "/vault/sw.js") {
      const shell = { version: release, assets: [`assets/${release}.js`] };
      response.writeHead(200, {
        "Content-Type": "text/javascript",
        "Cache-Control": "no-store",
      });
      response.end(`const shell = ${JSON.stringify(shell)};\n${worker}`);
    } else if (request.url === "/vault/assets/" + release + ".js") {
      response.writeHead(200, { "Content-Type": "text/javascript" });
      response.end("void 0;");
    } else {
      response.writeHead(200, { "Content-Type": "text/html" });
      response.end("<!doctype html><title>Update fixture</title>");
    }
  });
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    const origin = `http://127.0.0.1:${port}/`;
    const root = origin + "vault/";
    await page.goto(root);
    await page.evaluate(async () => {
      await caches.open("unrelated");
      await navigator.serviceWorker.register("./sw.js", {
        updateViaCache: "none",
      });
    });
    await expect
      .poll(() =>
        page.evaluate(() => navigator.serviceWorker.controller?.state),
      )
      .toBe("activated");

    release = "second";
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      await registration.update();
    });
    await expect
      .poll(() =>
        page.evaluate(
          async () => (await navigator.serviceWorker.ready).waiting?.state,
        ),
      )
      .toBe("installed");
    const first = `vault-shell:${root}:first`;
    const second = `vault-shell:${root}:second`;
    expect(await page.evaluate(() => caches.keys())).toEqual(
      expect.arrayContaining([first, second, "unrelated"]),
    );

    const observer = await context.newPage();
    await observer.goto(origin);
    await page.close();
    await expect
      .poll(() => observer.evaluate(async () => (await caches.keys()).sort()))
      .toEqual([second, "unrelated"].sort());
    await observer.goto(root);
    await context.setOffline(true);
    await observer.reload();
    await expect(
      observer.getByRole("heading", { name: "Connection unavailable" }),
    ).toBeVisible();
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
