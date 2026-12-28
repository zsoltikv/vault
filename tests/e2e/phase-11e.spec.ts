import { waitForOpening } from "./opening";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import type { CollectionEntry } from "../../src/services/collection";

const fixtureBase = "http://127.0.0.1:4174/vault/";
const timestamp = "2000-01-01T00:00:00Z";
const user = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "github" },
  user_metadata: {},
  created_at: timestamp,
};

const movies = [
  "Worlds Beneath Glass",
  "After the Last Signal",
  "The Silent River",
  "A House of Winter",
  "A Field Without Summer",
  "The Dark Meridian",
  "Paper Satellites",
  "The Quiet Hours",
];
const series = ["The Night Atlas", "North of Morning", "The Glass Coast"];

async function mockArchive(
  context: BrowserContext,
  large = false,
  retained = false,
  consoleSample = false,
) {
  const filmTitles = large
    ? Array.from({ length: 264 }, (_, index) =>
        index === 263
          ? "Z — A very long title with a missing artwork plate in the last archive batch"
          : "Archive film " + String(index + 1).padStart(3, "0"),
      )
    : movies;
  const entries: CollectionEntry[] = [
    ...filmTitles.map((title, index) => ({
      kind: "movie" as const,
      status: index % 2 ? ("Watchlist" as const) : ("Watched" as const),
      title,
      id: "movie-" + index,
      collection_context: "manual" as const,
      xbox_status: null,
      playstation_status: null,
      primary_provider: "tmdb",
      primary_external_id: String(100 + index),
      added_at: timestamp,
    })),
    ...series.map((title, index) => ({
      kind: "tv" as const,
      status: "Watching" as const,
      title,
      id: "tv-" + index,
      collection_context: "manual" as const,
      xbox_status: null,
      playstation_status: null,
      primary_provider: "tmdb",
      primary_external_id: String(10 + index),
      added_at: timestamp,
    })),
    {
      kind: "game",
      status: "Backlog",
      title: "Lunar Station",
      id: "game-1",
      collection_context: "manual",
      xbox_status: consoleSample ? "Completed" : null,
      playstation_status: consoleSample ? "Playing" : null,
      primary_provider: "igdb",
      primary_external_id: "61",
      added_at: timestamp,
    },
  ];
  const media = entries
    .filter((entry) => entry.kind !== "game")
    .map((entry, index) => ({
      entry_id: entry.id,
      kind: entry.kind,
      provider: "tmdb",
      external_id: entry.primary_external_id,
      original_title: null,
      release_date: "2025-01-01",
      overview:
        "A story from the synthetic archive, used for local testing only.",
      runtime: entry.kind === "movie" ? 114 : null,
      poster_path:
        large && index % 7 === 4
          ? null
          : "/fixture-" + ((index % 12) + 1) + ".webp",
      backdrop_path:
        large && index % 7 === 4
          ? null
          : "/fixture-" + (((index + 3) % 12) + 1) + ".webp",
      genres: [{ id: 1, name: "Drama" }],
    }));
  const detail = media[0]!;
  const catalogMovie = {
    kind: "movie",
    id: 700,
    title: "A Distant Light",
    originalTitle: null,
    date: "2025-01-01",
    year: 2025,
    overview: detail.overview,
    poster: "/fixture-2.webp",
    backdrop: "/fixture-5.webp",
    genreIds: [1],
  };
  const game = {
    id: 61,
    title: "Lunar Station",
    releasedAt: "2025-04-04",
    cover: "fixture_6",
    artwork: consoleSample ? "fixture_9" : null,
    overview: "An expedition beyond the edge of the archive.",
    genres: ["Adventure"],
    platforms: ["PC"],
  };
  const achievement = {
    app_id: 11,
    attempted_at: retained ? "2000-01-02T00:00:00Z" : timestamp,
    definitions_at: timestamp,
    progress_at: timestamp,
    availability: {
      schema: retained ? "failed" : "complete",
      progress: retained ? "failed" : "complete",
      rarity: retained ? "failed" : "complete",
    },
    achievement_total: 1,
    unlocked_count: 1,
    completion_percent: 100,
    perfect_game: true,
  };
  const library = [
    {
      app_id: 11,
      title: game.title,
      igdb_id: 61,
      status: "Playing",
      total_minutes: 2070,
      recent_minutes: 120,
    },
    {
      app_id: 22,
      title: "Beyond the Far Shore",
      igdb_id: null,
      status: "Unassigned",
      total_minutes: null,
      recent_minutes: null,
    },
  ].map((row) => ({
    igdb_mapping: "unmapped",
    icon_url: null,
    windows_minutes: null,
    linux_minutes: null,
    macos_minutes: null,
    deck_minutes: null,
    last_played_at: null,
    first_seen_at: timestamp,
    last_seen_at: timestamp,
    removed_at: null,
    ...row,
  }));
  const session = {
    access_token:
      [
        { alg: "HS256", typ: "JWT" },
        {
          sub: user.id,
          role: "authenticated",
          exp: Math.floor(Date.now() / 1000) + 3600,
        },
      ]
        .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
        .join(".") + ".ZmFrZQ",
    refresh_token: "fixture-only",
    expires_in: 3600,
    token_type: "bearer",
    user,
  };
  const unexpected: string[] = [];
  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (
      url.hostname === "127.0.0.1" &&
      ["4173", "4174", "4191", "4192"].includes(url.port)
    )
      return route.continue();
    if (["image.tmdb.org", "images.igdb.com"].includes(url.hostname)) {
      const match = /fixture[-_](\d+)/.exec(url.pathname);
      if (match) {
        const name = "still-" + match[1]!.padStart(2, "0") + ".webp";
        const body = await readFile(
          new URL(
            "../../prototypes/memory-core/src/art/" + name,
            import.meta.url,
          ),
        );
        return route.fulfill({ contentType: "image/webp", body });
      }
    }
    if (url.hostname === "fixture.supabase.co") {
      const endpoint = url.pathname.split("/").at(-1);
      if (
        endpoint?.startsWith("steam_achievement_") &&
        url.searchParams.get("app_id") === "eq.22"
      ) {
        return route.fulfill({ json: [] });
      }
      const slice = <T>(rows: T[]) => {
        const offset = Number(url.searchParams.get("offset") ?? 0);
        const limit = Number(url.searchParams.get("limit") ?? rows.length);
        return rows.slice(offset, offset + limit);
      };
      switch (endpoint) {
        case "authorize":
          return route.fulfill({
            contentType: "text/html",
            body: "Synthetic Auth redirect",
          });
        case "token":
          return route.fulfill({ json: session });
        case "logout":
          return route.fulfill({ json: {} });
        case "release_setting": {
          const { p_target, p_platform } = req.postDataJSON();
          const choices =
            p_target === "steam/11"
              ? [6]
              : p_target === "steam/22"
                ? []
                : [167, 169];
          expect(["steam/11", "steam/22", "game/game-1"]).toContain(p_target);
          expect([undefined, 0, ...choices]).toContain(p_platform);
          return route.fulfill({
            json: {
              choices,
              enabled: !!p_platform,
              platform: p_platform || null,
              reason: p_platform ? "pending" : null,
              date: null,
              checked: null,
              region: null,
              devices: 0,
            },
          });
        }
        case "is_vault_owner":
          return route.fulfill({ json: true });
        case "collection_entries":
          return route.fulfill({ json: slice(entries) });
        case "external_identifiers":
          return route.fulfill({ json: [] });
        case "tmdb_metadata":
          return route.fulfill({ json: slice(media) });
        case "season_progress":
          return route.fulfill({
            json: series.flatMap((_, index) =>
              [1, 2].map((season_number) => ({
                entry_id: "tv-" + index,
                season_number,
                watched: season_number === 1,
              })),
            ),
          });
        case "igdb_metadata":
          return route.fulfill({ json: [{ igdb_id: 61, metadata: game }] });
        case "steam_library":
          return route.fulfill({ json: library });
        case "steam_profile":
          return route.fulfill({
            json: [
              { display_name: "Synthetic Steam profile", avatar_url: null },
            ],
          });
        case "steam_recent_activity":
        case "steam_sync_runs":
          return route.fulfill({ json: [] });
        case "steam_achievement_summary":
          return route.fulfill({ json: [achievement] });
        case "steam_achievement_definitions":
          return route.fulfill({
            json: [
              {
                app_id: 11,
                achievement_key: "first",
                name: "First signal",
                description: "Find the station.",
                hidden: false,
                global_percent: "3.5",
                definition_observed_at: timestamp,
                rarity_observed_at: timestamp,
              },
            ],
          });
        case "steam_achievement_progress":
          return route.fulfill({
            json: [
              {
                app_id: 11,
                achievement_key: "first",
                unlocked: true,
                unlocked_at: timestamp,
                observed_at: timestamp,
              },
            ],
          });
        case "tmdb":
          if (url.searchParams.get("id") === String(catalogMovie.id))
            return route.fulfill({
              json: {
                ...catalogMovie,
                runtime: detail.runtime,
                genres: detail.genres,
                seasons: [],
              },
            });
          if (url.searchParams.has("id")) {
            const item =
              media.find(
                (row) => row.external_id === url.searchParams.get("id"),
              ) ?? detail;
            return route.fulfill({
              json: {
                id: Number(item.external_id),
                kind: item.kind,
                title: entries.find((entry) => entry.id === item.entry_id)
                  ?.title,
                originalTitle: null,
                releaseDate: item.release_date,
                overview: item.overview,
                runtime: item.runtime,
                poster: item.poster_path,
                backdrop: item.backdrop_path,
                genres: item.genres,
                seasons:
                  item.kind === "tv"
                    ? [
                        {
                          number: 1,
                          name: "Season 1",
                          episodeCount: 6,
                          poster: null,
                        },
                        {
                          number: 2,
                          name: "Season 2",
                          episodeCount: 6,
                          poster: null,
                        },
                      ]
                    : [],
              },
            });
          }
          return route.fulfill({
            json: {
              page: 1,
              totalPages: 1,
              results:
                url.searchParams.get("query") === "distant light" &&
                url.searchParams.get("kind") === "movie"
                  ? [catalogMovie]
                  : [],
            },
          });
        case "igdb":
          return route.fulfill({
            json: { page: 1, hasMore: false, results: [] },
          });
        case "vault-push":
          expect(req.method()).toBe("POST");
          expect(req.postDataJSON()).toEqual({ action: "config" });
          return route.fulfill({ json: { key: null } });
      }
    }
    unexpected.push(url.origin + url.pathname);
    return route.abort();
  });
  return unexpected;
}

