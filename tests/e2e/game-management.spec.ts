import { waitForOpening } from "./opening";
import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import type { GameDetails } from "../../src/services/igdb";

const base = "http://127.0.0.1:4174/vault/";
const game: GameDetails = {
  id: 713,
  title: "Synthetic Observatory",
  releasedAt: "2001-02-03",
  cover: "fixture_cover",
  artwork: "fixture_backdrop",
  overview: "A synthetic archive fixture.",
  genres: ["Adventure"],
  platforms: ["PC"],
  externalGames: [],
};
const user = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "github" },
  user_metadata: {},
  created_at: "2000-01-01T00:00:00Z",
};

async function inspectPoster(
  scope: Locator,
  info: TestInfo,
  label: string,
  expected: RegExp,
) {
  const poster = scope
    .locator(".game-artwork-image:not([data-profile=backdrop]) img")
    .first();
  await poster.scrollIntoViewIfNeeded();
  await expect(poster).not.toHaveAttribute("data-artwork-pending", "true");
  await expect(poster).toHaveAttribute("src", expected);
  await expect(poster).toHaveCSS("object-fit", "scale-down");
  const loaded = await poster.evaluate((image: HTMLImageElement) => ({
    url: image.currentSrc,
    natural: [image.naturalWidth, image.naturalHeight],
    frame: [image.clientWidth, image.clientHeight],
    dpr: window.devicePixelRatio,
    requests: performance.getEntriesByName(image.currentSrc).length,
  }));
  expect(loaded.url).toMatch(expected);
  expect(loaded.natural[0]).toBeGreaterThan(0);
  await info.attach(label, {
    body: JSON.stringify(loaded),
    contentType: "application/json",
  });
  await scope.screenshot({
    path: info.outputPath(`artwork-${label}.png`),
    animations: "disabled",
  });
}

function entry(context: "manual" | "steam" | "xbox", status: string) {
  return {
    id: context + "-fixture",
    kind: "game",
    title: game.title,
    primary_provider: "igdb",
    primary_external_id: String(game.id),
    collection_context: context,
    status,
    xbox_status: null as string | null,
    playstation_status: null as string | null,
    added_at: "2026-01-01T00:00:00Z",
  };
}

function fixture(seeded: { addedAt: string; details: GameDetails }[] = []) {
  const seededEntries = seeded.map(({ addedAt, details }) => ({
    ...entry("manual", "Backlog"),
    id: `manual-${details.id}`,
    title: details.title,
    primary_external_id: String(details.id),
    added_at: addedAt,
  }));
  const platformEntries = [
    entry("steam", "Playing"),
    entry("xbox", "Completed"),
  ];
  const state = {
    manual: undefined as ReturnType<typeof entry> | undefined,
    saved: false,
    savedDetails: game,
    includePlatformRows: false,
    catalogOffline: false,
    fail: "",
    adds: 0,
    updates: 0,
    removes: 0,
    catalogReads: 0,
    refreshes: 0,
    sessions: 0,
    finishAdd: Promise.resolve(),
  };
  async function connect(context: BrowserContext) {
    await context.route("https://images.igdb.com/**", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 480"><rect width="720" height="480" fill="#222631"/><circle cx="430" cy="205" r="118" fill="#a07474"/><path d="M0 400L180 260l125 92 240-80 175 128v80H0Z" fill="#141720"/></svg>',
      }),
    );
    await context.route("https://fixture.supabase.co/**", async (route) => {
      const request = route.request();
      const { pathname, searchParams: params } = new URL(request.url());
      const method = request.method();
      if (pathname.endsWith("/authorize"))
        return route.fulfill({
          contentType: "text/html",
          body: "Synthetic sign-in",
        });
      if (pathname.endsWith("/token")) {
        state.sessions++;
        const token =
          [
            { alg: "HS256", typ: "JWT" },
            {
              sub: user.id,
              role: user.role,
              exp: Math.floor(Date.now() / 1000) + 3600,
              jti: state.sessions,
            },
          ]
            .map((part) =>
              Buffer.from(JSON.stringify(part)).toString("base64url"),
            )
            .join(".") + ".ZmFrZQ";
        return route.fulfill({
          json: {
            access_token: token,
            refresh_token: "fixture-only",
            expires_in: 3600,
            token_type: "bearer",
            user,
          },
        });
      }
      if (pathname.endsWith("/user")) return route.fulfill({ json: user });
      if (pathname.endsWith("/release_setting")) {
        const { p_target, p_platform } = request.postDataJSON();
        const steam = p_target.startsWith("steam/");
        return route.fulfill({
          json: {
            choices: steam ? [6] : [167],
            enabled: !!p_platform,
            platform: p_platform ?? null,
            reason: p_platform ? "pending" : null,
            checked: null,
            date: null,
            devices: 0,
          },
        });
      }
      if (pathname.endsWith("/is_vault_owner"))
        return route.fulfill({ json: true });
      if (pathname.endsWith("/external_identifiers")) {
        expect(params.get("collection_context")).toBe("eq.manual");
        return route.fulfill({ json: [] });
      }
      if (pathname.endsWith("/collection_entries")) {
        expect(params.get("collection_context")).toBe("eq.manual");
        if (method === "GET") {
          if (state.fail === "reload")
            return route.fulfill({
              status: 500,
              json: { code: "fixture_failure" },
            });
          return route.fulfill({
            json: [...platformEntries, ...seededEntries, state.manual].filter(
              (record) =>
                record &&
                (state.includePlatformRows ||
                  record.collection_context === "manual"),
            ),
          });
        }
        expect(params.get("kind")).toBe("eq.game");
        expect(params.get("id")).toBe("eq.manual-fixture");
        const failed = method === "PATCH" ? "update" : "remove";
        if (method === "PATCH") state.updates++;
        else state.removes++;
        if (state.fail === failed)
          return route.fulfill({
            status: 500,
            json: { code: "fixture_failure" },
          });
        if (method === "PATCH") {
          for (const slot of ["xbox_status", "playstation_status"] as const) {
            const current = state.manual?.[slot];
            expect(params.get(slot)).toBe(
              current ? "eq." + current : "is.null",
            );
          }
          state.manual = { ...state.manual!, ...request.postDataJSON() };
        } else state.manual = undefined;
        return route.fulfill({ json: { id: "manual-fixture" } });
      }
      if (pathname.endsWith("/add_console_game")) {
        state.adds++;
        const { p_xbox_status, p_playstation_status, ...args } =
          request.postDataJSON();
        expect(args).toEqual({ p_igdb_id: game.id, p_title: game.title });
        expect(state.saved).toBe(true);
        await state.finishAdd;
        if (state.manual)
          return route.fulfill({ status: 409, json: { code: "23505" } });
        if (state.fail === "add")
          return route.fulfill({
            status: 503,
            json: { code: "fixture_failure" },
          });
        state.manual = {
          ...entry("manual", p_xbox_status ?? p_playstation_status),
          xbox_status: p_xbox_status,
          playstation_status: p_playstation_status,
        };
        return route.fulfill({ json: state.manual.id });
      }
      if (pathname.endsWith("/igdb_metadata")) {
        expect(method).toBe("GET");
        return route.fulfill({
          json: [
            ...seeded.map(({ details }) => ({
              igdb_id: details.id,
              metadata: details,
            })),
            ...(state.saved
              ? [{ igdb_id: game.id, metadata: state.savedDetails }]
              : []),
          ],
        });
      }
      if (pathname.endsWith("/tmdb"))
        return route.fulfill({ json: { page: 1, totalPages: 0, results: [] } });
      if (pathname.endsWith("/igdb")) {
        const op = params.get("op");
        if (op === "refresh") {
          expect(method).toBe("POST");
          state.refreshes++;
          if (state.fail === "metadata")
            return route.fulfill({
              status: 502,
              json: { error: "Fixture metadata failure" },
            });
          state.saved = true;
        } else state.catalogReads++;
        if (state.catalogOffline)
          return route.fulfill({
            status: 503,
            json: { error: "Fixture catalog offline" },
          });
        if (op === "search") {
          const page = Number(params.get("page"));
          return route.fulfill({
            json: {
              page,
              hasMore: page === 1,
              results:
                page === 1
                  ? [{ ...game, id: 712, title: "Other synthetic game" }]
                  : [game],
            },
          });
        }
        return route.fulfill({ json: game });
      }
      if (
        [
          "/rest/v1/steam_library",
          "/rest/v1/steam_achievement_summary",
        ].includes(pathname) &&
        [
          "app_id",
          "app_id,attempted_at,definitions_at,progress_at,availability",
        ].includes(
          new URL(route.request().url()).searchParams.get("select") ?? "",
        )
      )
        return route.fulfill({ json: [] });
      if (pathname === "/functions/v1/vault-push") {
        expect(request.method()).toBe("POST");
        expect(request.postDataJSON()).toEqual({ action: "config" });
        return route.fulfill({ json: { key: null } });
      }
      throw new Error("Unexpected fixture request: " + pathname);
    });
  }
  return { state, connect };
}

