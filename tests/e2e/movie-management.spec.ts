import { waitForOpening } from "./opening";
import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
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

type StoredEntry = {
  id: string;
  kind: "movie" | "tv" | "game";
  title: string;
  status: string;
  added_at: string;
  primary_provider: string;
  primary_external_id: string;
};

type StoredMetadata = {
  entry_id: string;
  kind: "movie" | "tv";
  provider: "tmdb";
  external_id: string;
  original_title: string | null;
  release_date: string | null;
  overview: string | null;
  runtime: number | null;
  poster_path: string | null;
  backdrop_path: string | null;
  genres: { id: number; name: string }[];
};

async function setupMovieFixture(
  context: BrowserContext,
  options: {
    failUpdate?: boolean;
    empty?: boolean;
    missingArtwork?: boolean;
    failBackdrop?: boolean;
    watchingShow?: boolean;
    alienRecent?: boolean;
    longTitle?: boolean;
  } = {},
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

  const storedEntries: StoredEntry[] = options.empty
    ? []
    : [
        ...(options.alienRecent
          ? [
              {
                id: "entry-alien-romulus",
                kind: "movie" as const,
                title: "Alien: Romulus",
                status: "Watchlist",
                added_at: "2026-03-01T00:00:00Z",
                primary_provider: "tmdb",
                primary_external_id: "945961",
              },
            ]
          : []),
        ...(options.watchingShow
          ? [
              {
                id: "entry-severance",
                kind: "tv" as const,
                title: "Severance",
                status: "Watching",
                added_at: "2026-02-01T00:00:00Z",
                primary_provider: "tmdb",
                primary_external_id: "95396",
              },
              ...(options.longTitle
                ? [
                    {
                      id: "fixture-tv-watchlist",
                      kind: "tv" as const,
                      title: "The Night Archive",
                      status: "Watchlist",
                      added_at: "2026-01-15T00:00:00Z",
                      primary_provider: "tmdb",
                      primary_external_id: "889900",
                    },
                  ]
                : []),
            ]
          : []),
        {
          id: "entry-solaris-1972",
          kind: "movie",
          title: options.longTitle
            ? "The Extraordinary Adventures of a Very Long Film Title"
            : "Solaris",
          status: options.missingArtwork ? "Watchlist" : "Watched",
          added_at: "2026-01-01T00:00:00Z",
          primary_provider: "tmdb",
          primary_external_id: "593",
        },
      ];
  const storedMetadata: StoredMetadata[] = options.empty
    ? []
    : [
        ...(options.alienRecent
          ? [
              {
                entry_id: "entry-alien-romulus",
                kind: "movie" as const,
                provider: "tmdb" as const,
                external_id: "945961",
                original_title: null,
                release_date: "2024-08-16",
                overview:
                  "After fleeing a distant colony, a young crew searches an abandoned station for a way home. Their rescue mission becomes a desperate fight for survival in the dark. With every corridor sealed and every signal unanswered, the crew must decide whether to trust one another or the machinery that controls the station. The journey home grows more distant as the station reveals the cost of its silence.",
                runtime: 119,
                poster_path: "/alien-romulus.jpg",
                backdrop_path: "/alien-romulus-bg.jpg",
                genres: [{ id: 27, name: "Horror" }],
              },
            ]
          : []),
        ...(options.watchingShow
          ? [
              {
                entry_id: "entry-severance",
                kind: "tv" as const,
                provider: "tmdb" as const,
                external_id: "95396",
                original_title: null,
                release_date: "2022-02-18",
                overview: "Mark leads a team of office workers.",
                runtime: null,
                poster_path: "/severance.jpg",
                backdrop_path: "/severance-bg.jpg",
                genres: [{ id: 18, name: "Drama" }],
              },
              ...(options.longTitle
                ? [
                    {
                      entry_id: "fixture-tv-watchlist",
                      kind: "tv" as const,
                      provider: "tmdb" as const,
                      external_id: "889900",
                      original_title: null,
                      release_date: "2025-01-01",
                      overview: null,
                      runtime: null,
                      poster_path: null,
                      backdrop_path: null,
                      genres: [],
                    },
                  ]
                : []),
            ]
          : []),
        {
          entry_id: "entry-solaris-1972",
          kind: "movie",
          provider: "tmdb",
          external_id: "593",
          original_title: "Солярис",
          release_date: "1972-03-20",
          overview: "A psychologist is sent to a space station.",
          runtime: 167,
          poster_path: options.missingArtwork ? null : "/solaris1972.jpg",
          backdrop_path: options.missingArtwork ? null : "/solaris1972-bg.jpg",
          genres: [{ id: 18, name: "Drama" }],
        },
      ];
  let catalogCalls = 0;

  await context.route("https://image.tmdb.org/**", (route) => {
    if (options.failBackdrop && route.request().url().includes("w780")) {
      return route.fulfill({ status: 404, body: "Missing backdrop" });
    }
    const requestUrl = route.request().url();
    const backdrop = requestUrl.includes("-bg.");
    const alienPoster = requestUrl.includes("/alien-romulus.jpg");
    return route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: backdrop
        ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 280"><rect width="640" height="280" fill="#8fa9ac"/><path d="M0 0L260 100V194L0 280Z" fill="#43565d"/><path d="M640 0L380 100V194L640 280Z" fill="#596b70"/><path d="M260 194H380L640 280H0Z" fill="#73888d"/><path d="M270 54h100m-90 22h80m-69 15h58" stroke="#f5f5f5" stroke-width="5"/><path d="M314 186v-31q0-12 8-12t8 12v31" fill="#151d22"/></svg>'
        : alienPoster
          ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="#a80d20"/><circle cx="104" cy="110" r="60" fill="#3a1119"/><path d="M20 260 90 132l84 128Z" fill="#220d12"/></svg>'
          : '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="#182329"/><circle cx="125" cy="111" r="52" fill="#b26350"/><path d="M0 220l83-72 117 74v78H0Z" fill="#374b55"/><path d="M0 264l102-60 98 35v61H0Z" fill="#11191f"/></svg>',
    });
  });

  await context.route("https://fixture.supabase.co/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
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

    if (path.endsWith("/collection_entries")) {
      if (req.method() === "GET") {
        return route.fulfill({ status: 200, json: storedEntries });
      }
      if (req.method() === "PATCH") {
        if (options.failUpdate) {
          return route.fulfill({
            status: 500,
            json: { message: "Database error" },
          });
        }
        const idFilter = url.searchParams.get("id")?.replace("eq.", "");
        const body = req.postDataJSON() as { status: string };
        const target = storedEntries.find((e) => e.id === idFilter);
        if (!target) return route.fulfill({ status: 404, json: {} });
        target.status = body.status;
        return route.fulfill({ status: 200, json: target });
      }
      if (req.method() === "DELETE") {
        const idFilter = url.searchParams.get("id")?.replace("eq.", "");
        const idx = storedEntries.findIndex((e) => e.id === idFilter);
        if (idx === -1) return route.fulfill({ status: 404, json: {} });
        const [removed] = storedEntries.splice(idx, 1);
        const mIdx = storedMetadata.findIndex((m) => m.entry_id === idFilter);
        if (mIdx !== -1) storedMetadata.splice(mIdx, 1);
        return route.fulfill({ status: 200, json: removed });
      }
    }

    if (path.endsWith("/external_identifiers")) {
      return route.fulfill({ status: 200, json: [] });
    }
    if (path.endsWith("/season_progress")) {
      return route.fulfill({ status: 200, json: [] });
    }
    if (path.endsWith("/tmdb_metadata")) {
      return route.fulfill({ status: 200, json: storedMetadata });
    }

    if (path.endsWith("/save_tmdb_details")) {
      const payload = req.postDataJSON() as {
        p_details: {
          id: number;
          kind: "movie";
          title: string;
          originalTitle: string | null;
          date: string | null;
          overview: string | null;
          runtime: number | null;
          poster: string | null;
          backdrop: string | null;
          genres: { id: number; name: string }[];
        };
        p_status: string;
      };
      const extId = String(payload.p_details.id);
      if (
        storedEntries.some(
          (e) =>
            e.kind === "movie" &&
            e.primary_provider === "tmdb" &&
            e.primary_external_id === extId,
        )
      ) {
        return route.fulfill({
          status: 409,
          json: { code: "23505", message: "duplicate" },
        });
      }
      const newId = `entry-${extId}`;
      storedEntries.unshift({
        id: newId,
        kind: "movie",
        title: payload.p_details.title,
        status: payload.p_status,
        added_at: "2026-02-01T00:00:00Z",
        primary_provider: "tmdb",
        primary_external_id: extId,
      });
      storedMetadata.push({
        entry_id: newId,
        kind: "movie",
        provider: "tmdb",
        external_id: extId,
        original_title: payload.p_details.originalTitle,
        release_date: payload.p_details.date,
        overview: payload.p_details.overview,
        runtime: payload.p_details.runtime,
        poster_path: payload.p_details.poster,
        backdrop_path: payload.p_details.backdrop,
        genres: payload.p_details.genres,
      });
      return route.fulfill({ status: 200, json: newId });
    }

    if (path.endsWith("/functions/v1/tmdb")) {
      catalogCalls++;
      const op = url.searchParams.get("op");
      const kind = url.searchParams.get("kind");
      const id = Number(url.searchParams.get("id") ?? "0");
      if (op === "search" && kind === "movie") {
        if (url.searchParams.get("query")?.toLowerCase().includes("alien")) {
          return route.fulfill({
            status: 200,
            json: {
              page: 1,
              totalPages: 1,
              results: [
                {
                  kind: "movie",
                  id: 945961,
                  title: "Alien: Romulus",
                  originalTitle: null,
                  date: "2024-08-16",
                  year: 2024,
                  overview: "A young crew searches an abandoned station.",
                  poster: "/alien-romulus.jpg",
                  backdrop: "/alien-romulus-bg.jpg",
                  genreIds: [27],
                },
              ],
            },
          });
        }
        return route.fulfill({
          status: 200,
          json: {
            page: 1,
            totalPages: 1,
            results: [
              {
                kind: "movie",
                id: 593,
                title: "Solaris",
                originalTitle: "Солярис",
                date: "1972-03-20",
                year: 1972,
                overview: "A psychologist is sent to a space station.",
                poster: "/solaris1972.jpg",
                backdrop: "/solaris1972-bg.jpg",
                genreIds: [18],
              },
              {
                kind: "movie",
                id: 2103,
                title: "Solaris",
                originalTitle: null,
                date: "2002-11-27",
                year: 2002,
                overview: "A remake set on Prometheus.",
                poster: "/solaris2002.jpg",
                backdrop: "/solaris2002-bg.jpg",
                genreIds: [18],
              },
            ],
          },
        });
      }
      if (op === "search" && kind === "tv") {
        return route.fulfill({
          status: 200,
          json: { page: 1, totalPages: 1, results: [] },
        });
      }
      if (op === "details" && kind === "movie") {
        if (id === 945961) {
          return route.fulfill({
            status: 200,
            json: {
              kind: "movie",
              id,
              title: "Alien: Romulus",
              originalTitle: null,
              date: "2024-08-16",
              year: 2024,
              overview:
                "After fleeing a distant colony, a young crew searches an abandoned station for a way home. Their rescue mission becomes a desperate fight for survival in the dark. With every corridor sealed and every signal unanswered, the crew must decide whether to trust one another or the machinery that controls the station. The journey home grows more distant as the station reveals the cost of its silence.",
              poster: "/alien-romulus.jpg",
              backdrop: "/alien-romulus-bg.jpg",
              genreIds: [27],
              genres: [{ id: 27, name: "Horror" }],
              runtime: 119,
              seasons: [],
            },
          });
        }
        const isRemake = id === 2103;
        return route.fulfill({
          status: 200,
          json: {
            kind: "movie",
            id,
            title: "Solaris",
            originalTitle: isRemake ? null : "Солярис",
            date: isRemake ? "2002-11-27" : "1972-03-20",
            year: isRemake ? 2002 : 1972,
            overview: isRemake
              ? "A remake set on Prometheus."
              : "A psychologist is sent to a space station.",
            poster: isRemake ? "/solaris2002.jpg" : "/solaris1972.jpg",
            backdrop: isRemake ? "/solaris2002-bg.jpg" : "/solaris1972-bg.jpg",
            genreIds: [18],
            genres: [{ id: 18, name: "Drama" }],
            runtime: isRemake ? 99 : 167,
            seasons: [],
          },
        });
      }
      if (op === "details" && kind === "tv" && id === 95396) {
        return route.fulfill({
          status: 200,
          json: {
            kind: "tv",
            id,
            title: "Severance",
            originalTitle: null,
            date: "2022-02-18",
            year: 2022,
            overview: "Mark leads a team of office workers.",
            poster: "/severance.jpg",
            backdrop: "/severance-bg.jpg",
            genreIds: [18, 9648, 10765],
            genres: [
              { id: 18, name: "Drama" },
              { id: 9648, name: "Mystery" },
              { id: 10765, name: "Sci-Fi & Fantasy" },
            ],
            runtime: null,
            seasons: [],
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
    if (path === "/functions/v1/vault-push") {
      expect(route.request().method()).toBe("POST");
      expect(route.request().postDataJSON()).toEqual({ action: "config" });
      return route.fulfill({ json: { key: null } });
    }
    throw new Error("Unexpected fixture request: " + path);
  });
  return () => catalogCalls;
}

async function login(page: Page) {
  await page.goto(base);
  await waitForOpening(page);
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await page.waitForURL("https://fixture.supabase.co/auth/v1/authorize**");
  await page.goto(base + "?code=fixture-code");
  await waitForOpening(page);
}

test("add identical-title movie with different TMDB ID, change status, remove with confirmation", async ({
  page,
  context,
}, info) => {
  // This long CRUD flow tests media state, not the route or Core animations.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setupMovieFixture(context);
  await login(page);
  await expect(page.locator(".metrics b")).toHaveText(["1", "0", "0", "0"]);
  await expect(page.locator(".metrics a")).toHaveText([
    "1 Movie",
    "0 TV Shows",
    "0 Steam Games",
    "0 Perfect Games",
  ]);

  await page
    .getByRole("button", { name: "Search collection", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Movies", exact: true }).click();
  await dialog.getByRole("searchbox").fill("Solaris");

  // 1972 Solaris is in archive; 2002 Solaris (same title, different TMDB ID) has quick-add actions
  await expect(dialog.getByText("In archive")).toHaveCount(1);
  const addGroup = dialog.getByRole("group", { name: "Add Solaris" });
  await addGroup.getByRole("button", { name: "+ Watchlist" }).click();

  await expect(dialog.getByText('"Solaris" added to Watchlist.')).toBeVisible();
  await expect(dialog.getByText("In archive")).toHaveCount(2);

  await dialog.getByRole("button", { name: "Close dialog" }).click();

  // Dashboard metrics synchronized
  await expect(page.locator(".metrics b")).toHaveText(["2", "0", "0", "0"]);
  await expect(page.locator(".metrics a")).toHaveText([
    "2 Movies",
    "0 TV Shows",
    "0 Steam Games",
    "0 Perfect Games",
  ]);

  await page.screenshot({
    path: info.outputPath("dashboard-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("dashboard-iphone.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.locator(".queue-watching .feature-art img")).toHaveCount(0);
  await expect(page.locator(".queue-watching")).toContainText(
    "No titles in this queue.",
  );
  const watchlist = page.locator(".queue-watchlist");
  await expectLoadedArtwork(
    watchlist.getByRole("button", { name: /Solaris Watchlist/ }),
    "solaris2002.jpg",
  );
  await watchlist.getByRole("button", { name: /Solaris Watchlist/ }).click();
  const dashboardDetail = page.getByRole("dialog");
  await expect(dashboardDetail.getByText("1 h 39 min")).toBeVisible();
  await dashboardDetail.getByRole("button", { name: "Close dialog" }).click();

  // Navigate to Movies view, verify saved posters & filtering
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Movies" })
    .click();
  await page.screenshot({ path: info.outputPath("movies-grid-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  const controls = await page
    .locator(".collection-tools")
    .evaluate((element) => {
      const filters = element
        .querySelector('select[aria-label="Filter by status"]')!
        .getBoundingClientRect();
      const sort = element
        .querySelector('select[aria-label="Sort titles"]')!
        .getBoundingClientRect();
      return {
        filterTop: filters.top,
        sortTop: sort.top,
        columns: getComputedStyle(
          element.parentElement!.querySelector(".media-grid")!,
        ).gridTemplateColumns.split(" ").length,
      };
    });
  expect(Math.abs(controls.filterTop - controls.sortTop)).toBeLessThan(8);
  expect(controls.columns).toBe(2);
  await expect(page.locator(".archive-nav")).toHaveCSS("position", "fixed");
  await page.screenshot({ path: info.outputPath("movies-grid-iphone.png") });
  await page.setViewportSize({ width: 1280, height: 720 });

  await page
    .getByRole("combobox", { name: "Filter by status" })
    .selectOption("Watchlist");
  await page.getByRole("button", { name: /Solaris Watchlist/ }).click();

  const detail = page.getByRole("dialog");
  await expect(detail.getByText("1 h 39 min")).toBeVisible();

  // Change status to Watched
  await detail
    .getByRole("group", { name: "Movie status" })
    .getByRole("button", { name: "Watched", exact: true })
    .click();
  await expect(detail.getByText("Status updated to Watched.")).toBeVisible();
  await expect(detail.getByText("In archive · Watched")).toBeVisible();

  await detail.getByRole("button", { name: "Close dialog" }).click();
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Overview" })
    .click();
  await expect(page.locator(".metrics b")).toHaveText(["2", "0", "0", "0"]);
  await expect(
    page.locator(".queue-watchlist").getByText("No titles in this queue."),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Movies" })
    .click();
  await page.getByRole("button", { name: /Solaris Watched · 2002/ }).click();
  await expect(detail.getByText("1 h 39 min")).toBeVisible();

  // Remove with explicit confirmation (Cancel keeps it, Confirm removal deletes it)
  await detail.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(
    detail.getByText(/Remove .*Solaris.* from your archive\?/),
  ).toBeVisible();
  await detail.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    detail.getByText(/Remove .*Solaris.* from your archive\?/),
  ).toHaveCount(0);

  await detail.getByRole("button", { name: "Remove", exact: true }).click();
  await detail
    .getByRole("button", { name: "Confirm removal", exact: true })
    .click();

  await expect(detail).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Overview" })
    .click();
  await expect(page.locator(".metrics b")).toHaveText(["1", "0", "0", "0"]);
  await expect(
    page.locator(".queue-watchlist").getByText("No titles in this queue."),
  ).toBeVisible();
});

test("dashboard uses saved watching-show art and opens its detail without a catalog load", async ({
  page,
  context,
}, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const catalogCalls = await setupMovieFixture(context, {
    watchingShow: true,
  });
  await login(page);

  await expect(page.locator(".metrics a")).toHaveText([
    "1 Movie",
    "1 TV Show",
    "0 Steam Games",
    "0 Perfect Games",
  ]);
  await expect(page.locator(".feature-art img")).toHaveAttribute(
    "src",
    /severance-bg\.jpg/,
  );
  const queue = page.locator(".queue-watching");
  await expect(
    page.getByRole("heading", { name: "Recently Added" }),
  ).toHaveCount(0);
  expect(catalogCalls()).toBe(0);

  for (const [width, height] of [
    [1672, 941],
    [1440, 900],
    [1280, 720],
    [390, 844],
    [375, 667],
    [426, 923],
  ] as const) {
    await page.setViewportSize({ width, height });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(`dashboard-${width}x${height}.png`),
    });
  }
  await queue.getByRole("button", { name: /Severance Watching/ }).click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByText("In archive · Watching")).toBeVisible();
  expect(catalogCalls()).toBe(1);
});

test("Alien detail keeps canonical poster and backdrop from every entry point", async ({
  page,
  context,
}, info) => {
  await setupMovieFixture(context, { alienRecent: true });
  await login(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const detail = page.getByRole("dialog", { name: "Alien: Romulus" });

  async function expectCanonicalArtwork(surface = detail) {
    const poster = surface.locator(".tmdb-detail-poster img");
    const backdrop = surface.locator(".tmdb-backdrop img");
    await expect(poster).toHaveAttribute("src", /\/w500\/alien-romulus\.jpg$/);
    await expect(backdrop).toHaveAttribute(
      "src",
      /\/w780\/alien-romulus-bg\.jpg$/,
    );
    await expect(poster).toHaveCount(1);
    await expect(backdrop).toHaveCount(1);
    await expect(surface.locator(".detail-opening-art")).toHaveCount(0);
  }

  await page
    .locator(".queue-watchlist")
    .getByRole("button", { name: /Alien: Romulus/ })
    .click();
  await expectCanonicalArtwork();
  await page.waitForTimeout(320);
  await page.screenshot({
    path: info.outputPath("alien-dashboard-detail-1440x900.png"),
  });
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);

  await page.setViewportSize({ width: 375, height: 667 });
  await page
    .locator(".queue-watchlist")
    .getByRole("button", { name: /Alien: Romulus/ })
    .click();
  await expectCanonicalArtwork();
  await detail.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(
    detail.getByRole("heading", { name: "Alien: Romulus", level: 2 }),
  ).toBeInViewport();
  await expect(
    detail.getByRole("button", { name: "Close dialog" }),
  ).toBeInViewport();
  expect(
    await detail.evaluate((element) => {
      const heading = element
        .querySelector("header h2")!
        .getBoundingClientRect();
      const topElement = document.elementFromPoint(
        heading.left + heading.width / 2,
        heading.top + heading.height / 2,
      );
      return topElement?.closest(".cinematic-detail") === element;
    }),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("alien-detail-iphone-scrolled.png"),
  });
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 720 });

  await page
    .locator(".queue-watchlist")
    .getByRole("button", { name: /Alien: Romulus/ })
    .click();
  await expectCanonicalArtwork();
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);

  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Movies" })
    .click();
  await page
    .locator(".media-grid")
    .getByRole("button", { name: /Alien: Romulus Watchlist/ })
    .click();
  await expectCanonicalArtwork();
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);

  await page.getByRole("button", { name: "Search collection" }).click();
  await page.getByRole("searchbox", { name: "Search titles" }).fill("Alien");
  const catalogResult = page
    .locator(".tmdb-card-trigger")
    .filter({ hasText: "Alien: Romulus" });
  await expect(catalogResult).toBeVisible();
  await catalogResult.click();
  await expectCanonicalArtwork(page.locator(".search-detail"));
  await expect(page.locator(".artwork-flight")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("alien-search-detail.png") });
});

test("missing and unavailable overview artwork use non-provider fallbacks", async ({
  page,
  context,
}) => {
  await setupMovieFixture(context, { missingArtwork: true });
  await login(page);

  await expect(page.locator(".feature-art img")).toHaveCount(0);
  await expect(
    page.locator(".queue-watchlist .editorial-art .poster-fallback span"),
  ).toHaveText("Solaris");
  await expect(
    page.locator('.core[data-core-variant="overview"]'),
  ).toBeVisible();

  await setupMovieFixture(context, { failBackdrop: true, watchingShow: true });
  await page.reload();
  await expect(page.locator(".feature-art img")).toHaveCount(0);
  expect(
    await page.locator(".feature-art").evaluate((element) => {
      const image = getComputedStyle(element).backgroundImage;
      return image !== "none" && !image.includes("image.tmdb.org");
    }),
  ).toBe(true);
  await page
    .locator(".queue-watching")
    .getByRole("button", { name: /Severance/ })
    .click();
  const detail = page.getByRole("dialog", { name: "Severance" });
  await expect(detail.locator(".tmdb-detail-poster img")).toHaveAttribute(
    "src",
    /severance\.jpg$/,
  );
  await expect(detail.locator(".tmdb-backdrop")).toHaveCount(0);
});

test("empty dashboard keeps the static gateway and plural zero counts", async ({
  page,
  context,
}, info) => {
  await setupMovieFixture(context, { empty: true });
  await login(page);

  await expect(page.locator(".feature-art img")).toHaveCount(0);
  await expect(page.locator(".metrics b")).toHaveText(["0", "0", "0", "0"]);
  await expect(page.locator(".metrics a")).toHaveText([
    "0 Movies",
    "0 TV Shows",
    "0 Steam Games",
    "0 Perfect Games",
  ]);
  await expect(
    page.getByRole("heading", { name: "Recently Added" }),
  ).toHaveCount(0);
  await expect(
    page.locator(".dashboard-program").getByText("No titles in this queue."),
  ).toHaveCount(4);
  await page.screenshot({
    path: info.outputPath("dashboard-empty-1440x900.png"),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: info.outputPath("dashboard-empty-390x844.png"),
  });
});

test("long gallery titles wrap without horizontal overflow on narrow phones", async ({
  page,
  context,
}, info) => {
  await setupMovieFixture(context, { longTitle: true, watchingShow: true });
  await login(page);
  await page.setViewportSize({ width: 375, height: 667 });
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Movies" })
    .click();
  const title = page.getByRole("button", {
    name: /The Extraordinary Adventures of a Very Long Film Title Watched/,
  });
  await expect(title).toBeVisible();
  expect(
    await title.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await title.click();
  const detail = page.getByRole("dialog");
  await expect(
    detail.getByRole("button", { name: "Close dialog" }),
  ).toBeInViewport();
  expect(await detail.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "TV Shows" })
    .click();
  const tvControls = await page
    .locator(".collection-tools")
    .evaluate((element) => {
      const filters = element
        .querySelector('select[aria-label="Filter by status"]')!
        .getBoundingClientRect();
      const sort = element
        .querySelector('select[aria-label="Sort titles"]')!
        .getBoundingClientRect();
      return { filterTop: filters.top, sortTop: sort.top };
    });
  expect(Math.abs(tvControls.filterTop - tvControls.sortTop)).toBeLessThan(8);
  await expect(page.locator(".media-grid .media-tile")).toHaveCount(2);
  await expectLoadedArtwork(
    page
      .locator(".media-grid")
      .getByRole("button", { name: /Severance Watching/ }),
    "severance-bg.jpg",
  );
  await page.screenshot({ path: info.outputPath("two-show-gallery-375.png") });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: info.outputPath("two-show-gallery-1440.png") });
});