async function signIn(page: Page, base = fixtureBase) {
  await waitForOpening(page);
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await page.waitForURL("https://fixture.supabase.co/auth/v1/authorize**");
  await page.goto(base + "?code=fixture-code");
  await waitForOpening(page);
}

test("retained Steam achievements keep their verified values and freshness labels", async ({
  page,
  context,
}) => {
  const unexpected = await mockArchive(context, false, true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(fixtureBase);
  await signIn(page);
  const metric = page.getByRole("link", {
    name: "1 Perfect Games (includes last verified)",
  });
  await metric.click();
  for (const listName of ["Perfect Games", "Imported Steam games"]) {
    const list = page.getByRole("list", { name: listName });
    const row = list.getByRole("listitem").filter({ hasText: "Lunar Station" });
    await expect(
      row.getByText("100% achievements · Last verified"),
    ).toBeVisible();
    await expect(
      row.getByText("Previously verified Perfect Game"),
    ).toBeVisible();
    await expect(row.getByRole("combobox")).toHaveValue("Playing");
    if (listName === "Perfect Games") {
      await row.getByRole("button", { name: /Lunar Station/ }).click();
      await expect(page.getByRole("dialog")).toContainText(
        "Last verified achievement progress: 1 / 1 (100%)",
      );
      await page.keyboard.press("Escape");
      await page.getByRole("link", { name: "Steam Collection" }).click();
    }
  }
  expect(unexpected).toEqual([]);
});

test("TV gallery uses a valid poster after backdrop failure and keeps the final placeholder", async ({
  page,
  context,
}) => {
  const unexpected = await mockArchive(context);
  for (const path of [
    "w780/fixture-12.webp",
    "w780/fixture-1.webp",
    "w500/fixture-10.webp",
  ]) {
    await context.route("https://image.tmdb.org/t/p/" + path, (route) =>
      route.fulfill({ status: 404 }),
    );
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(fixtureBase);
  await signIn(page);
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "TV Shows" })
    .click();
  const gallery = page.locator(".series-gallery");
  const poster = gallery
    .getByRole("button", { name: /The Night Atlas/ })
    .locator("img");
  await expect(poster).toHaveAttribute("src", /w500\/fixture-9\.webp$/);
  await expect(poster).toHaveAttribute("alt", "The Night Atlas poster");
  await expect
    .poll(() =>
      poster.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(
    gallery
      .getByRole("button", { name: /North of Morning/ })
      .locator(".poster-fallback"),
  ).toBeVisible();
  await expect(
    gallery.getByRole("button", { name: /The Glass Coast/ }).locator("img"),
  ).toHaveAttribute("alt", "The Glass Coast backdrop");
  expect(unexpected).toEqual([]);
});

test("collection headings and toolbar controls fit at the layout breakpoints", async ({
  page,
  context,
}) => {
  const unexpected = await mockArchive(context);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(fixtureBase);
  await signIn(page);
  await expect(page.locator(".overview-hero .core-print")).toBeVisible();
  expect(
    await page
      .locator(".overview-hero .core")
      .evaluate((core) => getComputedStyle(core, "::after").animationName),
  ).toBe("none");
  for (const width of [320, 390, 700, 701, 768, 900, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [route, title] of [
      ["movie", "Cinematic memories."],
      ["tv", "Continuing stories."],
      ["game", "Digital memories."],
      ["steam", "Steam Collection."],
      ["perfect", "Perfect Games."],
      ["settings", "Archive Control."],
    ] as const) {
      await page.evaluate((hash) => {
        location.hash = hash;
      }, route);
      await expect(
        page.getByRole("heading", { name: title, level: 1 }),
      ).toBeVisible();
      await expect(
        page.locator("main .collection-heading .core-print"),
      ).toBeVisible();
      const layout = await page.locator("main .collection").evaluate((root) => {
        const heading = root.querySelector("h1")!.getBoundingClientRect();
        const art = root
          .querySelector(".core-surface")!
          .getBoundingClientRect();
        const tools = Array.from(
          root.querySelectorAll(
            ".collection-tools > :is(label, select, button)",
          ),
          (el) => el.getBoundingClientRect(),
        );
        return {
          separate: heading.right <= art.left || heading.bottom <= art.top,
          fits: [heading, art, ...tools].every(
            ({ left, right }) => left >= 0 && right <= innerWidth,
          ),
          heights: tools.map(({ height }) => height),
          overflow: document.documentElement.scrollWidth - innerWidth,
        };
      });
      expect(layout, `${route} at ${width}px`).toMatchObject({
        separate: true,
        fits: true,
        overflow: 0,
      });
      expect(layout.heights.every((height) => height === 44)).toBe(true);
    }
  }
  expect(unexpected).toEqual([]);
});

test("archive density, full-archive filtering and keyboard-ready batches", async ({
  page,
  context,
}) => {
  const unexpected = await mockArchive(context, true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(fixtureBase);
  await signIn(page);
  await expect(page.locator(".metrics b")).toHaveText(["264", "3", "2", "1"]);
  const overview = page.locator(".dashboard-index");
  await expect(overview.locator(".queue-recent")).toHaveCount(0);
  await expect(overview.locator(".queue-watchlist button")).toHaveCount(132);
  await expect(overview.locator(".queue-backlog")).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Movies" })
    .click();
  const tiles = page.locator(".gallery-grid .media-tile");
  const density = page.getByRole("combobox", { name: "Collection view" });
  await expect(tiles).toHaveCount(48);
  await expect(tiles.first()).toHaveCSS("animation-name", "none");
  await expect(tiles.first()).toContainText("Archive film 001");
  await expect(density).toHaveValue("gallery");
  await density.selectOption("compact");
  await page.getByRole("button", { name: "Show more titles" }).press("Enter");
  await expect(tiles).toHaveCount(96);
  await expect(tiles.nth(48)).toBeFocused();
  await page
    .getByRole("searchbox", { name: "Filter titles" })
    .fill("missing artwork");
  await expect(tiles).toHaveCount(1);
  await expect(tiles.first().locator(".poster-fallback")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    await page.evaluate(() => innerWidth),
  );
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "TV Shows" })
    .click();
  await expect(density).toHaveValue("compact");
  await expect(page.locator(".gallery-grid")).toHaveAttribute(
    "data-density",
    "compact",
  );
  await page.getByRole("button", { name: "Find a title" }).click();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "TV Shows" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Find a title" }),
  ).toBeFocused();
  await page.reload();
  await expect(density).toHaveValue("gallery");
  expect(unexpected).toEqual([]);
});