async function signIn(page: Page) {
  await page.goto(base);
  await waitForOpening(page);
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await page.waitForURL("https://fixture.supabase.co/auth/v1/authorize**");
  await page.goto(base + "?code=fixture-code");
  await waitForOpening(page);
}

const gamesNav = (page: Page) =>
  page.getByRole("link", { name: "Games", exact: true });
const addButton = (page: Page) =>
  page.getByRole("button", { name: "Add to Xbox / PlayStation" });
const gameCard = (page: Page) =>
  page.getByRole("main").getByRole("button", { name: new RegExp(game.title) });

const xbox = (page: Page) => page.getByLabel("Xbox status", { exact: true });
const playstation = (page: Page) =>
  page.getByLabel("PlayStation status", { exact: true });
const savePlatforms = (page: Page) =>
  page.getByRole("button", { name: "Save platforms" });

async function setXbox(page: Page, status: string) {
  await xbox(page).selectOption(status);
  await savePlatforms(page).click();
}

async function openCatalogGame(page: Page) {
  await gamesNav(page).click();
  await page.getByRole("button", { name: "Search collection" }).click();
  const search = page.getByRole("dialog");
  await search.getByRole("button", { name: "Games", exact: true }).click();
  await search.getByRole("searchbox").fill("Observatory");
  await search.getByRole("button", { name: "More games" }).click();
  await search.getByRole("button", { name: new RegExp(game.title) }).click();
}

test("adds one manual copy, restores it after reload and fresh sign-in, and manages all statuses", async ({
  page,
  context,
  browser,
}, info) => {
  const { state, connect } = fixture();
  await connect(context);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page);
  await gamesNav(page).click();
  await expect(
    page.getByText("No games in Xbox / PlayStation yet.", { exact: false }),
  ).toBeVisible();
  await openCatalogGame(page);
  await expect(addButton(page)).toBeDisabled();
  await xbox(page).selectOption("Playing");
  let finishAdd!: () => void;
  state.finishAdd = new Promise((resolve) => {
    finishAdd = resolve;
  });
  try {
    await addButton(page).click();
    await expect.poll(() => state.adds).toBe(1);
    const saving = page.getByRole("button", { name: "Saving…" });
    await expect(saving).toBeDisabled();
    await saving.dispatchEvent("click");
    expect(state.adds).toBe(1);
    await expect(savePlatforms(page)).toHaveCount(0);
  } finally {
    finishAdd();
  }
  await expect(xbox(page)).toHaveValue("Playing");
  await expect(playstation(page)).toHaveValue("");
  await page.getByRole("button", { name: "Back to results" }).press("Enter");
  await expect(
    page.getByRole("searchbox", { name: "Search titles" }),
  ).toHaveValue("Observatory");
  const search = page.getByRole("dialog");
  await expect(search.getByText("Page 2", { exact: true })).toBeVisible();
  await expect(
    search
      .getByRole("region", { name: "IGDB Catalog" })
      .getByRole("button", { name: new RegExp(game.title) }),
  ).toBeFocused();
  await search.getByRole("button", { name: "Close dialog" }).click();
  await expect(gameCard(page)).toHaveCount(1);

  state.catalogOffline = true;
  const catalogReads = state.catalogReads;
  await page.reload();
  await gameCard(page).click();
  await expect(page.getByText(game.overview!)).toBeVisible();
  await playstation(page).selectOption("Completed");
  await savePlatforms(page).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Console platforms saved." }),
  ).toBeVisible();
  expect(state.manual).toMatchObject({
    xbox_status: "Playing",
    playstation_status: "Completed",
  });
  await setXbox(page, "Wishlist");
  await expect.poll(() => state.manual?.xbox_status).toBe("Wishlist");
  await expect(playstation(page)).toHaveValue("Completed");
  await setXbox(page, "");
  await expect
    .poll(() => state.manual)
    .toMatchObject({ xbox_status: null, playstation_status: "Completed" });
  expect(state.updates).toBe(3);
  await page.keyboard.press("Escape");
  await expect(gameCard(page)).toBeFocused();
  await page.getByRole("link", { name: "Movies", exact: true }).click();
  await gamesNav(page).click();
  await expect(gameCard(page)).toHaveAccessibleName(/PlayStation Completed/);
  const platformFilter = page.getByLabel("Filter by platform");
  await platformFilter.selectOption("xbox");
  await expect(gameCard(page)).toHaveCount(0);
  await platformFilter.selectOption("playstation");
  await expect(gameCard(page)).toHaveCount(1);
  if (info.project.name === "desktop") {
    const viewport = page.viewportSize()!;
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(gameCard(page)).toBeInViewport();
      await page.screenshot({
        path: info.outputPath(`manual-gallery-${width}.png`),
      });
    }
    await page.setViewportSize(viewport);
  }

  const freshContext = await browser.newContext();
  try {
    await connect(freshContext);
    const fresh = await freshContext.newPage();
    await signIn(fresh);
    await gamesNav(fresh).click();
    await expect(
      fresh.getByRole("heading", { name: "Digital memories.", exact: true }),
    ).toBeVisible();
    await expect(gameCard(fresh)).toHaveCount(1);
    await expect(gameCard(fresh)).toHaveAccessibleName(/PlayStation Completed/);
    expect(state.sessions).toBe(2);
  } finally {
    await freshContext.close();
  }
  expect(state.catalogReads).toBe(catalogReads);

  await gameCard(page).click();
  if (info.project.name === "desktop") {
    const viewport = page.viewportSize()!;
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(
        page.getByRole("button", { name: "Close dialog" }),
      ).toBeInViewport();
      await expect(
        page.getByRole("group", { name: "Personal platforms" }),
      ).toBeInViewport();
      expect(
        await page
          .getByRole("dialog")
          .evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath(`manual-game-${width}.png`),
      });
    }
    await page.setViewportSize(viewport);
  }
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  const cancel = page.getByRole("button", { name: "Cancel", exact: true });
  await expect(cancel).toBeFocused();
  await cancel.click();
  expect(state.removes).toBe(0);
  const remove = page.getByRole("button", { name: "Remove", exact: true });
  await expect(remove).toBeFocused();
  await remove.click();
  await page.getByRole("button", { name: "Confirm removal" }).click();
  await platformFilter.selectOption("All");
  await expect(
    page.getByText("No games in Xbox / PlayStation yet.", { exact: false }),
  ).toBeVisible();
  expect(state.removes).toBe(1);
  expect(state.saved).toBe(true);

  state.catalogOffline = false;
  await openCatalogGame(page);
  await playstation(page).selectOption("Wishlist");
  await addButton(page).click();
  await expect(savePlatforms(page)).toBeVisible();
  expect(state.manual).toMatchObject({
    xbox_status: null,
    playstation_status: "Wishlist",
  });
});

