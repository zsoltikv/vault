import { waitForOpening } from "./opening";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { GameSummary } from "../../src/services/igdb";

const base = "http://127.0.0.1:4174/vault/";

declare global {
  interface Window {
    vaultAbortCount: number;
  }
}
const user = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "github" },
  user_metadata: {},
  created_at: "2000-01-01T00:00:00Z",
};

async function setupArchive(context: BrowserContext) {
  const claims = {
    sub: user.id,
    role: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
  const token =
    [{ alg: "HS256", typ: "JWT" }, claims]
      .map((x) => Buffer.from(JSON.stringify(x)).toString("base64url"))
      .join(".") + ".ZmFrZQ";

  await context.route("https://image.tmdb.org/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="#17242a"/><circle cx="130" cy="106" r="52" fill="#b46a57"/><path d="M0 245l65-84 135 69v70H0Z" fill="#334b54"/><path d="M0 271l110-58 90 45v42H0Z" fill="#0c1419"/></svg>`,
    }),
  );

  await context.route("https://fixture.supabase.co/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith("/authorize"))
      return route.fulfill({ contentType: "text/html", body: "Test provider" });
    if (path.endsWith("/token"))
      return route.fulfill({
        status: 200,
        json: {
          access_token: token,
          refresh_token: "fixture-only",
          expires_in: 3600,
          token_type: "bearer",
          user,
        },
      });
    if (path.endsWith("/user"))
      return route.fulfill({ status: 200, json: user });
    if (path.endsWith("/is_vault_owner"))
      return route.fulfill({ status: 200, json: true });
    if (path.endsWith("/collection_entries"))
      return route.fulfill({
        status: 200,
        json: [
          {
            id: "entry-movie-1",
            kind: "movie",
            title: "Solaris",
            status: "Watched",
            added_at: "2026-01-01T00:00:00Z",
            primary_provider: "tmdb",
            primary_external_id: "593",
          },
          {
            id: "entry-game-1",
            collection_context: "manual",
            kind: "game",
            title: "Solaris Odyssey",
            status: "Backlog",
            added_at: "2026-01-02T00:00:00Z",
            primary_provider: "manual",
            primary_external_id: "g-1",
          },
        ],
      });
    if (
      path.endsWith("/external_identifiers") ||
      path.endsWith("/tmdb_metadata")
    )
      return route.fulfill({ status: 200, json: [] });
    if (path.endsWith("/functions/v1/tmdb")) {
      const op = url.searchParams.get("op");
      const kind = url.searchParams.get("kind");
      const query = url.searchParams.get("query") ?? "";
      const page = Number(url.searchParams.get("page") ?? "1");

      if (query === "ratelimit") {
        return route.fulfill({
          status: 429,
          headers: {
            "retry-after": "18",
            "access-control-expose-headers": "retry-after",
          },
          json: { error: "rate_limited" },
        });
      }

      if (op === "search" && kind === "movie") {
        return route.fulfill({
          status: 200,
          json: {
            page,
            totalPages: 2,
            results:
              page === 1
                ? [
                    {
                      kind: "movie",
                      id: 593,
                      title: "Solaris",
                      originalTitle: "Солярис",
                      date: "1972-03-20",
                      year: 1972,
                      overview: "A psychologist is sent to a space station.",
                      poster: "/solaris.jpg",
                      backdrop: "/solaris-bg.jpg",
                      genreIds: [18, 878],
                    },
                    {
                      kind: "movie",
                      id: 2103,
                      title: "Solaris (2002)",
                      originalTitle: null,
                      date: "2002-11-27",
                      year: 2002,
                      overview: null,
                      poster: null,
                      backdrop: null,
                      genreIds: [18],
                    },
                  ]
                : [
                    {
                      kind: "movie",
                      id: 9999,
                      title: "Solaris Page Two",
                      originalTitle: null,
                      date: "2025-01-01",
                      year: 2025,
                      overview: null,
                      poster: null,
                      backdrop: null,
                      genreIds: [],
                    },
                  ],
          },
        });
      }

      if (op === "search" && kind === "tv") {
        return route.fulfill({
          status: 200,
          json: {
            page,
            totalPages: 1,
            results:
              page === 1
                ? [
                    {
                      kind: "tv",
                      id: 701,
                      title: "Station Eleven",
                      originalTitle: null,
                      date: "2021-12-16",
                      year: 2021,
                      overview: "A post-apocalyptic saga.",
                      poster: "/station.jpg",
                      backdrop: null,
                      genreIds: [18],
                    },
                  ]
                : [],
          },
        });
      }

      if (
        op === "details" &&
        kind === "movie" &&
        url.searchParams.get("id") === "9999"
      ) {
        return route.fulfill({
          json: {
            kind: "movie",
            id: 9999,
            title: "Solaris Page Two",
            originalTitle: null,
            date: "2025-01-01",
            year: 2025,
            overview: "An archive test film.",
            poster: null,
            backdrop: null,
            genreIds: [],
            genres: [],
            runtime: 90,
            seasons: [],
          },
        });
      }

      if (op === "details" && kind === "tv") {
        return route.fulfill({
          status: 200,
          json: {
            kind: "tv",
            id: 701,
            title: "Station Eleven",
            originalTitle: null,
            date: "2021-12-16",
            year: 2021,
            overview: "A post-apocalyptic saga.",
            poster: "/station.jpg",
            backdrop: "/station-bg.jpg",
            genreIds: [18],
            genres: [{ id: 18, name: "Drama" }],
            runtime: null,
            seasons: [
              {
                number: 1,
                name: "Limited Series",
                poster: null,
                episodeCount: 10,
              },
            ],
          },
        });
      }
    }

    if (path.endsWith("/functions/v1/igdb"))
      return route.fulfill({ json: { page: 1, hasMore: false, results: [] } });
    if (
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
    throw new Error("Unexpected fixture request: " + path);
  });
}