test("collection entrances preserve controls and animate only new batch items", async ({
  page,
  context,
}) => {
  const unexpected = await mockArchive(context, true, false, true);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(fixtureBase);
  await signIn(page);
  const navigation = page.getByRole("navigation", { name: "Archive" });
  await navigation.getByRole("link", { name: "Movies" }).click();
  const tiles = page.locator("[data-collection-results] .media-tile");
  const search = page.getByRole("searchbox", { name: "Filter titles" });
  const sort = page.getByRole("combobox", { name: "Sort titles" });
  await expect(sort).toHaveValue("Title");
  const pulse = () =>
    page
      .locator(".core")
      .evaluate((core) => getComputedStyle(core, "::after").animationName);
  expect(await pulse()).toBe("scope-lock");
  await expect(tiles.first()).toHaveCSS("animation-duration", "0.28s");
  const entrance = () =>
    tiles.first().evaluate((tile) => getComputedStyle(tile).animationName);
  const initial = await entrance();
  await sort.selectOption("Recent");
  expect(await entrance()).not.toBe(initial);
  const sorted = await entrance();
  await page.getByLabel("Collection view").selectOption("compact");
  expect(await entrance()).not.toBe(sorted);

  await tiles.first().evaluate(async (tile) => {
    await Promise.all(
      tile.getAnimations().map((animation) => animation.finished),
    );
    tile.setAttribute("data-existing-tile", "");
    tile.addEventListener("animationstart", () =>
      tile.setAttribute("data-replayed", ""),
    );
    tile.parentElement?.addEventListener("animationstart", (event) => {
      if (event.target instanceof HTMLElement) {
        event.target.setAttribute("data-entered", "");
      }
    });
  });
  await page.getByRole("button", { name: "Show more titles" }).click();
  await expect(tiles).toHaveCount(96);
  await expect(tiles.nth(48)).toHaveAttribute("data-entered", "");
  await expect(tiles.nth(48)).toBeFocused();
  await expect(tiles.first()).toHaveAttribute("data-existing-tile", "");
  await expect(tiles.first()).not.toHaveAttribute("data-replayed");

  await search.fill("missing art");
  await search.press("End");
  await search.pressSequentially("work");
  await expect(search).toBeFocused();
  await expect(tiles).toHaveCount(1);
  await search.fill("no synthetic title matches this");
  await expect(tiles).toHaveCount(0);
  await expect(page.getByText("No titles in this view.")).toBeVisible();
  await search.fill("missing artwork");
  await tiles.first().click();
  await page.keyboard.press("Escape");
  await expect(tiles.first()).toBeFocused();
  await expect(search).toHaveValue("missing artwork");

  await navigation.getByRole("link", { name: "TV Shows" }).click();
  await expect(sort).toHaveValue("Recent");
  await expect(tiles.first()).toHaveCSS("animation-duration", "0.28s");
  await navigation.getByRole("link", { name: "Games", exact: true }).click();
  const consoleFilter = page.getByRole("combobox", {
    name: "Filter by platform",
  });
  await consoleFilter.selectOption("xbox");
  await page
    .getByRole("combobox", { name: "Filter by status" })
    .selectOption("Playing");
  await expect(tiles).toHaveCount(0);
  await consoleFilter.selectOption("playstation");
  await expect(tiles.first()).toHaveCSS("animation-duration", "0.28s");

  for (const name of ["Steam Collection", "Perfect Games"]) {
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("combobox", { name: "Sort by" })).toHaveValue(
      "Title",
    );
    const row = page.locator("[data-collection-results] .steam-row").first();
    await expect(row).toHaveCSS("animation-duration", "0.28s");
  }

  await navigation.getByRole("link", { name: "Settings" }).click();
  await page
    .getByRole("checkbox", { name: "Animate the Memory Core" })
    .uncheck();
  await navigation.getByRole("link", { name: "Movies" }).click();
  await expect(tiles.first()).toHaveCSS("animation-name", "none");
  expect(await pulse()).toBe("none");
  await tiles.first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".tmdb-detail-poster")).toBeVisible();
  await expect(dialog).toHaveCSS("animation-name", "none");
  await expect(dialog.locator(".artwork-flight")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(tiles.first()).toBeFocused();
  expect(unexpected).toEqual([]);
});