test("handles failed metadata, writes, and a duplicate from another client", async ({
  page,
  context,
}) => {
  const { state, connect } = fixture();
  await connect(context);
  await signIn(page);
  await openCatalogGame(page);
  await xbox(page).selectOption("Wishlist");
  state.fail = "metadata";
  await addButton(page).click();
  await expect(page.getByRole("alert")).toContainText("No game was added");
  expect(state.adds).toBe(0);
  state.fail = "add";
  await addButton(page).click();
  await expect(page.getByRole("alert")).toContainText("Could not confirm");
  expect(state.manual).toBeUndefined();
  // Another client saves the same canonical ID after this page loaded.
  state.manual = entry("manual", "Backlog");
  state.fail = "";
  await addButton(page).click();
  await expect(page.getByRole("alert")).toContainText(
    "already in Xbox / PlayStation",
  );
  await expect(xbox(page)).toHaveValue("");
  await expect(
    page
      .locator(".console-actions")
      .getByText("Platform not assigned", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("option", { name: "Backlog" })).toHaveCount(0);
  expect(state.refreshes).toBe(2);

  state.fail = "update";
  await setXbox(page, "Playing");
  await expect(
    page.getByText(
      "Could not confirm the change to Xbox / PlayStation. Try again.",
    ),
  ).toBeVisible();
  expect(state.manual?.xbox_status).toBeNull();
  state.fail = "remove";
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Confirm removal" }).click();
  await expect(
    page.getByRole("button", { name: "Confirm removal" }),
  ).toBeEnabled();
  expect(state.manual?.xbox_status).toBeNull();
  expect(state.manual?.status).toBe("Backlog");

  await page.getByRole("button", { name: "Close dialog" }).click();
  state.saved = false;
  await page.reload();
  await gameCard(page).click();
  await expect(
    page.getByText("Saved IGDB metadata is unavailable."),
  ).toBeVisible();
  await expect(xbox(page)).toHaveValue("");
  await expect(
    page.getByRole("dialog").locator(".poster-fallback"),
  ).toBeVisible();

  state.fail = "reload";
  await setXbox(page, "Playing");
  await expect(page.getByRole("alert")).toContainText(
    "could not be reloaded after saving",
  );
  expect(state.manual).toMatchObject({
    status: "Backlog",
    xbox_status: "Playing",
  });
  state.fail = "";
  await page.getByRole("button", { name: "Reload Xbox / PlayStation" }).click();
  await expect(xbox(page)).toHaveValue("Playing");
  expect(state.updates).toBe(2);
});

test("projects only manual games into dashboard queues and preserves keyboard detail navigation", async ({
  page,
  context,
}, info) => {
  const { state, connect } = fixture();
  state.includePlatformRows = true;
  await connect(context);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page);
  const recent = page.getByRole("heading", { name: "Recently Added" });
  const playing = page.locator(".queue-playing");
  const wishlist = page.locator(".queue-wishlist");
  const summary = page.getByRole("region", {
    name: "Console title statuses",
  });
  await expect(
    page.getByRole("link", { name: "0 Games · Xbox / PlayStation" }),
  ).toBeVisible();
  await expect(recent).toHaveCount(0);
  await expect(summary).toContainText(
    "Wishlist: 0 · Playing: 0 · Completed: 0",
  );

  await openCatalogGame(page);
  await xbox(page).selectOption("Wishlist");
  await addButton(page).click();
  await expect(savePlatforms(page)).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("link", { name: "Overview" }).click();
  await expect(
    page.getByRole("link", {
      name: "1 Game · Xbox / PlayStation",
      exact: true,
    }),
  ).toBeVisible();
  await expect(summary).toContainText(
    "Wishlist: 1 · Playing: 0 · Completed: 0",
  );
  const saved = wishlist.getByRole("button", { name: /Synthetic Observatory/ });
  await expect(saved).toHaveCount(1);
  await inspectPoster(
    saved,
    info,
    "dashboard",
    /t_cover_small(?:_2x)?\/fixture_cover\.jpg$/,
  );
  await expect(wishlist).toContainText(game.title);
  await expect(playing).toContainText("No titles in this queue.");
  const catalogReads = state.catalogReads;
  await saved.press("Enter");
  await expect(page.getByText(game.overview!)).toBeVisible();
  await expect(
    page.getByRole("dialog").locator('img[src*="fixture_cover"]'),
  ).toBeVisible();
  await playstation(page).selectOption("Playing");
  await savePlatforms(page).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Console platforms saved." }),
  ).toBeVisible();
  await page.goBack();
  await expect(saved).toBeFocused();
  await expect(summary).toContainText(
    "Wishlist: 1 · Playing: 1 · Completed: 0",
  );
  await expect(playing).toContainText(game.title);
  await expect(wishlist.getByRole("img", { name: "Xbox" })).toBeVisible();
  await expect(playing.getByRole("img", { name: "PlayStation" })).toBeVisible();

  if (info.project.name === "desktop") {
    const viewport = page.viewportSize()!;
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(width);
      await page.screenshot({
        path: info.outputPath(`manual-dashboard-${width}.png`),
        fullPage: true,
      });
    }
    await page.setViewportSize(viewport);
  }

  await gamesNav(page).click();
  const density = page.getByLabel("Collection view");
  for (const view of ["gallery", "compact"]) {
    await density.selectOption(view);
    await inspectPoster(
      gameCard(page),
      info,
      view,
      /t_(?:cover_big(?:_2x)?|1080p)\/fixture_cover\.jpg$/,
    );
    for (const [platformName, status] of [
      ["Xbox", "Wishlist"],
      ["PlayStation", "Playing"],
    ] as const) {
      const logo = gameCard(page).getByRole("img", {
        name: platformName,
        exact: true,
      });
      await expect(logo).toBeVisible();
      await expect(logo.locator("..")).toHaveText(status);
      await expect
        .poll(() =>
          logo.evaluate((image) => (image as HTMLImageElement).naturalWidth),
        )
        .toBeGreaterThan(0);
    }
    await page.screenshot({
      path: info.outputPath("dual-console-" + view + ".png"),
      animations: "disabled",
      fullPage: true,
    });
  }
  const filters = page.getByRole("combobox", { name: "Filter by status" });
  for (const status of ["Wishlist", "Completed", "Playing", "All"]) {
    await filters.selectOption(status);
    await expect(gameCard(page)).toHaveCount(status === "Completed" ? 0 : 1);
  }
  const platform = page.getByLabel("Filter by platform");
  for (const id of ["xbox", "playstation"]) {
    await platform.selectOption(id);
    await expect(gameCard(page)).toHaveCount(1);
  }
  await filters.selectOption("Playing");
  await gameCard(page).press("Enter");
  await expect(page.getByText(game.overview!)).toBeVisible();
  const detail = page.getByRole("dialog");
  await expect(
    detail.getByRole("img", { name: "Xbox", exact: true }),
  ).toBeVisible();
  await expect(
    detail.getByRole("img", { name: "PlayStation", exact: true }),
  ).toBeVisible();
  await expect(xbox(page)).toHaveValue("Wishlist");
  await expect(playstation(page)).toHaveValue("Playing");
  await page.keyboard.press("Escape");
  await expect(gameCard(page)).toBeFocused();
  await expect(filters).toHaveValue("Playing");
  await gameCard(page).press("Enter");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Confirm removal" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("link", { name: "0 Games" })).toBeVisible();
  await expect(recent).toHaveCount(0);
  expect(state.catalogReads).toBe(catalogReads);
});