test("failed movie status mutation shows accessible error without corrupting state", async ({
  page,
  context,
}) => {
  await setupMovieFixture(context, { failUpdate: true });
  await login(page);

  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Movies" })
    .click();
  await page.getByRole("button", { name: /Solaris Watched/ }).click();

  const detail = page.getByRole("dialog");
  await detail
    .getByRole("group", { name: "Movie status" })
    .getByRole("button", { name: "Watchlist", exact: true })
    .click();

  await expect(detail.getByRole("alert")).toContainText(
    "Unable to update your archive right now.",
  );
  await expect(detail.getByText("In archive · Watched")).toBeVisible();
});

test("Core print survives unavailable WebGL and mobile navigation", async ({
  page,
  context,
}, info) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value: function (type: string, ...args: unknown[]) {
        return type === "webgl"
          ? null
          : Reflect.apply(original, this, [type, ...args]);
      },
    });
  });
  await setupMovieFixture(context, { watchingShow: true });
  await login(page);
  const print = page.locator(".core-print");
  await expect(print).toBeVisible();
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [375, 667],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(print).toBeVisible();
    await expect(page.locator(".core-surface")).toHaveAttribute(
      "data-renderer",
      "still",
    );
    await expect(page.locator(".core-live")).toBeHidden();
    expect(
      await print.evaluate((el: HTMLCanvasElement) => {
        const pixels = el
          .getContext("2d")!
          .getImageData(0, 0, el.width, el.height).data;
        return pixels.some(
          (channel, index) => index % 4 === 3 && channel !== 0,
        );
      }),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath("core-still-" + width + ".png"),
    });
  }
  await page.getByRole("button", { name: "Search collection" }).click();
  await expect(
    page.getByRole("searchbox", { name: "Search titles" }),
  ).toBeFocused();
});

