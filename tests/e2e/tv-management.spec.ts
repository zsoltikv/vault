import { waitForOpening } from "./opening";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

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

type StoredSeason = {
  entry_id: string;
  season_number: number;
  watched: boolean;
};

async function setupTvFixture(
  context: BrowserContext,
  options: { failSeason?: boolean } = {},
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

  const storedEntries: StoredEntry[] = [];
  const storedSeasons: StoredSeason[] = [];

  await context.route("https://image.tmdb.org/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#161410"/><text x="20" y="150" fill="#D4AF37" font-size="18">POSTER</text></svg>`,
    }),
  );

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
        for (let i = storedSeasons.length - 1; i >= 0; i--) {
          if (storedSeasons[i]!.entry_id === idFilter)
            storedSeasons.splice(i, 1);
        }
        return route.fulfill({ status: 200, json: removed });
      }
    }

    if (path.endsWith("/season_progress")) {
      if (req.method() === "GET") {
        return route.fulfill({ status: 200, json: storedSeasons });
      }
      if (req.method() === "POST") {
        if (options.failSeason) {
          return route.fulfill({
            status: 500,
            json: { message: "Season update failed" },
          });
        }
        const body = req.postDataJSON() as StoredSeason;
        const existing = storedSeasons.find(
          (s) =>
            s.entry_id === body.entry_id &&
            s.season_number === body.season_number,
        );
        if (existing) existing.watched = body.watched;
        else storedSeasons.push(body);
        return route.fulfill({ status: 200, json: body });
      }
    }

    if (
      path.endsWith("/external_identifiers") ||
      path.endsWith("/tmdb_metadata")
    ) {
      return route.fulfill({ status: 200, json: [] });
    }

    if (path.endsWith("/save_tmdb_details")) {
      const payload = req.postDataJSON() as {
        p_details: { id: number; title: string };
        p_status: string | null;
      };
      const extId = String(payload.p_details.id);
      const existing = storedEntries.find(
        (e) =>
          e.kind === "tv" &&
          e.primary_provider === "tmdb" &&
          e.primary_external_id === extId,
      );
      if (existing) {
        if (payload.p_status === null) {
          return route.fulfill({ status: 200, json: existing.id });
        }
        return route.fulfill({
          status: 409,
          json: { code: "23505", message: "duplicate" },
        });
      }
      const newId = `tv-${extId}`;
      storedEntries.unshift({
        id: newId,
        kind: "tv",
        title: payload.p_details.title,
        status: payload.p_status ?? "Watchlist",
        added_at: "2026-02-01T00:00:00Z",
        primary_provider: "tmdb",
        primary_external_id: extId,
      });
      return route.fulfill({ status: 200, json: newId });
    }

    if (path.endsWith("/functions/v1/tmdb")) {
      const op = url.searchParams.get("op");
      const kind = url.searchParams.get("kind");
      if (op === "search" && kind === "tv") {
        return route.fulfill({
          status: 200,
          json: {
            page: 1,
            totalPages: 1,
            results: [
              {
                kind: "tv",
                id: 95396,
                title: "Severance",
                originalTitle: null,
                date: "2022-02-18",
                year: 2022,
                overview: "Mark leads a team of office workers.",
                poster: "/sev.jpg",
                backdrop: "/sev-bg.jpg",
                genreIds: [18],
              },
            ],
          },
        });
      }
      if (op === "details" && kind === "tv") {
        return route.fulfill({
          status: 200,
          json: {
            kind: "tv",
            id: 95396,
            title: "Severance",
            originalTitle: null,
            date: "2022-02-18",
            year: 2022,
            overview: "Mark leads a team of office workers.",
            poster: "/sev.jpg",
            backdrop: "/sev-bg.jpg",
            genreIds: [18],
            genres: [{ id: 18, name: "Drama" }],
            runtime: null,
            seasons: [
              { number: 0, name: "Specials", poster: null, episodeCount: 1 },
              { number: 1, name: "Season 1", poster: null, episodeCount: 9 },
              { number: 2, name: "Season 2", poster: null, episodeCount: 10 },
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

test("add TV show, track seasons and specials without auto-completing, refresh metadata, and remove", async ({
  page,
  context,
}, info) => {
  await setupTvFixture(context);
  await login(page);

  await expect(page.locator(".metrics b")).toHaveText(["0", "0", "0", "0"]);

  await page
    .getByRole("button", { name: "Search collection", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "TV Shows", exact: true }).click();
  await dialog.getByRole("searchbox").fill("Severance");

  const addGroup = dialog.getByRole("group", { name: "Add Severance" });
  await addGroup.getByRole("button", { name: "+ Watching" }).click();
  await expect(
    dialog.getByText('"Severance" added to Watching.'),
  ).toBeVisible();

  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.locator(".metrics b")).toHaveText(["0", "1", "0", "0"]);

  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "TV Shows" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Continuing stories." }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Severance Watching/ }).click();

  const detail = page.getByRole("dialog");
  await expect(
    detail.getByText("0 of 2 seasons watched · 0 of 1 specials"),
  ).toBeVisible();

  // Mark Season 1 and Season 2 watched; manual status stays Watching
  const seasonButtons = detail.getByRole("button", { name: "Mark watched" });
  await seasonButtons.nth(0).click();
  await expect(
    detail.getByText("1 of 2 seasons watched · 0 of 1 specials"),
  ).toBeVisible();

  await detail.getByRole("button", { name: "Mark watched" }).nth(0).click();
  await expect(
    detail.getByText("2 of 2 seasons watched · 0 of 1 specials"),
  ).toBeVisible();
  await expect(detail.getByText("In archive · Watching")).toBeVisible();

  await page.screenshot({ path: info.outputPath("tv-detail-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: info.outputPath("tv-detail-iphone.png") });
  await page.setViewportSize({ width: 1280, height: 720 });

  // Refresh metadata preserves season progress
  await detail.getByRole("button", { name: "Refresh metadata" }).click();
  await expect(
    detail.getByText(
      "Metadata refreshed without changing status or season progress.",
    ),
  ).toBeVisible();
  await expect(
    detail.getByText("2 of 2 seasons watched · 0 of 1 specials"),
  ).toBeVisible();
  await expect(detail.getByText("In archive · Watching")).toBeVisible();

  // Change status manually to Completed
  await detail
    .getByRole("group", { name: "TV show status" })
    .getByRole("button", { name: "Completed", exact: true })
    .click();
  await expect(detail.getByText("In archive · Completed")).toBeVisible();

  // Remove with explicit confirmation
  await detail.getByRole("button", { name: "Remove", exact: true }).click();
  await detail
    .getByRole("button", { name: "Confirm removal", exact: true })
    .click();
  await expect(detail).toHaveCount(0);

  await page
    .getByRole("navigation", { name: "Archive" })
    .getByRole("link", { name: "Overview" })
    .click();
  await expect(page.locator(".metrics b")).toHaveText(["0", "0", "0", "0"]);
});

test("failed season progress mutation shows accessible error", async ({
  page,
  context,
}) => {
  await setupTvFixture(context, { failSeason: true });
  await login(page);

  await page
    .getByRole("button", { name: "Search collection", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "TV Shows", exact: true }).click();
  await dialog.getByRole("searchbox").fill("Severance");
  await dialog
    .getByRole("group", { name: "Add Severance" })
    .getByRole("button", { name: "+ Watching" })
    .click();
  await dialog
    .getByRole("button", { name: /Severance/ })
    .first()
    .click();

  await dialog.getByRole("button", { name: "Mark watched" }).first().click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Unable to update your archive right now.",
  );
});