test("projects catalog precision across dashboard, shelf and saved details without refreshing", async ({
  page,
  context,
}, info) => {
  const source = { sourceId: 10, platformId: 6, regionId: 1 };
  const cases = [
    ["Day", { precision: "day", value: "2028-02-29" }, "February 29, 2028"],
    ["Month", { precision: "month", value: "2027-05" }, "May 2027"],
    ["Year", { precision: "year", value: "2026" }, "2026"],
    ["TBD", { precision: "tbd", value: null }, "TBA"],
    ["Missing", null, "TBA"],
  ] as const;
  const { connect, state } = fixture([
    ...cases.map(([title, date], index) => ({
      addedAt: "2026-01-01T00:00:00Z",
      details: {
        ...game,
        id: 720 + index,
        title,
        release: date && { ...source, ...date },
        releasedAt: date?.precision === "day" ? date.value : null,
      },
    })),
    {
      addedAt: "2026-01-02T00:00:00Z",
      details: {
        ...game,
        id: 730,
        title: "Legacy",
        releasedAt: "2027-12-31",
      },
    },
  ]);
  state.saved = true;
  state.catalogOffline = true;
  state.manual = { ...entry("manual", "Wishlist"), xbox_status: "Wishlist" };
  state.savedDetails = {
    ...game,
    releasedAt: null,
    release: { ...source, precision: "quarter", value: "2027-Q2" },
  };
  await connect(context);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page);
  await expect(gameCard(page).locator("small.editorial-year")).toHaveText(
    "· 2027",
  );
  await gamesNav(page).click();
  const shelf = page.locator("[data-collection-results]");
  await expect(shelf.getByText("2027", { exact: true })).toHaveCount(3);
  await page
    .getByRole("combobox", { name: "Sort titles" })
    .selectOption("Release date");
  await expect(shelf.locator(".media-tile strong")).toHaveText([
    "Day",
    "Month",
    game.title,
    "Legacy",
    "Year",
    "TBD",
    "Missing",
  ]);
  const checks = [
    ...cases.map(([title, , label]) => [title, label] as const),
    [game.title, "Q2 2027"],
    ["Legacy", "2027"],
  ] as const;
  for (const [title, label] of checks) {
    await shelf.getByText(title, { exact: true }).click();
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    const date = dialog.locator(".game-catalog-facts dd").first();
    await expect(date).toHaveText(label);
    if (title === "Day") {
      await expect(date.locator("time")).toHaveAttribute(
        "datetime",
        "2028-02-29",
      );
      await expect(
        dialog.locator(".game-artwork-image img:not([data-artwork-pending])"),
      ).toHaveCount(2);
      await page.screenshot({
        path: info.outputPath("catalog-day.png"),
        animations: "disabled",
      });
    } else await expect(date.locator("time")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await expect(dialog).toHaveCount(0);
  }
  expect(state.catalogReads).toBe(0);
  expect(state.refreshes).toBe(0);
});

test("sorts Xbox / PlayStation using saved release metadata and restores recent order", async ({
  page,
  context,
}) => {
  const { connect, state } = fixture([
    {
      addedAt: "2026-03-01T00:00:00Z",
      details: {
        ...game,
        id: 721,
        title: "Resident Evil 10",
        releasedAt: null,
      },
    },
    {
      addedAt: "2026-02-01T00:00:00Z",
      details: {
        ...game,
        id: 722,
        title: "resident evil 2",
        releasedAt: "2000-01-01",
      },
    },
    {
      addedAt: "2026-01-01T00:00:00Z",
      details: {
        ...game,
        id: 723,
        title: "RESIDENT EVIL 3",
        releasedAt: "2010-01-01",
      },
    },
  ]);
  state.catalogOffline = true;
  await connect(context);
  await signIn(page);
  await gamesNav(page).click();
  const titles = page.locator(".media-grid .media-tile strong");
  const sort = page.getByRole("combobox", { name: "Sort titles" });
  await expect(sort).toHaveValue("Title");
  await expect(titles).toHaveText([
    "resident evil 2",
    "RESIDENT EVIL 3",
    "Resident Evil 10",
  ]);
  await sort.selectOption("Release date");
  await expect(titles).toHaveText([
    "RESIDENT EVIL 3",
    "resident evil 2",
    "Resident Evil 10",
  ]);
  await sort.selectOption("Recent");
  await expect(titles).toHaveText([
    "Resident Evil 10",
    "resident evil 2",
    "RESIDENT EVIL 3",
  ]);
  expect(state.catalogReads).toBe(0);
});

test("Steam detail navigation and status are isolated by AppID", async ({
  context,
  page,
}) => {
  const synthetic = fixture([
    { addedAt: "2026-01-01T00:00:00Z", details: game },
  ]);
  await synthetic.connect(context);
  const telemetryIds: string[] = [];
  const library = [
    {
      app_id: 10,
      title: game.title,
      igdb_id: game.id,
      status: "Playing",
      total_minutes: 0,
      recent_minutes: null,
      windows_minutes: 17,
      linux_minutes: null,
      macos_minutes: null,
      deck_minutes: null,
      last_played_at: null,
    },
    {
      app_id: 11,
      title: game.title,
      igdb_id: game.id,
      status: "Unassigned",
      total_minutes: 0,
      recent_minutes: null,
      windows_minutes: 0,
      linux_minutes: null,
      macos_minutes: null,
      deck_minutes: null,
      last_played_at: null,
    },
  ];
  await context.route(
    "https://fixture.supabase.co/rest/v1/steam_*",
    async (route) => {
      const url = new URL(route.request().url());
      const resource = url.pathname.split("/").at(-1);
      if (
        resource === "steam_library" &&
        route.request().method() === "PATCH"
      ) {
        expect(url.searchParams.get("app_id")).toBe("eq.11");
        expect(route.request().postDataJSON()).toEqual({ status: "Completed" });
        return route.fulfill({ json: { app_id: 11, status: "Completed" } });
      }
      if (resource === "steam_library") return route.fulfill({ json: library });
      if (resource === "steam_profile")
        return route.fulfill({ json: [{ display_name: null }] });
      const app = url.searchParams.get("app_id");
      if (app) telemetryIds.push(app);
      if (app === "eq.11") {
        const observed = "2026-01-01T00:00:00Z";
        if (resource === "steam_achievement_definitions")
          return route.fulfill({
            json: ["First", "Second"].map((name) => ({
              app_id: 11,
              achievement_key: name,
              name: name + " synthetic achievement",
              description: "A readable synthetic achievement description.",
              hidden: false,
              icon_url: "https://images.igdb.com/fixture-achievement.svg",
              locked_icon_url: null,
              definition_observed_at: observed,
              global_percent: "2.5",
              rarity_observed_at: observed,
            })),
          });
        if (resource === "steam_achievement_progress")
          return route.fulfill({
            json: [
              {
                app_id: 11,
                achievement_key: "First",
                unlocked: true,
                unlocked_at: observed,
                observed_at: observed,
              },
            ],
          });
      }
      return route.fulfill({ json: [] });
    },
  );
  await signIn(page);
  await gamesNav(page).click();
  await page.getByRole("link", { name: "Steam Collection" }).click();
  const trigger = page
    .getByRole("button", {
      name: "View " + game.title,
      exact: true,
    })
    .nth(1);
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: game.title });
  const catalog = dialog.locator(".game-catalog-facts");
  await expect(
    catalog.getByText("IGDB catalog date", { exact: true }),
  ).toBeVisible();
  await expect(catalog.locator("dd").first()).toHaveText("2001");
  await expect(catalog.locator("time")).toHaveCount(0);
  await expect(dialog.getByText("AppID", { exact: false })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /AppID/ })).toHaveCount(0);
  const achievements = dialog.getByRole("region", { name: "Achievements" });
  const cards = achievements.locator("ul.steam-telemetry-list > li");
  await expect(cards).toHaveCount(2);
  await expect(
    dialog.getByRole("heading", { name: "Personal statistics" }),
  ).toHaveCount(0);
  await expect(cards.first().getByRole("heading")).toHaveText(
    "First synthetic achievement",
  );
  await expect(cards.first().getByText("Unlocked at:")).toBeVisible();
  for (const card of await cards.all()) {
    await expect(card).toHaveCSS("display", "flex");
    const readable = await card.evaluate((item) => {
      const heading = item.querySelector("h4");
      const copy = item.querySelector<HTMLElement>(".steam-achievement-copy");
      return (
        heading !== null &&
        copy !== null &&
        heading.getBoundingClientRect().width >= 100 &&
        copy.scrollWidth <= copy.clientWidth + 1
      );
    });
    expect(readable).toBe(true);
  }
  const first = await cards.first().boundingBox();
  const second = await cards.nth(1).boundingBox();
  if (!first || !second) throw new Error("Missing achievement row layout");
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.height - 1);
  expect([...new Set(telemetryIds)]).toEqual(["eq.11"]);
  await dialog.getByRole("combobox").selectOption("Completed");
  await expect(dialog.getByRole("combobox")).toHaveValue("Completed");
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(
    page
      .getByRole("combobox", {
        name: "Status for " + game.title,
        exact: true,
      })
      .first(),
  ).toHaveValue("Playing");
  await page.goForward();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.getByRole("link", { name: "Xbox / PlayStation" }).click();
  await expect(
    page.getByRole("heading", { name: "Digital memories.", exact: true }),
  ).toBeVisible();
  await expect(gameCard(page)).toContainText("Platform not assigned");
  await expect(gameCard(page)).not.toContainText("Backlog");
  await page.goto(base + "#steam/11");
  await expect(dialog).toBeVisible();
  await dialog
    .locator(".release-watch summary")
    .filter({ hasText: "Off" })
    .click();
  const choice = dialog.getByLabel("Watch for date changes");
  await expect(choice).toBeVisible();
  const controls = dialog.locator(".profile-record");
  await expect(controls.locator("select").first()).toHaveAccessibleName(
    "Status for " + game.title,
  );
  for (const control of [
    controls.getByLabel("Status for " + game.title),
    controls.locator("summary"),
    choice,
  ]) {
    const box = await control.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  }
  expect(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await controls.screenshot({
    path: test.info().outputPath("steam-controls.png"),
    animations: "disabled",
    scale: "css",
  });
  await choice.selectOption("6");
  await expect(dialog.getByText(/Waiting for the first check/)).toBeVisible();
  await expect(
    dialog.getByText(/Enable notifications in Settings/),
  ).toBeVisible();
  await choice.selectOption("0");
  await expect(
    dialog.locator(".release-watch summary").filter({ hasText: "Off" }),
  ).toBeVisible();
});