test("desktop Core suspends, restores its context and reuses it across routes", async ({
  page,
  context,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Synthetic context loss uses Chromium's supported test extension.",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const original = WebGLRenderingContext.prototype.drawArrays;
    const observe = IntersectionObserver.prototype.observe;
    const draws: { time: number; count: number }[] = [];
    const contexts = new Set<WebGLRenderingContext>();
    const settings = { attached: [] as string[], draws: [] as string[] };
    Object.assign(window, {
      coreDraws: draws,
      coreContexts: contexts,
      coreSettings: settings,
    });
    IntersectionObserver.prototype.observe = function (target) {
      if (target.matches('[data-core-variant="settings"] .core-surface'))
        settings.attached.push(target.getAttribute("data-renderer") ?? "");
      observe.call(this, target);
    };
    WebGLRenderingContext.prototype.drawArrays = function (mode, first, count) {
      if (mode === this.POINTS) {
        draws.push({ time: performance.now(), count });
        contexts.add(this);
        if (this.canvas instanceof HTMLCanvasElement) {
          const slot = this.canvas.closest(
            '[data-core-variant="settings"] .core-surface',
          );
          if (slot)
            settings.draws.push(slot.getAttribute("data-renderer") ?? "");
        }
      }
      original.call(this, mode, first, count);
    };
  });
  await setupMovieFixture(context, { watchingShow: true });
  await login(page);
  const canvas = page.locator(".workspace .core-live");
  const surface = page.locator(".workspace .core-surface");
  const samples = () =>
    page.evaluate(
      () =>
        (window as unknown as { coreDraws: { time: number; count: number }[] })
          .coreDraws,
    );
  await expect(surface).toHaveAttribute("data-renderer", "live");
  const original = (await canvas.elementHandle())!;
  await page.evaluate(() =>
    (window as unknown as { coreContexts: Set<unknown> }).coreContexts.clear(),
  );
  await expect.poll(async () => (await samples()).at(-1)?.count).toBe(10260);
  const start = (await samples()).length;
  await page.waitForTimeout(1750);
  const steady = (await samples()).slice(start);
  expect(steady.length).toBeGreaterThan(4);
  expect(steady.length).toBeLessThanOrEqual(55);
  expect(new Set(steady.map(({ count }) => count))).toEqual(new Set([10260]));
  const dimensions = await canvas.evaluate((el: HTMLCanvasElement) => {
    const { width, height } = el.getBoundingClientRect();
    return {
      css: [Math.round(width), Math.round(height)],
      buffer: [el.width, el.height],
    };
  });
  console.log(
    "Overview / 1.75 s:",
    steady.length,
    "draws; 10260 points/draw",
    dimensions,
  );

  const assertSuspended = async () => {
    const before = (await samples()).length;
    await surface.dispatchEvent("pointermove", {
      pointerType: "mouse",
      clientX: 240,
      clientY: 120,
    });
    await page.waitForTimeout(250);
    expect((await samples()).length).toBe(before);
  };
  await surface.evaluate((el: HTMLElement) => {
    el.style.transform = "translateY(-200vh)";
  });
  await expect(surface).not.toBeInViewport();
  await page.waitForTimeout(120);
  await assertSuspended();
  await surface.evaluate((el: HTMLElement) =>
    el.style.removeProperty("transform"),
  );
  await expect(surface).toBeInViewport();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      value: true,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await assertSuspended();
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const loss = await canvas.evaluateHandle((el: HTMLCanvasElement) =>
    el.getContext("webgl")!.getExtension("WEBGL_lose_context")!,
  );
  await loss.evaluate((ext) => ext.loseContext());
  await expect(surface).toHaveAttribute("data-renderer", "still");
  await expect(page.locator(".core-print")).toBeVisible();
  await loss.evaluate((ext) => ext.restoreContext());
  await expect(surface).toHaveAttribute("data-renderer", "live");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(canvas).toBeHidden();
  await expect(page.locator(".core-print")).toBeVisible();
  await assertSuspended();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(canvas).toBeVisible();
  for (const hash of ["movie", "tv", "game", "movie"]) {
    await page.evaluate((route) => {
      location.hash = route;
    }, hash);
    await expect(page).toHaveURL(new RegExp("#" + hash + "$"));
    await expect(page.locator(".core-live")).toHaveCount(1);
  }
  await expect(
    page.locator('[data-core-variant="movies"] canvas.core-live'),
  ).toBeVisible();
  expect(
    await original.evaluate(
      (el) => el === document.querySelector(".core-live"),
    ),
  ).toBe(true);
  await expect.poll(async () => (await samples()).at(-1)?.count).toBe(8100);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { coreContexts: Set<unknown> }).coreContexts.size,
    ),
  ).toBe(1);

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.locator('[data-core-variant="settings"]')).toBeVisible();
  const settingsTrace = () =>
    page.evaluate(
      () =>
        (
          window as unknown as {
            coreSettings: { attached: string[]; draws: string[] };
          }
        ).coreSettings,
    );
  // Sample synchronously at registration, before asynchronous intersection
  // delivery. This catches false settlement even on a run that polls late.
  expect((await settingsTrace()).attached).toEqual(["pending"]);
  await expect(surface).toHaveAttribute("data-renderer", "still");
  await expect(page.locator(".core-print")).toBeVisible();
  expect(new Set((await settingsTrace()).draws)).toEqual(new Set(["morphing"]));
  const settledDraws = (await samples()).length;
  await page.setViewportSize({ width: 1400, height: 900 });
  await assertSuspended();
  expect((await samples()).length).toBe(settledDraws);
  await page.goBack();
  await expect(
    page.locator('[data-core-variant="movies"] canvas.core-live'),
  ).toBeVisible();
  await expect
    .poll(async () => (await samples()).length)
    .toBeGreaterThan(settledDraws);
  await page.goForward();
  const settings = page.locator('[data-core-variant="settings"]');
  await expect(settings.locator(".core-surface")).toHaveAttribute(
    "data-renderer",
    "still",
  );
  await expect(settings.locator(".core-print")).toBeVisible();
  await assertSuspended();
});