async function login(page: Page) {
  await page.goto(base);
  await waitForOpening(page);
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await page.waitForURL("https://fixture.supabase.co/auth/v1/authorize**");
  await page.goto(base + "?code=fixture-code");
  await waitForOpening(page);
}

test("global TMDB search, categories, pagination, duplicate detection, details, and rate-limit", async ({
  page,
  context,
}, info) => {
  await setupArchive(context);
  await login(page);

  await page
    .getByRole("button", { name: "Search collection", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByText(
      "This product uses the TMDB API but is not endorsed or certified by TMDB.",
    ),
  ).toBeVisible();

  await page.getByRole("searchbox", { name: "Search titles" }).fill("Solaris");

  // Local archive search preserves games in All
  await expect(
    dialog.getByRole("button", { name: /Solaris Odyssey/ }),
  ).toBeVisible();

  // TMDB results appear with duplicate badge on Solaris and fallback on missing poster
  await expect(dialog.getByText("In archive")).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: /Solaris \(2002\)/ }),
  ).toBeVisible();
  await expect(
    dialog
      .getByRole("navigation", { name: "Search results pages" })
      .getByText("Page 1 of 2"),
  ).toBeVisible();

  await page.screenshot({
    path: info.outputPath("tmdb-search-desktop.png"),
  });

  // Mobile viewport check & screenshot
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("tmdb-search-iphone.png"),
  });
  await page.setViewportSize({ width: 1280, height: 720 });

  // Pagination works
  await dialog.getByRole("button", { name: "Next" }).click();
  await expect(
    dialog.getByRole("button", { name: /Solaris Page Two/ }),
  ).toBeVisible();
  await expect(
    dialog
      .getByRole("navigation", { name: "Search results pages" })
      .getByText("Page 2 of 2"),
  ).toBeVisible();

  // Category switch resets to page 1 and opens TV detail with seasons
  await dialog.getByRole("button", { name: "TV Shows", exact: true }).click();
  await dialog.getByRole("button", { name: /Station Eleven/ }).click();
  await expect(dialog.getByText("A post-apocalyptic saga.")).toBeVisible();
  await expect(dialog.getByText("Season 1")).toBeVisible();
  await expect(dialog.getByText("10 episodes")).toBeVisible();

  await page.screenshot({
    path: info.outputPath("tmdb-detail-desktop.png"),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("tmdb-detail-iphone.png"),
  });
  await page.setViewportSize({ width: 1280, height: 720 });

  await dialog.getByRole("button", { name: "Back to results" }).click();

  // Rate limit handling
  await page
    .getByRole("searchbox", { name: "Search titles" })
    .fill("ratelimit");
  await expect(
    dialog.getByText("TMDB rate limit reached. Try again in 18s."),
  ).toBeVisible();

  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("aborts an obsolete TMDB search and keeps the newer results", async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    window.vaultAbortCount = 0;
    const NativeAbortController = window.AbortController;
    window.AbortController = class extends NativeAbortController {
      constructor() {
        super();
        this.signal.addEventListener("abort", () => {
          window.vaultAbortCount++;
        });
      }
    };
  });
  await setupArchive(context);

  let obsoleteRequestWasCanceled = false;
  let releaseSlowRoute!: () => void;
  const slowRouteCompleted = new Promise<void>((resolve) => {
    releaseSlowRoute = resolve;
  });
  await context.route(
    (url) =>
      url.hostname === "fixture.supabase.co" &&
      url.pathname.endsWith("/functions/v1/tmdb"),
    async (route) => {
      if (new URL(route.request().url()).searchParams.get("query") !== "slow")
        return route.fallback();

      await new Promise((resolve) => setTimeout(resolve, 1200));
      try {
        await route.fulfill({
          status: 200,
          json: {
            page: 1,
            totalPages: 1,
            results: [
              {
                kind: "movie",
                id: 7000,
                title: "Obsolete Search Result",
                originalTitle: null,
                date: null,
                year: null,
                overview: null,
                poster: null,
                backdrop: null,
                genreIds: [],
              },
            ],
          },
        });
      } catch (error) {
        if (!obsoleteRequestWasCanceled) throw error;
      } finally {
        releaseSlowRoute();
      }
    },
  );
  await login(page);

  await page
    .getByRole("button", { name: "Search collection", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Movies", exact: true }).click();
  const search = dialog.getByRole("searchbox");
  const obsoleteRequest = page.waitForRequest((request) => {
    return new URL(request.url()).searchParams.get("query") === "slow";
  });
  await search.fill("slow");
  await obsoleteRequest;

  const abortCount = await page.evaluate(() => window.vaultAbortCount);
  const obsoleteFailure = page.waitForEvent("requestfailed", (request) => {
    return new URL(request.url()).searchParams.get("query") === "slow";
  });
  await search.fill("Solaris");
  await obsoleteFailure;
  obsoleteRequestWasCanceled = true;
  await expect
    .poll(() => page.evaluate(() => window.vaultAbortCount))
    .toBeGreaterThan(abortCount);
  await expect(
    dialog.getByRole("button", { name: /Solaris \(2002\)/ }),
  ).toBeVisible();
  await slowRouteCompleted;
  await expect(
    dialog.getByRole("button", { name: /Obsolete Search Result/ }),
  ).toHaveCount(0);
});