test("Steam Ignored status persists and filters only the normal shelf", async ({
  context,
  page,
}, info) => {
  const { connect } = fixture([
    { addedAt: "2026-01-01T00:00:00Z", details: game },
    {
      addedAt: "2026-01-02T00:00:00Z",
      details: { ...game, id: 721, cover: null, artwork: "steam_landscape" },
    },
  ]);
  await connect(context);
  const icon =
    "https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/12/fixture.jpg";
  await context.route(icon, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#806b70"/></svg>',
    }),
  );
  await context.route("https://fixture.supabase.co/auth/v1/logout**", (route) =>
    route.fulfill({ status: 204 }),
  );
  const library = [
    {
      app_id: 10,
      title: "Orbit Demo",
      status: "Unassigned",
      total_minutes: 20,
    },
    {
      app_id: 11,
      title: "Orbit 2",
      status: "Playing",
      total_minutes: 10,
      igdb_id: 721,
    },
    {
      app_id: 12,
      title: "Orbit 3",
      status: "Backlog",
      total_minutes: 30,
      igdb_id: null,
      icon_url: icon,
    },
  ].map((row) => ({ igdb_id: game.id, last_played_at: null, ...row }));
  await context.route(
    "https://fixture.supabase.co/rest/v1/steam_*",
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      switch (url.pathname.split("/").at(-1)) {
        case "steam_library":
          if (request.method() === "PATCH") {
            expect(url.searchParams.get("app_id")).toBe("eq.10");
            expect(url.searchParams.get("removed_at")).toBe("is.null");
            library[0]!.status = request.postDataJSON().status;
            return route.fulfill({
              json: { app_id: 10, status: library[0]!.status },
            });
          }
          return route.fulfill({ json: library });
        case "steam_profile":
          return route.fulfill({
            json: [{ display_name: "Synthetic profile" }],
          });
        case "steam_achievement_summary":
          return route.fulfill({
            json: [
              {
                app_id: 10,
                perfect_game: true,
                availability: { schema: "complete", progress: "complete" },
                attempted_at: "2026-01-01T00:00:00Z",
                definitions_at: "2026-01-01T00:00:00Z",
                progress_at: "2026-01-01T00:00:00Z",
              },
            ],
          });
        default:
          return route.fulfill({ json: [] });
      }
    },
  );
  const openSteam = async () => {
    await gamesNav(page).click();
    await page.getByRole("link", { name: "Steam Collection" }).click();
  };
  await signIn(page);
  await openSteam();
  const status = page.getByLabel("Status for Orbit Demo", { exact: true });
  const controls = page.getByRole("group", { name: "Find Steam games" });
  const filter = controls.getByRole("combobox", { name: /^Status\b/ });
  const hide = controls.getByRole("checkbox", { name: "Hide ignored games" });
  const rows = page
    .getByRole("list", { name: "Imported Steam games" })
    .getByRole("button");
  await expect(status).toHaveValue("Unassigned");
  await status.selectOption("Ignored");
  await expect(status).toHaveValue("Ignored");
  await page.reload();
  await expect(status).toHaveValue("Ignored");
  await expect(hide).not.toBeChecked();
  await expect(rows).toHaveCount(3);
  await expect(page.getByText("3 games shown", { exact: true })).toBeVisible();
  const libraryRows = page
    .getByRole("list", { name: "Imported Steam games" })
    .getByRole("listitem");
  await expect(
    libraryRows.filter({ hasText: "Orbit 2" }).locator(".poster-landscape"),
  ).toHaveAttribute("src", /t_720p\/steam_landscape\.jpg$/);
  await expect(
    libraryRows.filter({ hasText: "Orbit 3" }).locator(".poster-icon"),
  ).toHaveAttribute("src", icon);
  await inspectPoster(
    libraryRows.filter({ hasText: "Orbit Demo" }),
    info,
    "steam-library",
    /t_(?:cover_big(?:_2x)?|1080p)\/fixture_cover\.jpg$/,
  );
  await expect(
    page.getByLabel("Status for Orbit 3").locator("option:checked"),
  ).toHaveText("No active status");
  await expect(filter.getByRole("option", { name: "Backlog" })).toHaveCount(0);
  await hide.evaluate((input) => input.scrollIntoView({ block: "center" }));
  await page.screenshot({
    path: info.outputPath("steam-ignored.png"),
    fullPage: info.project.name === "desktop",
    animations: "disabled",
  });

  const search = controls.getByRole("searchbox");
  await page.emulateMedia({ reducedMotion: "reduce" });
  if (info.project.name === "iphone") {
    await controls.getByText("Hide ignored games", { exact: true }).tap();
  } else {
    await hide.focus();
    await hide.press("Space");
  }
  await expect(hide).toBeChecked();
  await search.fill("orbit");
  await controls.getByLabel("Sort by").selectOption("Playtime");
  await expect(rows).toHaveText(["Orbit 3", "Orbit 2"]);
  await expect(page.getByText("2 games shown", { exact: true })).toBeVisible();
  await search.fill("demo");
  await expect(
    page.getByText("No Steam games match these filters."),
  ).toBeVisible();
  await expect(page.getByText("0 games shown", { exact: true })).toBeVisible();
  await filter.selectOption("Ignored");
  await expect(rows).toHaveText(["Orbit Demo"]);
  await expect(page.getByText("1 game shown", { exact: true })).toBeVisible();
  await filter.selectOption("All");
  await hide.uncheck();
  await expect(rows).toHaveText(["Orbit Demo"]);
  await hide.check();
  await page.getByRole("link", { name: "Perfect Games", exact: true }).click();
  await expect(hide).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "View Orbit Demo" }),
  ).toBeVisible();
  await expect(
    page.getByText("Verified Perfect Game", { exact: true }),
  ).toBeVisible();
  await inspectPoster(
    page
      .getByRole("list", { name: "Perfect Games" })
      .getByRole("listitem")
      .filter({ hasText: "Orbit Demo" }),
    info,
    "perfect-games",
    /t_(?:cover_big(?:_2x)?|1080p)\/fixture_cover\.jpg$/,
  );

  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("button", { name: "Continue with GitHub" }),
  ).toBeVisible();
  await signIn(page);
  await openSteam();
  await expect(status).toHaveValue("Ignored");
  for (const next of ["Unassigned", "Wishlist", "Playing", "Completed"]) {
    await status.selectOption(next);
    await expect(status).toHaveValue(next);
    await status.selectOption("Ignored");
    await expect(status).toHaveValue("Ignored");
  }
});