async function expectLoadedArtwork(tile: Locator, filename: string) {
  // Scroll the stable card before waiting for its lazy poster to select a source.
  // WebKit can reject decode() while the initial image request is being set up.
  await tile.scrollIntoViewIfNeeded();
  const image = tile.locator("img");
  await expect
    .poll(() =>
      image.evaluate((img: HTMLImageElement) =>
        img.complete && img.naturalWidth > 0
          ? new URL(img.currentSrc).pathname.split("/").pop()
          : null,
      ),
    )
    .toBe(filename);
}

test("gallery keeps artwork identity, dialog history and focus", async ({
  page,
  context,
}, info) => {
  await setupMovieFixture(context, { watchingShow: true });
  await login(page);
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Movies" })
    .click();
  const tile = page
    .locator(".media-grid")
    .getByRole("button", { name: /Solaris Watched/ });
  await expectLoadedArtwork(tile, "solaris1972.jpg");
  const dialog = page.getByRole("dialog", { name: "Solaris" });
  await page.evaluate(() => {
    const animate = Element.prototype.animate;
    Object.defineProperty(Element.prototype, "animate", {
      configurable: true,
      value: function (this: Element, ...args: Parameters<Element["animate"]>) {
        const animation = animate.apply(this, args);
        if (this.classList.contains("artwork-flight")) {
          this.setAttribute("data-flight", "captured");
          animation.pause();
          animation.currentTime = 85;
        }
        return animation;
      },
    });
  });
  const sequence = page.locator(".artwork-flight");
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [390, 844],
    [375, 667],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    // The flight deliberately cancels on resize. Let WebKit deliver the
    // emulated viewport change before exercising a stationary opening.
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((ready) =>
        requestAnimationFrame(() => requestAnimationFrame(() => ready())),
      );
    });
    await page.screenshot({ path: info.outputPath(`gallery-${width}.png`) });
    await tile.focus();
    const scroll = await page.evaluate(() => window.scrollY);
    await page.keyboard.press("Enter");
    await expect(
      dialog.getByRole("button", { name: "Close dialog" }),
    ).toBeFocused();
    await expect(dialog.locator(".tmdb-detail-poster img")).toHaveAttribute(
      "src",
      /solaris1972\.jpg/,
    );
    await expect(sequence).toHaveAttribute("data-flight", "captured");
    await expect(sequence).toHaveAttribute("src", /solaris1972\.jpg/);
    if (width === 1440)
      await page.screenshot({ path: info.outputPath("gallery-flight.png") });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(sequence).toHaveCount(0);
    await expect(dialog.getByText("2 h 47 min")).toBeVisible();
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await page.screenshot({ path: info.outputPath(`detail-${width}.png`) });
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    await expect(tile).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll);
  }
  await tile.click();
  await expect(dialog).toBeVisible();
  await expect(sequence).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "TV Shows" })
    .click();
  const show = page
    .locator(".media-grid")
    .getByRole("button", { name: /Severance Watching/ });
  await expectLoadedArtwork(show, "severance-bg.jpg");
  await show.click();
  const tv = page.getByRole("dialog", { name: "Severance" });
  await expect(tv.locator(".tmdb-detail-poster img")).toHaveAttribute(
    "src",
    /severance\.jpg/,
  );
  await tv.getByRole("button", { name: "Close dialog" }).click();
  await expect(tv).toHaveCount(0);
  await expect(sequence).toHaveCount(0);

  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Overview" })
    .click();
  const featured = page.locator(".queue-watching").getByRole("button", {
    name: /Severance Watching/,
  });
  await expectLoadedArtwork(featured, "severance-bg.jpg");
  await page.evaluate(() => {
    Object.defineProperty(Element.prototype, "animate", {
      value: undefined,
      configurable: true,
    });
    window.scrollTo(0, 160);
  });
  // The new rail sits below the full-height hero and linked metrics.
  await featured.scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => window.scrollY);
  expect(scroll).toBeGreaterThan(0);
  await featured.click();
  await expect(tv.locator(".tmdb-backdrop img")).toHaveAttribute(
    "src",
    /severance-bg\.jpg/,
  );
  await expect(sequence).toHaveCount(0);
  await page.goBack();
  await expect(tv).toHaveCount(0);
  await expect(featured).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll);
});