test("responsive search keeps the scene through detail history and restores its trigger", async ({
  page,
  context,
}, info) => {
  await setupArchive(context);
  const catalogQueries: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.pathname.endsWith("/tmdb") &&
      url.searchParams.get("op") === "search"
    )
      catalogQueries.push(url.search);
  });
  await login(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const trigger = page.getByRole("button", { name: "Search collection" });
  const dialog = page.getByRole("dialog");
  const input = page.getByRole("searchbox", { name: "Search titles" });
  const dimensions = [
    [1440, 900],
    [1280, 720],
    [390, 844],
    [375, 667],
  ] as const;
  await page.setViewportSize({ width: 1440, height: 900 });
  await trigger.click();
  await expect(input).toBeFocused();
  async function capture(state: string) {
    for (const [width, height] of dimensions) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(async () => {
          const bounds = await dialog.boundingBox();
          return [
            Math.round(bounds?.width ?? 0),
            Math.round(bounds?.height ?? 0),
          ];
        })
        .toEqual(
          width <= 700 ? [width, height] : [1020, Math.min(760, height - 48)],
        );
      expect(
        await dialog
          .locator(".search-scroll")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath(`search-${state}-${width}x${height}.png`),
      });
    }
  }
  await capture("empty");
  await input.fill("Solaris");
  await expect(
    dialog.getByRole("button", { name: /Solaris \(2002\)/ }),
  ).toBeVisible();
  await capture("results");
  await dialog.getByRole("button", { name: "Movies", exact: true }).click();
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  const result = dialog.getByRole("button", { name: /Solaris Page Two/ });
  await result.scrollIntoViewIfNeeded();
  const scroller = dialog.locator(".search-scroll");
  const scroll = await scroller.evaluate((el) => el.scrollTop);
  expect(scroll).toBeGreaterThan(0);
  const count = catalogQueries.length;
  await result.click();
  await expect(
    dialog.getByRole("button", { name: "Back to results" }),
  ).toBeFocused();
  await page.goBack();
  await expect(result).toBeFocused();
  await expect(input).toHaveValue("Solaris");
  await expect(
    dialog.getByRole("button", { name: "Movies", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(scroll);
  expect(catalogQueries).toHaveLength(count);
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("");
  // Simulate the smaller visual viewport a software keyboard leaves behind.
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, "height", {
      value: 350,
      configurable: true,
    });
    viewport.dispatchEvent(new Event("resize"));
  });
  await expect(dialog).toHaveCSS("height", "350px");
  await expect(
    dialog.getByRole("button", { name: "Close dialog" }),
  ).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("IGDB Games search is read-only, ranks each page and preserves independent catalog navigation", async ({
  page,
  context,
}, info) => {
  await setupArchive(context);
  const requests: { query: string; page: number; method: string }[] = [];
  await context.route("https://images.igdb.com/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="264" height="374"><rect width="264" height="374" fill="#6d3340"/></svg>',
    }),
  );
  await context.route("**/functions/v1/igdb?**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const query = params.get("query") ?? "";
    const number = Number(params.get("page"));
    requests.push({ query, page: number, method: route.request().method() });
    const results =
      query === "empty"
        ? []
        : number === 1
          ? [
              {
                id: 31,
                title: "Portal Stories",
                releasedAt: null,
                cover: null,
              },
              {
                id: 71,
                title: "Portal",
                releasedAt: "2007-10-10",
                cover: "co71",
              },
            ]
          : [
              {
                id: 72,
                title: "Portal 2",
                releasedAt: "2011-04-19",
                cover: null,
              },
            ];
    await route.fulfill({
      json: {
        page: number,
        hasMore: query !== "empty" && number === 1,
        results,
      },
    });
  });

  await login(page);
  const trigger = page.getByRole("button", {
    name: "Search collection",
    exact: true,
  });
  await trigger.click();
  const dialog = page.getByRole("dialog");
  const input = dialog.getByRole("searchbox");
  await input.fill("Portal");
  const games = dialog.getByRole("region", { name: "IGDB Catalog" });
  await expect(games.getByRole("listitem")).toHaveCount(2);
  await expect(
    dialog.getByRole("heading", { name: "TMDB Catalog" }),
  ).toBeVisible();

  await dialog.getByRole("button", { name: "Games", exact: true }).click();
  await expect(
    dialog.getByRole("heading", { name: "TMDB Catalog" }),
  ).toBeHidden();
  const cards = games.getByRole("listitem");
  await expect(cards.first().locator("strong")).toHaveText("Portal");
  await expect(cards.first()).toContainText("2007");
  await expect(
    cards.first().getByRole("img", { name: "Portal poster" }),
  ).toHaveAttribute("src", /co71\.jpg$/);
  await expect(cards.nth(1)).toContainText("Portal Stories");
  await expect(cards.nth(1)).toContainText("Year unknown");
  await expect(cards.nth(1).locator(".poster-fallback")).toBeVisible();
  expect(
    await cards
      .locator(".tmdb-card-poster")
      .evaluateAll(
        (posters) =>
          new Set(
            posters.map((poster) => poster.getBoundingClientRect().height),
          ).size,
      ),
  ).toBe(1);
  await expect(games.getByRole("button", { name: /add|details/i })).toHaveCount(
    0,
  );
  const viewport = page.viewportSize()!;
  await page.screenshot({ path: info.outputPath("igdb-search-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(cards.first()).toBeVisible();
  expect(
    await dialog.evaluate((element) => element.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.screenshot({
    path: info.outputPath("igdb-search-iphone-sized.png"),
  });
  await page.setViewportSize(viewport);
  const next = games.getByRole("button", { name: "More games" });
  await next.focus();
  await next.press("Enter");
  await expect(cards.first()).toContainText("Portal 2");
  await expect(next).toBeDisabled();
  await expect(next).toBeFocused();
  await games.getByRole("button", { name: "Earlier games" }).click();
  await expect(cards).toHaveCount(2);
  await input.fill("empty");
  await expect(
    games.getByText("No IGDB games matched this query."),
  ).toBeVisible();
  expect(requests).toEqual([
    { query: "Portal", page: 1, method: "GET" },
    { query: "Portal", page: 1, method: "GET" },
    { query: "Portal", page: 2, method: "GET" },
    { query: "Portal", page: 1, method: "GET" },
    { query: "empty", page: 1, method: "GET" },
  ]);
  await input.press("Escape");
  await expect(trigger).toBeFocused();
});

test("IGDB search shows loading and isolated errors, and ignores obsolete lookups", async ({
  page,
  context,
}) => {
  await setupArchive(context);
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await context.route("**/functions/v1/igdb?**", async (route) => {
    const term = new URL(route.request().url()).searchParams.get("query");
    if (term === "old") {
      await held;
      await route
        .fulfill({
          json: {
            page: 1,
            hasMore: false,
            results: [
              { id: 7, title: "Old game", releasedAt: null, cover: null },
            ],
          },
        })
        .catch(() => undefined);
      return;
    }
    const status =
      term === "limited"
        ? 429
        : term === "expired"
          ? 401
          : term === "denied"
            ? 403
            : 0;
    if (status) {
      await route.fulfill({
        status,
        headers: {
          "retry-after": "9",
          "access-control-expose-headers": "retry-after",
        },
        json: { error: "fixture" },
      });
    } else await route.abort("failed");
  });
  await login(page);
  await page
    .getByRole("button", { name: "Search collection", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  const input = dialog.getByRole("searchbox");
  const games = dialog.getByRole("region", { name: "IGDB Catalog" });
  const oldRequest = page.waitForRequest((req) =>
    req.url().includes("igdb?op=search&query=old"),
  );
  await input.fill("old");
  await expect(games.getByRole("status")).toContainText(
    "Searching IGDB catalog",
  );
  await oldRequest;
  await input.fill("limited");
  await expect(games.getByRole("alert")).toContainText(
    "IGDB rate limit reached. Try again in 9s.",
  );
  release();
  await expect(games.getByText("Old game")).toHaveCount(0);
  await expect(
    dialog.getByRole("heading", { name: "TMDB Catalog" }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: /Station Eleven poster/ }),
  ).toBeVisible();
  await input.fill("expired");
  await expect(games.getByRole("alert")).toContainText("Sign in again");
  await input.fill("denied");
  await expect(games.getByRole("alert")).toContainText(
    "Owner authorization is required",
  );
  await input.fill("offline");
  await expect(games.getByRole("alert")).toContainText(
    "Game search is temporarily unavailable",
  );
});

test("IGDB details use canonical artwork and restore the paged search without writing", async ({
  page,
  context,
}, info) => {
  await setupArchive(context);
  const title = "Aster Vale";
  const detail = {
    id: 713,
    title,
    releasedAt: "2001-02-03",
    release: {
      precision: "day" as const,
      value: "2001-02-03",
      sourceId: 10,
      platformId: 6,
      regionId: null,
    },
    cover: "co_canonical",
    artwork: "ar_canonical",
    overview:
      "Chart a route through the abandoned observatories of Aster Vale.",
    genres: ["Adventure", "Puzzle"],
    platforms: ["PC", "Nintendo Switch"],
    externalGames: [{ sourceId: 1, uid: "fixture-store-id" }],
  };
  const searches: string[] = [];
  const details: string[] = [];
  const writes: string[] = [];
  const imageRequests: string[] = [];
  page.on("request", (request) => {
    const { hostname, pathname, searchParams } = new URL(request.url());
    if (hostname === "images.igdb.com") imageRequests.push(pathname);
    if (hostname !== "fixture.supabase.co") return;
    if (
      ["POST", "PUT", "PATCH", "DELETE"].includes(request.method()) &&
      ((pathname.startsWith("/rest/v1/") &&
        !pathname.endsWith("/is_vault_owner")) ||
        pathname.startsWith("/functions/v1/"))
    )
      writes.push(pathname);
    if (!pathname.endsWith("/igdb")) return;
    if (searchParams.get("op") === "details")
      details.push(searchParams.get("id")!);
    if (searchParams.get("op") === "search")
      searches.push(searchParams.get("page")!);
  });
  await context.route("https://images.igdb.com/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: route.request().url().includes("/ar_canonical.jpg")
        ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 300"><rect width="720" height="300" fill="#242b37"/><circle cx="480" cy="122" r="95" fill="#ad886d"/><path d="M0 248l138-95 122 39 150 56 160-100 150 97v55H0Z" fill="#111922"/></svg>'
        : '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="#28343d"/><circle cx="115" cy="125" r="64" fill="#a9867f"/><path d="M0 247l75-54 125 47v60H0Z" fill="#101821"/></svg>',
    }),
  );
  await context.route("**/functions/v1/igdb?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("op") === "details")
      return route.fulfill({
        status: params.get("id") === "713" ? 200 : 404,
        json: detail,
      });
    const number = Number(params.get("page"));
    const results: GameSummary[] = Array.from({ length: 10 }, (_, index) => ({
      id: number * 100 + index,
      title: `Fixture game ${index + 1}`,
      releasedAt: null,
      cover: null,
    }));
    if (number === 2)
      results.push({
        ...detail,
        releasedAt: null,
        release: { ...detail.release, precision: "year", value: "2001" },
        cover: "co_search",
      });
    return route.fulfill({
      json: { page: number, hasMore: number === 1, results },
    });
  });

  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page);
  const trigger = page.getByRole("button", {
    name: "Search collection",
    exact: true,
  });
  await trigger.click();
  const dialog = page.getByRole("dialog");
  const input = dialog.getByRole("searchbox");
  const category = dialog.getByRole("button", { name: "Games", exact: true });
  await category.click();
  await input.fill("Observatory");
  await dialog.getByRole("button", { name: "More games" }).click();
  const card = dialog.getByRole("button", { name: "Aster Vale · 2001" });
  await card.scrollIntoViewIfNeeded();
  const searchCover = card.getByRole("img", { name: "Aster Vale poster" });
  await expect(searchCover).toHaveAttribute(
    "src",
    /t_(?:cover_big(?:_2x)?|1080p)\/co_search\.jpg$/,
  );
  await expect(searchCover).not.toHaveAttribute("data-artwork-pending", "true");
  await expect(searchCover).toHaveCSS("object-fit", "scale-down");
  const searchImage = await searchCover.evaluate(
    (img: HTMLImageElement) => new URL(img.currentSrc).pathname,
  );
  expect(imageRequests.filter((path) => path === searchImage)).toHaveLength(1);
  await card.screenshot({ path: info.outputPath("artwork-igdb-search.png") });
  await card.focus();
  const scroller = dialog.locator(".search-scroll");
  const scroll = await scroller.evaluate((el) => el.scrollTop);
  expect(scroll).toBeGreaterThan(0);
  await page.keyboard.press("Enter");
  const back = dialog.getByRole("button", { name: "Back to results" });
  await expect(back).toBeFocused();
  await expect(dialog.getByRole("heading", { name: title })).toHaveCount(1);
  await expect(dialog.locator("time")).toHaveAttribute(
    "datetime",
    detail.releasedAt,
  );
  await expect(dialog.locator("time")).toHaveText("February 3, 2001");
  await expect(dialog.getByText(detail.overview)).toBeVisible();
  await expect(
    dialog.getByRole("list", { name: "Genres" }).getByRole("listitem"),
  ).toHaveText(detail.genres);
  await expect(
    dialog.getByRole("list", { name: "Platforms" }).getByRole("listitem"),
  ).toHaveText(detail.platforms);
  await expect(dialog.getByText("fixture-store-id")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Add to Xbox / PlayStation" }),
  ).toBeDisabled();
  const cover = dialog.getByRole("img", { name: "Aster Vale poster" });
  await expect(cover).toHaveAttribute(
    "src",
    /t_(?:cover_big(?:_2x)?|1080p)\/co_canonical\.jpg$/,
  );
  await expect(cover).toHaveAttribute("loading", "eager");
  await expect(cover).not.toHaveAttribute("data-artwork-pending", "true");
  const backdrop = dialog.locator(".tmdb-backdrop img");
  await expect(backdrop).toHaveAttribute(
    "src",
    /t_(?:720p|1080p)\/ar_canonical\.jpg$/,
  );
  for (const artwork of [cover, backdrop]) {
    await expect
      .poll(() => artwork.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
  }
  const initialDetailImages = await Promise.all(
    [cover, backdrop].map((artwork) =>
      artwork.evaluate(
        (img: HTMLImageElement) => new URL(img.currentSrc).pathname,
      ),
    ),
  );
  for (const path of initialDetailImages) {
    expect(imageRequests.filter((request) => request === path)).toHaveLength(1);
  }
  await info.attach("search-and-detail-artwork", {
    body: JSON.stringify({ searchImage, initialDetailImages, imageRequests }),
    contentType: "application/json",
  });
  await expect(dialog.locator(".artwork-flight")).toHaveCount(0);
  expect(details).toEqual(["713"]);

  await page.goBack();
  await expect(card).toBeFocused();
  await expect(input).toHaveValue("Observatory");
  await expect(category).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByText("Page 2", { exact: true })).toBeVisible();
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(scroll);
  await page.goForward();
  await expect(back).toBeFocused();
  await expect(cover).toBeVisible();
  const originalViewport = page.viewportSize()!;
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(
      dialog.getByRole("button", { name: "Close dialog" }),
    ).toBeInViewport();
    expect(
      await scroller.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(`igdb-details-${width}x${height}.png`),
    });
  }
  await page.setViewportSize(originalViewport);
  await page.keyboard.press("Escape");
  await expect(card).toBeFocused();
  await card.press("Space");
  await expect(back).toBeFocused();
  await back.click();
  await expect(card).toBeFocused();
  await card.press("Enter");
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await expect(trigger).toBeFocused();
  expect(searches).toEqual(["1", "2"]);
  expect(writes).toEqual([]);
});