test("Steam sync pauses, resumes and refreshes the shelf without remounting unchanged artwork", async ({
  context,
  page,
}) => {
  const { connect, state } = fixture();
  state.saved = true;
  await connect(context);
  const coverRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.hostname === "images.igdb.com" &&
      url.pathname.endsWith("/fixture_cover.jpg")
    )
      coverRequests.push(url.pathname);
  });
  let requests = 0;
  let processed = 0;
  const observed = "2026-01-01T00:00:00Z";
  const acceptedRun = {
    id: "synthetic-run",
    state: "running",
    checkpoint: { processed: 0, total: 15 },
    finished_at: null as string | null,
  };
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await context.route(
    "https://fixture.supabase.co/functions/v1/steam?op=sync",
    async (route) => {
      requests++;
      expect(route.request().method()).toBe("POST");
      expect(route.request().postData()).toBeNull();
      if (requests === 1) {
        await gate;
        processed = 10;
        state.savedDetails = { ...game, artwork: "refreshed_landscape" };
      } else {
        processed = 15;
        state.savedDetails = {
          ...state.savedDetails,
          cover: "refreshed_cover",
        };
        acceptedRun.state = "succeeded";
        acceptedRun.finished_at = observed;
      }
      acceptedRun.checkpoint.processed = processed;
      return route.fulfill({
        json: {
          state: acceptedRun.state,
          runId: acceptedRun.id,
          processed,
          total: 15,
        },
      });
    },
  );
  await context.route(
    "https://fixture.supabase.co/rest/v1/steam_*",
    async (route) => {
      const url = new URL(route.request().url());
      switch (url.pathname.split("/").at(-1)) {
        case "steam_profile":
          return route.fulfill({
            json: processed > 0 ? [{ display_name: null }] : [],
          });
        case "steam_sync_runs":
          return route.fulfill({
            json:
              processed === 0 ||
              (url.searchParams.has("state") && processed < 15)
                ? []
                : [acceptedRun],
          });
        case "steam_recent_activity":
          return route.fulfill({
            json:
              processed === 15 ? [{ observed_at: observed, games: [] }] : [],
          });
        case "steam_library":
          return route.fulfill({
            json: [
              {
                app_id: 23,
                title: game.title,
                igdb_id: game.id,
                status: processed > 0 ? "Wishlist" : "Unassigned",
                total_minutes: null,
                icon_url: `https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/23/icon-${processed}.jpg`,
              },
              ...(processed > 0
                ? [
                    {
                      app_id: 21,
                      title: "Synthetic low",
                      igdb_id: null,
                      status: "Unassigned",
                      total_minutes: null,
                    },
                    {
                      app_id: 22,
                      title: "Synthetic high",
                      igdb_id: null,
                      status: "Playing",
                      total_minutes: 0,
                    },
                  ]
                : []),
            ],
          });
        default:
          return route.fulfill({ json: [] });
      }
    },
  );

  await signIn(page);
  await gamesNav(page).click();
  await page.getByRole("link", { name: "Steam Collection" }).click();
  await expect(
    page.getByText("No Steam profile has been imported."),
  ).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: game.title });
  const poster = row.locator(
    ".game-artwork-image img:not([data-artwork-pending])",
  );
  await row.scrollIntoViewIfNeeded();
  await expect(poster).toHaveAttribute("src", /fixture_cover\.jpg$/);
  const original = await poster.elementHandle();
  const initialRequests = [...coverRequests];
  expect(initialRequests).toHaveLength(1);
  await page
    .locator("summary")
    .filter({ hasText: "Steam synchronization" })
    .click();
  await page.getByRole("button", { name: "Sync library and activity" }).click();
  await expect(
    page.getByRole("button", { name: "Sync achievements" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Stop after this batch" }).click();
  release();
  await expect(
    page.getByText(/Paused.*10 \/ 15 games processed/),
  ).toBeVisible();
  await expect(
    page.getByText("Saved library checkpoint: 10 / 15 games processed."),
  ).toBeVisible();
  expect(requests).toBe(1);
  await expect(
    page.getByLabel("Status for " + game.title, { exact: true }),
  ).toHaveValue("Wishlist");
  await expect(poster).toHaveCSS("opacity", "1");
  expect(await poster.evaluate((image, old) => image === old, original)).toBe(
    true,
  );
  expect(coverRequests).toEqual(initialRequests);

  await page
    .getByRole("button", { name: "Resume library and activity" })
    .click();
  await expect(
    page.getByText(/Library and activity synchronization finished.*15 \/ 15/),
  ).toBeVisible();
  await expect(page.getByText(/0 recently played/)).toBeVisible();
  expect(requests).toBe(2);
  await row
    .locator('img[src$="/refreshed_cover.jpg"]')
    .scrollIntoViewIfNeeded();
  await expect(poster).toHaveAttribute("src", /refreshed_cover\.jpg$/);
  expect(await poster.evaluate((image, old) => image === old, original)).toBe(
    false,
  );
  expect(coverRequests).toEqual(initialRequests);
  await original.dispose();

  const controls = page.getByRole("group", { name: "Find Steam games" });
  await controls.getByLabel("Sort by").selectOption("Playtime");
  await expect(
    page
      .getByRole("list", { name: "Imported Steam games" })
      .getByRole("button")
      .first(),
  ).toHaveAccessibleName(/Synthetic high/);
  const search = controls.getByRole("searchbox");
  await search.fill("21");
  await expect(
    page.getByRole("button", { name: /View Synthetic low/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /View Synthetic high/ }),
  ).toHaveCount(0);
  await controls
    .getByRole("combobox", { name: "Status", exact: true })
    .selectOption("Playing");
  await expect(
    page.getByText("No Steam games match these filters."),
  ).toBeVisible();
});

test("narrow game profile falls back to the cover and retains the verified watch on update failure", async ({
  page,
  context,
}, info) => {
  const { connect } = fixture([
    {
      addedAt: "2026-03-01T00:00:00Z",
      details: {
        ...game,
        title: "Synthetic Observatory: The Expedition Beyond the Last Signal",
        genres: ["Role-playing", "Adventure", "Puzzle"],
        platforms: [
          "Nintendo Switch",
          "PlayStation 5",
          "Xbox Series X|S",
          "PC",
        ],
      },
    },
  ]);
  await connect(context);
  await context.route("**/fixture_backdrop.jpg", (route) =>
    route.fulfill({ status: 404 }),
  );
  await context.route("**/rpc/release_setting", (route) => {
    const body = route.request().postDataJSON();
    expect(body.p_target).toBe("game/manual-713");
    if (body.p_platform === 0) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({
      json: {
        enabled: true,
        choices: [167],
        platform: 167,
        reason: "verified",
        date: "2027-01-15",
        checked: "2026-12-01T00:00:00Z",
        region: "worldwide",
        devices: 2,
      },
    });
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page);
  await gamesNav(page).click();
  await gameCard(page).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".tmdb-backdrop img")).toHaveAttribute(
    "src",
    /fixture_cover\.jpg$/,
  );
  const watch = dialog.locator(".release-watch");
  const toggle = watch.locator("summary");
  await expect(toggle).toContainText("Watching");
  await page.screenshot({
    path: info.outputPath("long-title.png"),
    scale: "css",
  });
  await toggle.click();
  await expect(watch.getByRole("status")).toContainText(
    "2027-01-15 · Worldwide",
  );
  await expect(watch.getByRole("status")).toContainText(
    "Subscribed devices: 2",
  );
  const choice = watch.getByRole("combobox");
  await choice.selectOption("0");
  await expect(toggle).toContainText("Unavailable");
  await expect(watch.getByRole("alert")).toBeVisible();
  await expect(choice).toHaveValue("167");
  await watch.scrollIntoViewIfNeeded();
  expect(
    await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await page.screenshot({
    path: info.outputPath("watch-error.png"),
    scale: "css",
  });
});

test("keeps the decoded poster during resize and recovers when saved artwork changes", async ({
  page,
  context,
}) => {
  const { connect, state } = fixture([
    {
      addedAt: "2026-03-01T00:00:00Z",
      details: {
        ...game,
        id: 721,
        title: "Resize fixture",
        cover: "resize_cover",
        artwork: null,
      },
    },
    {
      addedAt: "2026-02-01T00:00:00Z",
      details: {
        ...game,
        id: 722,
        title: "Invalid fixture",
        cover: "invalid.jpg",
        artwork: "fallback_art",
      },
    },
    {
      addedAt: "2026-01-01T00:00:00Z",
      details: {
        ...game,
        id: 723,
        title: "Missing fixture",
        cover: null,
        artwork: null,
      },
    },
  ]);
  state.saved = true;
  state.savedDetails = {
    ...game,
    cover: "broken_cover",
    artwork: "broken_backdrop",
  };
  state.manual = { ...entry("manual", "Wishlist"), xbox_status: "Wishlist" };
  await connect(context);

  const requests: string[] = [];
  let rejectUpgrade!: () => void;
  const waitForRejection = new Promise<void>((resolve) => {
    rejectUpgrade = resolve;
  });
  await context.route("https://images.igdb.com/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path.includes("broken_")) return route.fulfill({ status: 404 });
    if (path.endsWith("/t_cover_big_2x/resize_cover.jpg")) {
      await waitForRejection;
      return route.fulfill({ status: 503 });
    }
    return route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="48"><rect width="32" height="48" fill="#806b70"/></svg>',
    });
  });
  await signIn(page);
  await page.addStyleTag({
    content: ".console-gallery .media-tile-art { width: 70px; height: 90px; }",
  });
  await gamesNav(page).click();
  const tile = (title: string) =>
    page.locator(".console-gallery .media-tile").filter({ hasText: title });
  const button = tile("Resize fixture");
  const frame = button.locator(".media-tile-art");
  const cover = frame.locator("img:not([data-artwork-pending])");
  await frame.scrollIntoViewIfNeeded();
  await expect(cover).toHaveAttribute("src", /t_cover_big\/resize_cover\.jpg$/);
  await expect(cover).toHaveCSS("object-fit", "scale-down");
  expect(
    await cover.evaluate((img: HTMLImageElement) => [
      img.naturalWidth,
      img.naturalHeight,
    ]),
  ).toEqual([32, 48]);
  await expect(cover).toHaveAttribute("loading", "lazy");

  const resize = async (target: number) => {
    await frame.evaluate((element, width) => {
      Object.assign(element.style, {
        width: `${width}px`,
        height: `${width * 1.3}px`,
      });
    }, target);
  };
  const dpr = await page.evaluate(() => window.devicePixelRatio);
  const larger = Math.ceil(300 / dpr);
  await resize(larger);
  const pending = frame.locator("img[data-artwork-pending]");
  await expect(pending).toHaveAttribute(
    "src",
    /t_cover_big_2x\/resize_cover\.jpg$/,
  );
  await expect(pending).toHaveCSS("opacity", "0");
  await expect(cover).toBeVisible();
  rejectUpgrade();
  await expect(pending).toHaveCount(0);
  await expect(cover).toHaveAttribute("src", /t_cover_big\/resize_cover\.jpg$/);

  await resize(larger + 5);
  await resize(Math.ceil(550 / dpr));
  await expect(cover).toHaveAttribute("src", /t_1080p\/resize_cover\.jpg$/);
  await resize(70);
  await expect(frame).toHaveCSS("width", "70px");

  const invalid = tile("Invalid fixture");
  await invalid.scrollIntoViewIfNeeded();
  await expect(invalid.locator(".poster-landscape")).toHaveAttribute(
    "src",
    /t_720p\/fallback_art\.jpg$/,
  );
  await expect(
    tile("Missing fixture").locator(".poster-fallback"),
  ).toBeVisible();
  const broken = tile(game.title);
  await broken.scrollIntoViewIfNeeded();
  await expect(broken.locator(".poster-fallback")).toBeVisible();
  expect(requests.some((path) => path.includes("invalid.jpg"))).toBe(false);
  expect(requests.filter((path) => path.endsWith("/resize_cover.jpg"))).toEqual(
    [
      "/igdb/image/upload/t_cover_big/resize_cover.jpg",
      "/igdb/image/upload/t_cover_big_2x/resize_cover.jpg",
      "/igdb/image/upload/t_1080p/resize_cover.jpg",
    ],
  );

  await broken.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".poster-fallback")).toBeVisible();
  await expect(dialog.locator(".tmdb-backdrop")).toHaveCount(0);
  state.savedDetails = { ...game, cover: "recovered_cover" };
  await xbox(page).selectOption("Playing");
  await savePlatforms(page).click();
  const recovered = dialog.getByRole("img", { name: game.title + " poster" });
  await expect(recovered).toHaveAttribute("src", /recovered_cover\.jpg$/);
  await expect(recovered).not.toHaveAttribute("data-artwork-pending", "true");
  await expect(dialog.locator(".tmdb-backdrop img")).not.toHaveAttribute(
    "data-artwork-pending",
    "true",
  );
});