test("game profiles keep personal status independent of Release Watch", async ({
  page,
  context,
  browserName,
}, info) => {
  test.setTimeout(90_000);
  const unexpected = await mockArchive(context, false, false, true);
  const phone = browserName === "webkit";
  await page.setViewportSize(
    phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  );
  await page.goto(fixtureBase);
  await signIn(page);
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Games", exact: true })
    .click();
  for (const steam of [false, true]) {
    if (steam)
      await page.getByRole("link", { name: "Steam Collection" }).click();
    const trigger = steam
      ? page.getByRole("button", { name: "View Lunar Station" })
      : page.locator(".console-gallery button").first();
    if (phone) await trigger.tap();
    else await trigger.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Lunar Station" });
    const watch = dialog.locator(".release-watch");
    const toggle = watch.locator("summary");
    await expect(
      dialog.getByRole("heading", { name: "Lunar Station" }),
    ).toBeVisible();
    await expect(toggle).toContainText("Off");
    await expect(toggle).toBeInViewport({ ratio: 1 });
    const capture = async (label: string) => {
      expect(
        await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
      await page.screenshot({
        path: info.outputPath((steam ? "steam-" : "console-") + label + ".png"),
        scale: "css",
        animations: "disabled",
      });
    };
    await expect(dialog.locator(".tmdb-backdrop img")).not.toHaveAttribute(
      "data-artwork-pending",
      "true",
    );
    await capture("hero");
    if (phone) await toggle.tap();
    else await toggle.press("Enter");
    const select = watch.getByRole("combobox", {
      name: "Watch for date changes",
    });
    await select.selectOption(steam ? "6" : "167");
    await expect(toggle).toContainText("Pending");
    await expect(watch.getByRole("status")).toContainText(
      "Waiting for the first check",
    );
    await expect(
      dialog.getByRole("combobox", {
        name: steam ? "Status for Lunar Station" : "PlayStation status",
      }),
    ).toHaveValue("Playing");
    await watch.scrollIntoViewIfNeeded();
    await capture("watch");
    await select.selectOption("0");
    await expect(toggle).toContainText("Off");
    if (steam) {
      await dialog.locator("progress").scrollIntoViewIfNeeded();
      await capture("telemetry");
    }
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await expect(trigger).toBeFocused();
  }
  expect(unexpected).toEqual([]);
});

test("narrow and tablet layouts keep archive controls clear of the artwork", async ({
  page,
  context,
}, info) => {
  const unexpected = await mockArchive(context, false, false, true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(fixtureBase);
  await signIn(page);
  const nav = page.getByRole("navigation", { name: "Archive" });
  const modal = page.getByRole("dialog");
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [768, 1024],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    await nav.getByRole("link", { name: "Overview" }).click();
    await expect(page.locator(".watch-rail progress")).toHaveCount(3);
    const overview = page.locator(".editorial-dashboard");
    expect(
      await overview.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath("overview-" + width + ".png"),
      scale: "css",
    });
    await nav.getByRole("link", { name: "Games", exact: true }).click();
    const tile = page.locator(".console-gallery button").first();
    await expect(tile).toHaveAccessibleName(
      /Xbox Completed.*PlayStation Playing/,
    );
    await tile.click();
    await expect(modal.locator(".tmdb-backdrop img")).toBeVisible();
    const cover = modal.locator(".tmdb-detail-poster");
    const heading = modal.getByRole("heading", { name: "Lunar Station" });
    const artwork = await cover.boundingBox();
    const title = await heading.boundingBox();
    if (!artwork || !title) throw new Error("Missing game identity");
    expect(title.x).toBeGreaterThan(artwork.x + artwork.width);
    expect(title.y).toBeLessThan(artwork.y + artwork.height);
    await expect(modal.locator(".profile-record")).toHaveCSS(
      "animation-name",
      "none",
    );
    await expect(modal.locator(".console-platform-fields select")).toHaveCount(
      2,
    );
    expect(
      await modal.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath("console-" + width + ".png"),
      scale: "css",
    });
    await page.keyboard.press("Escape");
    await expect(tile).toBeFocused();
    await page.getByRole("link", { name: "Steam Collection" }).click();
    const steam = page.locator(".steam-collection");
    await expect(steam.locator(".steam-row")).toHaveCount(2);
    expect(
      await steam.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    await page.getByRole("button", { name: "View Lunar Station" }).click();
    await expect(
      modal.getByRole("button", { name: "Close dialog" }),
    ).toBeFocused();
    const progress = modal.getByRole("progressbar", {
      name: "Achievement progress",
    });
    await expect(modal.locator(".record-signals dd")).toHaveText([
      "Available",
      "Available",
      "Available",
    ]);
    const record = await modal.evaluate((dialog) => {
      const cover = dialog
        .querySelector(".tmdb-detail-poster")!
        .getBoundingClientRect();
      const title = dialog
        .querySelector(".profile-title")!
        .getBoundingClientRect();
      const status = dialog.querySelector("select")!.getBoundingClientRect();
      return {
        fits: dialog.scrollWidth <= dialog.clientWidth + 1,
        sideBySide:
          cover.right <= title.left &&
          title.top < cover.bottom &&
          title.bottom > cover.top &&
          status.top >= cover.bottom,
        touch: status.height >= 44,
      };
    });
    expect(record).toEqual({ fits: true, sideBySide: true, touch: true });

    await expect(progress).toHaveAttribute("value", "1");
    await expect(progress).toHaveAttribute("max", "1");
    await progress.scrollIntoViewIfNeeded();
    await expect(progress).toBeInViewport();
    await expect(
      modal.getByRole("button", { name: "Close dialog" }),
    ).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
  }
  expect(unexpected).toEqual([]);
});