test("IGDB details ignore obsolete requests and distinguish missing metadata and failures", async ({
  context,
  page,
}, info) => {
  await setupArchive(context);
  const cases = [
    { id: 1, title: "Slow game" },
    { id: 2, title: "Sparse game" },
    { id: 3, title: "Broken artwork" },
    { id: 4, title: "Unavailable game" },
    { id: 5, title: "Expired session" },
    { id: 6, title: "Access denied" },
    { id: 7, title: "Rate limited" },
    { id: 8, title: "Network failure" },
    { id: 9, title: "Wrong ID" },
  ];
  let unblock!: () => void;
  let completed!: () => void;
  const slow = new Promise<void>((resolve) => {
    unblock = resolve;
  });
  const slowCompleted = new Promise<void>((resolve) => {
    completed = resolve;
  });
  await context.route("https://images.igdb.com/**", (route) => route.abort());
  await context.route("**/functions/v1/igdb?**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const empty = { releasedAt: null, cover: null };
    if (params.get("op") === "search")
      return route.fulfill({
        json: {
          page: 1,
          hasMore: false,
          results: cases.map((game) => ({ ...game, ...empty })),
        },
      });
    const id = Number(params.get("id"));
    const data = {
      ...cases[id - 1],
      ...empty,
      overview: null,
      artwork: null,
      genres: [],
      platforms: [],
      externalGames: [],
    };
    if (id === 1) {
      await slow;
      await route
        .fulfill({ json: { ...data, title: "Obsolete detail" } })
        .catch(() => undefined);
      completed();
      return;
    }
    const status = (
      { 4: 404, 5: 401, 6: 403, 7: 429 } as Record<number, number>
    )[id];
    if (status)
      return route.fulfill({
        status,
        headers: {
          "retry-after": "9",
          "access-control-expose-headers": "retry-after",
        },
        json: { error: "fixture" },
      });
    if (id === 8) return route.abort("failed");
    return route.fulfill({
      json:
        id === 3
          ? { ...data, cover: "co_broken", artwork: "ar_broken" }
          : id === 9
            ? { ...data, id: 99 }
            : data,
    });
  });
  await login(page);
  await page
    .getByRole("button", { name: "Search collection", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox").fill("fixture");
  const select = (name: string) =>
    dialog.getByRole("button", { name: name + " · Year unknown" });
  const requested = page.waitForRequest((req) =>
    req.url().includes("igdb?op=details&id=1"),
  );
  await select("Slow game").click();
  await requested;
  await expect(dialog.getByRole("status")).toContainText(
    "Loading IGDB details for Slow game",
  );
  const aborted = page.waitForEvent("requestfailed", (req) =>
    req.url().includes("igdb?op=details&id=1"),
  );
  const back = dialog.getByRole("button", { name: "Back to results" });
  await back.click();
  await select("Sparse game").click();
  await expect(dialog.getByText("No overview available.")).toBeVisible();
  await aborted;
  unblock();
  await slowCompleted;
  await expect(dialog.getByText("Obsolete detail")).toHaveCount(0);
  await expect(dialog.locator(".search-detail .poster-fallback")).toBeVisible();
  await expect(dialog.locator("time, .tmdb-backdrop")).toHaveCount(0);
  await expect(
    dialog.getByRole("list", { name: /genres|platforms/i }),
  ).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("igdb-details-sparse.png") });
  await back.click();
  await select("Broken artwork").click();
  await expect(dialog.locator(".search-detail .poster-fallback")).toBeVisible();
  await expect(dialog.locator(".tmdb-backdrop")).toHaveCount(0);
  await back.click();
  await select("Unavailable game").click();
  await expect(dialog.getByRole("status")).toHaveText(
    "This game is no longer available in the IGDB catalog.",
  );
  await back.click();
  for (const [name, message] of [
    ["Expired session", "Sign in again"],
    ["Access denied", "Owner authorization is required"],
    ["Rate limited", "Try again in 9s."],
    ["Network failure", "Game details are temporarily unavailable"],
    ["Wrong ID", "IGDB returned a different game"],
  ] as const) {
    await select(name).click();
    await expect(dialog.getByRole("alert")).toContainText(message);
    await back.click();
    await expect(select(name)).toBeFocused();
  }
});