for (const higherSucceeds of [false, true]) {
  test(`artwork race: ${higherSucceeds ? "higher decode wins over a late lower decode" : "lower request survives a higher request failure"}`, async ({
    page,
    context,
  }) => {
    const { connect } = fixture([
      {
        addedAt: "2026-03-01T00:00:00Z",
        details: { ...game, cover: "race_cover", artwork: null },
      },
    ]);
    await connect(context);

    let releaseLower!: () => void;
    let releaseHigher!: () => void;
    const lower = new Promise<void>((resolve) => {
      releaseLower = resolve;
    });
    const higher = new Promise<void>((resolve) => {
      releaseHigher = resolve;
    });
    const requests: string[] = [];
    await context.route(
      "https://images.igdb.com/**/race_cover.jpg",
      async (route) => {
        const tier = new URL(route.request().url()).pathname.split("/").at(-2)!;
        requests.push(tier);
        if (tier === "t_cover_big" && !higherSucceeds) await lower;
        if (tier === "t_cover_big_2x") {
          await higher;
          if (!higherSucceeds) return route.fulfill({ status: 503 });
        }
        return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="264" height="374"><rect width="264" height="374" fill="#806b70"/></svg>',
        });
      },
    );

    if (higherSucceeds) {
      await page.addInitScript(() => {
        const decode = HTMLImageElement.prototype.decode;
        HTMLImageElement.prototype.decode = async function () {
          await decode.call(this);
          if (!this.src.endsWith("/t_cover_big/race_cover.jpg")) return;
          const ready = new Promise<void>((resolve) =>
            window.addEventListener("release-lower-decode", () => resolve(), {
              once: true,
            }),
          );
          document.documentElement.dataset.lowerDecoding = "true";
          await ready;
        };
      });
    }

    try {
      await signIn(page);
      await page.addStyleTag({
        content:
          ".console-gallery .media-tile-art { width: 70px; height: 90px; }",
      });
      await gamesNav(page).click();
      const frame = page.locator(".console-gallery .media-tile-art");
      await frame.scrollIntoViewIfNeeded();
      const lowerImage = frame.locator('img[src*="/t_cover_big/"]');
      const higherImage = frame.locator('img[src*="/t_cover_big_2x/"]');
      await expect.poll(() => requests).toEqual(["t_cover_big"]);
      if (higherSucceeds) {
        await expect(page.locator("html")).toHaveAttribute(
          "data-lower-decoding",
          "true",
        );
      }
      await expect(lowerImage).toHaveAttribute("data-artwork-pending", "true");
      await frame.evaluate((element) => {
        const width = Math.ceil(300 / window.devicePixelRatio);
        element.style.width = `${width}px`;
        element.style.height = `${width * 1.3}px`;
      });
      await expect
        .poll(() => requests)
        .toEqual(["t_cover_big", "t_cover_big_2x"]);
      await expect(lowerImage).toHaveCount(1);

      releaseHigher();
      const decoded = frame.locator("img:not([data-artwork-pending])");
      if (higherSucceeds) {
        await expect(decoded).toHaveAttribute(
          "src",
          /t_cover_big_2x\/race_cover\.jpg$/,
        );
        await page.evaluate(async () => {
          window.dispatchEvent(new Event("release-lower-decode"));
          await new Promise(requestAnimationFrame);
        });
        await expect(decoded).toHaveAttribute(
          "src",
          /t_cover_big_2x\/race_cover\.jpg$/,
        );
        await expect(lowerImage).toHaveCount(0);
      } else {
        await expect(higherImage).toHaveCount(0);
        await expect(lowerImage).toHaveAttribute(
          "data-artwork-pending",
          "true",
        );
        await expect(frame.locator(".poster-fallback")).toHaveCount(0);
        releaseLower();
        await expect(decoded).toHaveAttribute(
          "src",
          /t_cover_big\/race_cover\.jpg$/,
        );
      }
      await expect(decoded).toHaveCount(1);
      await expect(decoded).toHaveCSS("opacity", "1");
      await expect(frame.locator(".poster-fallback")).toHaveCount(0);
      expect(requests).toEqual(["t_cover_big", "t_cover_big_2x"]);
    } finally {
      releaseLower();
      releaseHigher();
    }
  });
}