test("a narrow Steam record keeps missing telemetry readable without a progress bar", async ({
  page,
  context,
}) => {
  const unexpected = await mockArchive(context);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(fixtureBase);
  await signIn(page);
  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Games", exact: true })
    .click();
  await page.getByRole("link", { name: "Steam Collection" }).click();
  const trigger = page.getByRole("button", {
    name: "View Beyond the Far Shore",
  });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const record = page.getByRole("dialog", { name: "Beyond the Far Shore" });
  await expect(
    record.getByText("Achievement completion unavailable."),
  ).toBeVisible();
  await expect(record.locator("progress")).toHaveCount(0);
  const total = record.locator(".activity-summary dd").first();
  await expect(total).toHaveText("Unavailable");
  expect(
    await total.evaluate(
      (el) =>
        el.clientHeight <=
          Math.ceil(parseFloat(getComputedStyle(el).lineHeight)) &&
        el.scrollWidth <= el.clientWidth,
    ),
  ).toBe(true);
  await expect(record.locator(".record-signals dd")).toHaveText([
    "Unknown",
    "Unknown",
    "Unknown",
  ]);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  expect(unexpected).toEqual([]);
});

test("safe mocked preview and visual capture", async ({
  page,
  context,
  browserName,
}) => {
  const interactive = process.env.VAULT_MOCK_PREVIEW === "1";
  test.setTimeout(interactive ? 0 : 120_000);
  const consoleCapture = process.env.VAULT_CONSOLE_CAPTURE === "1";
  const unexpected = await mockArchive(context, false, false, consoleCapture);
  const capture = process.env.VAULT_11E_CAPTURE === "1";
  const polishCapture = process.env.VAULT_11F_CAPTURE;
  const sizes =
    browserName === "webkit"
      ? [
          [390, 844],
          [430, 932],
        ]
      : consoleCapture
        ? [[1440, 900]]
        : [
            [1440, 900],
            [1920, 1080],
          ];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.setViewportSize({ width: sizes[0]![0]!, height: sizes[0]![1]! });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(fixtureBase);
  await expect(page.locator(".core-print")).toBeVisible();
  await expect(page.getByText(movies[0]!)).toHaveCount(0);

  const snapAt = async (
    target: Page,
    tag: string,
    width: number,
    height: number,
  ) => {
    await target.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((ready) =>
        requestAnimationFrame(() => requestAnimationFrame(() => ready())),
      );
    });
    expect(
      await target.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    if (consoleCapture) {
      const actions = await target.evaluate(() => {
        const dialog = document.querySelector("dialog[open]");
        return {
          overflow: dialog ? dialog.scrollWidth - dialog.clientWidth : 0,
          heights: Array.from(
            dialog?.querySelectorAll(
              ".movie-actions button, .movie-add-row button, .console-platform-fields select, .steam-status select, .tmdb-refresh-btn",
            ) ?? [],
            (element) => element.getBoundingClientRect().height,
          ),
        };
      });
      expect(actions.overflow).toBeLessThanOrEqual(1);
      expect(actions.heights.every((height) => height >= 44)).toBe(true);
    }
    await target.screenshot({
      scale: "css",
      fullPage: (!!polishCapture || consoleCapture) && tag === "after-overview",
      path: `test-results/${consoleCapture ? "console-refinement" : polishCapture ? "phase-11f-" + polishCapture : "phase-11e"}/${width}x${height}/${tag}.png`,
    });
  };
  const snap = async (target: Page, tag: string) => {
    if (consoleCapture) {
      if (
        ![
          "after-overview",
          "after-perfect",
          "after-steam-detail",
          "after-steam",
          "after-manual",
          "after-manual-detail",
          "after-catalog-detail",
          "after-tv-detail",
        ].includes(tag)
      )
        return;
    } else if (!capture && !polishCapture) return;
    for (const [width, height] of sizes) {
      await target.setViewportSize({ width: width!, height: height! });
      await snapAt(target, tag, width!, height!);
    }
  };
  await page.locator(".opening").waitFor({ state: "detached" });
  await snap(page, "after-origin");
  await signIn(page);
  await expect(page.locator(".metrics b")).toHaveText(["8", "3", "2", "1"]);
  await expect(
    page.getByText("Watching · 1 / 2 tracked seasons watched").first(),
  ).toBeVisible();
  await snap(page, "after-overview");
  if (polishCapture) {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect(page.locator(".workspace .core-live")).toBeVisible();
    await snap(page, "after-overview-live");
    await page.emulateMedia({ reducedMotion: "reduce" });
  }
  if (interactive) await page.pause();
  const perfect = page
    .locator(".metrics")
    .getByRole("link", { name: /Perfect Games/ });
  await perfect.click();
  const perfectList = page.getByRole("list", { name: "Perfect Games" });
  await expect(perfectList.getByRole("listitem")).toHaveCount(1);
  await expect(
    perfectList.getByText("Verified Perfect Game", { exact: true }),
  ).toBeVisible();
  if (polishCapture || consoleCapture) await snap(page, "after-perfect");
  await perfectList.getByRole("button", { name: /Lunar Station/ }).click();
  const achievement = page.getByRole("dialog").getByText("First signal");
  await expect(achievement).toBeVisible();
  await snap(page, "after-steam-detail");
  if (polishCapture) {
    await achievement.scrollIntoViewIfNeeded();
    await expect(achievement).toBeInViewport();
    await snap(page, "after-steam-achievement");
  }
  await page.keyboard.press("Escape");
  await expect(
    perfectList.getByRole("button", { name: /Lunar Station/ }),
  ).toBeFocused();
  await page.getByRole("link", { name: "Steam Collection" }).click();
  await expect(
    page
      .getByRole("list", { name: "Imported Steam games" })
      .getByRole("listitem"),
  ).toHaveCount(2);
  await snap(page, "after-steam");
  await page.getByRole("link", { name: "Xbox / PlayStation" }).click();
  await expect(
    page.locator(".gallery-grid .media-tile").first(),
  ).toHaveAccessibleName(
    consoleCapture ? /Xbox Completed/ : /Platform not assigned/,
  );
  await snap(page, "after-manual");
  if (capture || polishCapture || consoleCapture) {
    await page.locator(".gallery-grid .media-tile").first().click();
    await expect(
      page
        .getByRole("dialog")
        .getByText("An expedition beyond the edge of the archive."),
    ).toBeVisible();
    if (consoleCapture)
      await page
        .getByRole("group", { name: "Personal platforms" })
        .scrollIntoViewIfNeeded();
    await snap(page, "after-manual-detail");
    await page.keyboard.press("Escape");
  }
  const nav = page.getByRole("navigation", { name: "Archive" });
  await nav.getByRole("link", { name: "TV Shows" }).click();
  await expect(page.locator(".series-gallery .media-tile")).toHaveCount(3);
  await snap(page, "after-tv");
  if (capture || polishCapture || consoleCapture) {
    await page.locator(".series-gallery .media-tile").first().click();
    await expect(
      page
        .getByRole("dialog")
        .getByText("1 of 2 seasons watched", { exact: false }),
    ).toBeVisible();
    await snap(page, "after-tv-detail");
    await page.keyboard.press("Escape");
    if (polishCapture) {
      const density = page.getByRole("combobox", { name: "Collection view" });
      await density.selectOption("compact");
      await snap(page, "after-tv-compact");
      await density.selectOption("gallery");
    }
  }
  await nav.getByRole("link", { name: "Movies" }).click();
  await expect(page.locator(".gallery-grid .media-tile")).toHaveCount(8);
  await snap(page, "after-movies");
  await page
    .getByRole("combobox", { name: "Collection view" })
    .selectOption("compact");
  await snap(page, "after-compact");
  await page.locator(".gallery-grid .media-tile").first().click();
  await expect(page.getByRole("dialog").getByText("1 h 54 min")).toBeVisible();
  await snap(page, "after-movie-detail");
  await page.keyboard.press("Escape");

  // The shortcut ignores keypresses while the detail dialog is still open.
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog").getByRole("searchbox");
  await expect(search).toBeFocused();
  await snap(page, "after-search");
  if (polishCapture || consoleCapture) {
    await search.fill("distant light");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /A Distant Light/ })
      .click();
    await expect(
      page.getByRole("dialog").getByText("1 h 54 min"),
    ).toBeVisible();
    await snap(page, "after-catalog-detail");
    await page.keyboard.press("Escape");
    await search.fill("");
  }
  await page.getByRole("link", { name: "Browse TV Shows" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("main")).toBeFocused();
  await expect(page).toHaveURL(/#tv$/);
  await page.goBack();
  await expect(page.getByRole("dialog").getByRole("searchbox")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.activeElement?.closest("dialog")?.open),
    )
    .toBe(true);
  await page.keyboard.press("Escape");
  await nav.getByRole("link", { name: "Settings" }).click();
  await expect(
    page.locator('[data-core-variant="settings"] .core-print'),
  ).toBeVisible();
  await snap(page, "after-settings");
  const motion = page.getByRole("checkbox", {
    name: "Animate the Memory Core",
  });
  await expect(motion).toBeChecked();
  await motion.press("Space");
  await expect(motion).not.toBeChecked();
  await expect(motion).toBeFocused();
  if (polishCapture) await snap(page, "after-settings-motion-off");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await nav.getByRole("link", { name: "Overview" }).click();
  await expect(
    page.getByRole("button", { name: "Play sculpture" }),
  ).toBeVisible();
  await expect(page.locator(".core-surface")).toHaveAttribute(
    "data-renderer",
    "still",
  );
  await nav.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("button", { name: "Continue with GitHub" }),
  ).toBeVisible();
  await expect(page.getByText(movies[0]!)).toHaveCount(0);

  if (capture) {
    const baseline = await context.newPage();
    await baseline.emulateMedia({ reducedMotion: "reduce" });
    const base = "http://127.0.0.1:4191/vault/";
    await baseline.goto(base);
    await expect(
      baseline.getByRole("button", { name: "Continue with GitHub" }),
    ).toBeVisible();
    await snap(baseline, "before-origin");
    await signIn(baseline, base);
    await expect(baseline.getByText("8 Movies")).toBeVisible();
    await snap(baseline, "before-overview");
    await baseline.close();
  }

  if (capture || process.env.VAULT_11F_REFERENCE === "1") {
    // Set each prototype viewport before opening the document. Its demo login is
    // held in React state; visit hashes without a navigation that can reload it.
    for (const [width, height] of sizes) {
      const prototype = await context.newPage();
      await prototype.setViewportSize({ width: width!, height: height! });
      await prototype.emulateMedia({
        reducedMotion: "reduce",
        colorScheme: "dark",
      });
      await prototype.goto("http://127.0.0.1:4192/");
      await expect(prototype.locator(".origin .core-print")).toBeVisible();
      const reference = (tag: string) =>
        snapAt(prototype, "reference-" + tag, width!, height!);
      const browse = async (route: string, heading: RegExp) => {
        await prototype.evaluate((value) => {
          location.hash = "/" + value;
        }, route);
        await expect(
          prototype.getByRole("heading", { level: 1, name: heading }),
        ).toBeVisible();
        await expect(prototype.locator(".app-shell .core-print")).toBeVisible();
      };
      await reference("origin");
      await prototype
        .getByRole("button", { name: "Sign in with GitHub" })
        .click();
      await expect(
        prototype.getByRole("navigation", { name: "Archive" }),
      ).toBeVisible();
      for (const [route, name, heading] of [
        ["overview", "overview", /Everything/],
        ["movies", "movies", /Cinematic memories/],
        ["tv", "tv", /Continuing stories/],
        ["games", "manual", /Digital memories/],
        ["steam", "steam", /Steam Collection/],
        ["settings", "settings", /Archive [Cc]ontrol/],
      ] as const) {
        await browse(route, heading);
        await reference(name);
      }
      await browse("movies", /Cinematic memories/);
      await prototype
        .getByRole("combobox", { name: "Collection view" })
        .selectOption("compact");
      await reference("compact");
      await prototype.locator(".gallery-grid .media-tile").first().click();
      await expect(prototype.getByRole("dialog")).toBeVisible();
      await reference("movie-detail");
      await prototype.keyboard.press("Escape");
      await prototype.getByRole("button", { name: "Open search" }).click();
      await expect(prototype.getByRole("dialog")).toBeVisible();
      await reference("search");
      await prototype.close();
    }
  }
  expect(unexpected).toEqual([]);
  expect(errors).toEqual([]);
});
