import { expect, test, type BrowserContext, type Page } from "@playwright/test";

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
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#161410"/><text x="20" y="150" fill="#D4AF37" font-size="18">POSTER</text></svg>`,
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

    throw new Error("Unexpected fixture request: " + path);
  });
}

async function login(page: Page) {
  await page.goto(base);
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await page.waitForURL("https://fixture.supabase.co/auth/v1/authorize**");
  await page.goto(base + "?code=fixture-code");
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

  await page.getByRole("searchbox").fill("Solaris");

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
  await page.getByRole("searchbox").fill("ratelimit");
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