test("Collection Shelf keeps the decoded cover when only its landscape fallback changes", async ({
  page,
  context,
}) => {
  const { connect, state } = fixture();
  state.saved = true;
  state.manual = { ...entry("manual", "Wishlist"), xbox_status: "Wishlist" };
  await connect(context);

  const coverRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.hostname === "images.igdb.com" &&
      url.pathname.endsWith("/fixture_cover.jpg")
    )
      coverRequests.push(url.pathname);
  });

  await signIn(page);
  await gamesNav(page).click();
  const tile = page
    .locator("[data-collection-results]")
    .getByRole("button", { name: new RegExp(game.title) });
  const poster = tile.locator(
    ".game-artwork-image img:not([data-artwork-pending])",
  );
  await tile.scrollIntoViewIfNeeded();
  await expect(poster).toHaveAttribute("src", /fixture_cover\.jpg$/);
  const original = await poster.elementHandle();
  expect(coverRequests.length).toBeGreaterThan(0);

  await tile.click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("img", { name: game.title + " poster" }),
  ).not.toHaveAttribute("data-artwork-pending", "true");
  await expect(dialog.locator(".tmdb-backdrop img")).toHaveAttribute(
    "src",
    /fixture_backdrop\.jpg$/,
  );
  const beforeRefresh = [...coverRequests];

  state.savedDetails = { ...game, artwork: "replacement_landscape" };
  await xbox(page).selectOption("Playing");
  await savePlatforms(page).click();
  await expect(dialog.locator(".tmdb-backdrop img")).toHaveAttribute(
    "src",
    /replacement_landscape\.jpg$/,
  );
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await expect(poster).toHaveAttribute("src", /fixture_cover\.jpg$/);
  await expect(poster).toBeVisible();
  expect(await poster.evaluate((image, old) => image === old, original)).toBe(
    true,
  );
  expect(coverRequests).toEqual(beforeRefresh);

  await tile.click();
  state.savedDetails = { ...state.savedDetails, cover: "replacement_cover" };
  await xbox(page).selectOption("Completed");
  await savePlatforms(page).click();
  await expect(
    dialog.getByRole("img", { name: game.title + " poster" }),
  ).toHaveAttribute("src", /replacement_cover\.jpg$/);
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await tile.scrollIntoViewIfNeeded();
  await expect(poster).toHaveAttribute("src", /replacement_cover\.jpg$/);
  expect(await poster.evaluate((image, old) => image === old, original)).toBe(
    false,
  );
  await original.dispose();
});

test("release alert opens the exact saved game and exposes opt-in and device state", async ({
  page,
  context,
}, info) => {
  const { connect, state } = fixture();
  const id = "10000000-0000-4000-8000-000000000009";
  state.saved = true;
  state.manual = {
    ...entry("manual", "Wishlist"),
    id,
    playstation_status: "Wishlist",
  };
  await connect(context);
  await signIn(page);
  await expect(gamesNav(page)).toBeVisible();
  await page.goto(base + "#game/" + id);
  const detail = page.getByRole("dialog", { name: game.title });
  await detail
    .locator(".release-watch summary")
    .filter({ hasText: "Off" })
    .click();
  const choice = detail.getByLabel("Watch for date changes");
  await choice.selectOption("167");
  await expect(detail.getByText(/Waiting for the first check/)).toBeVisible();
  await expect(
    detail.getByText(/Enable notifications in Settings/),
  ).toBeVisible();
  await detail.locator(".release-watch").screenshot({
    path: info.outputPath("alerts.png"),
    animations: "disabled",
  });
  await page.goBack();
  await expect(detail).toHaveCount(0);
});

test("a cold game link fetches behind the opening and only then takes focus", async ({
  page,
  context,
}) => {
  const { connect, state } = fixture();
  const id = "10000000-0000-4000-8000-000000000009";
  state.saved = true;
  state.manual = {
    ...entry("manual", "Wishlist"),
    id,
    playstation_status: "Wishlist",
  };
  await connect(context);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page);
  await expect(gamesNav(page)).toBeVisible();
  await page.goto("about:blank");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 2000);
  await page.goto(base + "#game/" + id);
  const intro = page.locator(".opening");
  await expect(page.locator("[inert] dialog")).toHaveCount(1);
  await expect(page.locator("[inert] dialog[open]")).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await expect(page.locator("[inert] dialog[open]")).toHaveCount(0);
  await expect(intro).toHaveAttribute("data-cut", "full");
  await page.clock.fastForward(4360);
  await expect(intro).toHaveAttribute("data-phase", "leaving");
  await page.clock.fastForward(140);
  const dialog = page.getByRole("dialog", { name: game.title });
  await expect(
    dialog.getByRole("button", { name: "Close dialog" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".opening")).toHaveCount(0);
  await expect(page).toHaveURL(base + "#game");
});