test("archive status has its own row in movie and TV details", async ({
  page,
  context,
}, info) => {
  await setupMovieFixture(context, { longTitle: true, watchingShow: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page);
  for (const [section, title, status] of [
    ["Movies", /The Extraordinary Adventures/, "Watched"],
    ["TV Shows", /Severance/, "Watching"],
  ] as const) {
    await page
      .getByRole("navigation", { name: "Archive" })
      .getByRole("link", { name: section })
      .click();
    await page
      .locator(".media-grid")
      .getByRole("button", { name: title })
      .click();
    const dialog = page.getByRole("dialog");
    const badge = dialog.getByText("In archive · " + status);
    await expect(badge).toBeVisible();
    if (section === "TV Shows")
      await expect(dialog.getByText("Mystery")).toBeVisible();
    await expect(badge).toHaveCSS("position", "static");
    const top = await badge.evaluate((el) => el.getBoundingClientRect().top);
    const genresBottom = await dialog
      .getByRole("list", { name: "Genres" })
      .evaluate((el) => el.getBoundingClientRect().bottom);
    expect(top).toBeGreaterThan(genresBottom);
    const overlaps = await badge.evaluate((el) => {
      const row = el.getBoundingClientRect();
      return Array.from(
        el
          .closest("dialog")!
          .querySelectorAll(
            ".tmdb-detail-poster, .tmdb-facts, .tmdb-genres, .tmdb-overview, .movie-status-row",
          ),
      ).some((other) => {
        const rect = other.getBoundingClientRect();
        return (
          rect.left < row.right &&
          rect.right > row.left &&
          rect.top < row.bottom &&
          rect.bottom > row.top
        );
      });
    });
    expect(overlaps).toBe(false);
    await badge.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(status + ".png") });
    const remove = dialog.getByRole("button", { name: "Remove", exact: true });
    await remove.scrollIntoViewIfNeeded();
    await expect(remove).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
});
