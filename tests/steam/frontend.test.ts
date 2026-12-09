import { createElement } from "react";
import { createClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  SteamLibrary,
  steamDetailAppId,
} from "../../src/features/steam/SteamCollection";
import { SteamPlaytime } from "../../src/features/steam/SteamGameDetail";
import {
  SteamTelemetry,
  type Telemetry,
} from "../../src/features/steam/SteamTelemetry";
import { steamShelf } from "../../src/features/steam/steamShelf";
import { SteamSyncPanel } from "../../src/features/steam/SteamSyncPanel";
import type { Database } from "../../src/services/database";
import {
  loadSteamCollection,
  loadSteamTelemetry,
  saveSteamStatus,
} from "../../src/services/steam";
import type { SteamLibraryRow } from "../../src/services/steamRows";

const observed = "2026-01-01T00:00:00Z";
const exact = "-9007199254740993.000000000000000001";
const signal = () => new AbortController().signal;

function game(
  appId: number,
  overrides: Partial<SteamLibraryRow> = {},
): SteamLibraryRow {
  return {
    app_id: appId,
    title: null,
    igdb_id: 713,
    igdb_mapping: "matched",
    status: "Unassigned",
    icon_url: null,
    total_minutes: null,
    recent_minutes: null,
    windows_minutes: null,
    linux_minutes: null,
    macos_minutes: null,
    deck_minutes: null,
    last_played_at: null,
    first_seen_at: observed,
    last_seen_at: observed,
    removed_at: null,
    ...overrides,
  };
}

function fixture({
  authorized = true,
  stats = exact as string | number,
  recent = null as object | null,
} = {}) {
  const games = [
    game(10, { status: "Playing" }),
    game(11, { total_minutes: 0 }),
    game(12, {
      igdb_id: null,
      igdb_mapping: "ambiguous",
      icon_url:
        "https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg",
    }),
  ];
  const fetcher = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname, searchParams } = new URL(String(input));
      switch (pathname.split("/").at(-1)) {
        case "is_vault_owner":
          return Response.json(authorized);
        case "steam_profile":
          expect(searchParams.get("select")).toContain(
            "achievement_sweep_completed_at",
          );
          expect(searchParams.get("select")).toContain(
            "stats_sweep_completed_at",
          );
          return Response.json([
            {
              display_name: "Synthetic profile",
              avatar_url: null,
              observed_at: observed,
              achievement_checkpoint: null,
              stats_checkpoint: null,
              achievement_sweep_completed_at: observed,
              stats_sweep_completed_at: null,
            },
          ]);
        case "steam_recent_activity":
          return Response.json(recent === null ? [] : [recent]);
        case "steam_library": {
          expect(searchParams.get("removed_at")).toBe("is.null");
          if (init?.method !== "PATCH") return Response.json(games);
          expect(searchParams.get("app_id")).toBe("eq.10");
          expect(JSON.parse(String(init.body))).toEqual({
            status: "Unassigned",
          });
          games[0]!.status = "Unassigned";
          return Response.json({ app_id: 10, status: "Unassigned" });
        }
        case "igdb_metadata":
          expect(searchParams.get("igdb_id")).toBe("in.(713)");
          return Response.json([
            {
              igdb_id: 713,
              metadata: { id: 713, title: "Shared catalog title", cover: null },
            },
          ]);
        case "steam_player_stats":
          expect(searchParams.get("select")).toContain("value:value::text");
          expect(searchParams.get("app_id")).toBe("eq.10");
          return Response.json([
            {
              app_id: 10,
              stat_key: "Precise",
              value: stats,
              observed_at: observed,
            },
            { app_id: 10, stat_key: "Zero", value: "0", observed_at: observed },
          ]);
        case "steam_stat_observations":
          return Response.json([
            {
              app_id: 10,
              attempted_at: observed,
              availability: { definitions: "successful", values: "failed" },
            },
          ]);
        case "steam_sync_runs":
        case "steam_achievement_summary":
        case "steam_stat_definitions":
        case "steam_achievement_definitions":
        case "steam_achievement_progress":
          return Response.json([]);
        default:
          throw new Error("Request escaped the isolated Steam data layer");
      }
    },
  );
  const db = createClient<Database>("https://fixture.invalid", "synthetic", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetcher },
    accessToken: async () => "synthetic-owner-jwt",
  });
  return { db, fetcher };
}

it("gates every Steam operation before reading or writing", async () => {
  const { db, fetcher } = fixture({ authorized: false });
  await expect(loadSteamCollection(signal(), db)).rejects.toThrow(
    "Owner access required",
  );
  await expect(loadSteamTelemetry(10, signal(), db)).rejects.toThrow(
    "Owner access required",
  );
  await expect(saveSteamStatus(10, "Unassigned", db)).rejects.toThrow(
    "Owner access required",
  );
  expect(fetcher.mock.calls).toHaveLength(3);
  for (const [url, init] of fetcher.mock.calls) {
    expect(url).toBe("https://fixture.invalid/rest/v1/rpc/is_vault_owner");
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer synthetic-owner-jwt",
    );
  }
});

it("preserves exact decimal text, zero and availability separately", async () => {
  const data = await loadSteamTelemetry(10, signal(), fixture().db);
  expect(data.stats.map(({ value }) => value)).toEqual([exact, "0"]);
  expect(data.statAvailability?.availability.values).toBe("failed");
  expect(data.summary).toBeNull();
  await expect(
    loadSteamTelemetry(10, signal(), fixture({ stats: Number(exact) }).db),
  ).rejects.toThrow("exact decimal text");
});

it("retains unmapped and shared-IGDB AppIDs and updates only one Steam status", async () => {
  const { db, fetcher } = fixture();
  const data = await loadSteamCollection(signal(), db);
  expect(data.library.map(({ app_id }) => app_id)).toEqual([10, 11, 12]);
  expect(data.library.map(({ total_minutes }) => total_minutes)).toEqual([
    null,
    0,
    null,
  ]);
  expect(data.recent).toBeNull();
  const html = renderToStaticMarkup(createElement(SteamLibrary, { data }));
  expect(html.match(/<strong>Shared catalog title<\/strong>/g)).toHaveLength(2);
  expect(html).toContain("Steam App 12");
  expect(html).toContain("/apps/12/");
  expect(html).toContain("0 min played");
  expect(html).toContain('value="Playing" selected');
  expect(html).toContain('value="Unassigned" selected');
  await saveSteamStatus(10, "Unassigned", db);
  expect(
    (await loadSteamCollection(signal(), db)).library.map(
      ({ status }) => status,
    ),
  ).toEqual(["Unassigned", "Unassigned", "Unassigned"]);
  const writes = fetcher.mock.calls.filter(
    ([, init]) => init?.method === "PATCH",
  );
  expect(writes).toHaveLength(1);
  expect(writes[0]?.[0]).toContain("/steam_library?");
});

it("retains an observed empty recent activity snapshot", async () => {
  const recent = { observed_at: observed, games: [] };
  const { db } = fixture({ recent });
  const data = await loadSteamCollection(signal(), db);
  expect(data.recent).toEqual(recent);
  expect(renderToStaticMarkup(createElement(SteamLibrary, { data }))).toContain(
    "0 recently played",
  );
});

it("identifies Steam detail history solely by a valid Steam AppID", async () => {
  expect(steamDetailAppId({ vaultSteamAppId: 11 })).toBe(11);
  for (const state of [
    null,
    { vaultArtworkDetail: "11" },
    { vaultSteamAppId: "11" },
    { vaultSteamAppId: 4294967296 },
  ])
    expect(steamDetailAppId(state)).toBeNull();
  const data = await loadSteamCollection(signal(), fixture().db);
  const html = renderToStaticMarkup(createElement(SteamLibrary, { data }));
  expect(html).toContain('aria-label="View Shared catalog title, AppID 10"');
  expect(html).toContain('aria-label="View Shared catalog title, AppID 11"');
  expect(html).toContain('aria-label="View Steam App 12, AppID 12"');
});

it("shows platform time without deriving total or treating missing as zero", () => {
  const html = renderToStaticMarkup(
    createElement(SteamPlaytime, {
      game: game(10, {
        recent_minutes: 0,
        linux_minutes: 17,
        windows_minutes: 31,
        last_played_at: observed,
      }),
    }),
  );
  expect(html).toContain("<dt>Total</dt><dd>Unavailable</dd>");
  expect(html).toContain("<dt>Last two weeks</dt><dd>0 min</dd>");
  expect(html).toContain("<dt>Windows</dt><dd>31 min</dd>");
  expect(html).toContain("<dt>Linux</dt><dd>17 min</dd>");
  expect(html).toContain('dateTime="' + observed + '"');
  expect(html).not.toContain("48 min");
});

it("renders current, stale and unverified achievement data distinctly", () => {
  const prior = "2025-01-01T00:00:00Z";
  const summary: NonNullable<Telemetry["summary"]> = {
    app_id: 10,
    attempted_at: observed,
    definitions_at: observed,
    progress_at: observed,
    availability: {
      schema: "complete",
      progress: "complete",
      rarity: "complete",
    },
    achievement_total: 1,
    unlocked_count: 1,
    completion_percent: 100,
    perfect_game: true,
  };
  const definition: Telemetry["definitions"][number] = {
    app_id: 10,
    achievement_key: "One",
    name: "First achievement",
    description: null,
    icon_url: "https://example.invalid/icon.jpg",
    locked_icon_url: null,
    hidden: false,
    global_percent: "0",
    definition_observed_at: observed,
    rarity_observed_at: prior,
  };
  const data: Telemetry = {
    summary,
    definitions: [definition],
    progress: [],
    statDefinitions: [],
    stats: [],
    statAvailability: null,
  };
  const render = (overrides: Partial<Telemetry>) =>
    renderToStaticMarkup(
      createElement(SteamTelemetry, { data: { ...data, ...overrides } }),
    );
  const current = render({
    progress: [
      {
        app_id: 10,
        achievement_key: "One",
        unlocked: true,
        unlocked_at: observed,
        observed_at: observed,
      },
    ],
  });
  expect(current).toContain("Verified Perfect Game");
  expect(current).toContain("Global rarity: 0% · Last known");
  expect(current).toContain("https://example.invalid/icon.jpg");
  expect(current).toContain("Unlocked at:");
  const stale = render({
    summary: {
      ...summary,
      attempted_at: "2026-02-01T00:00:00Z",
      availability: {
        schema: "failed",
        progress: "incomplete",
        rarity: "unsupported",
      },
    },
  });
  expect(stale).toContain("Last sync failed");
  expect(stale).toContain("Incomplete");
  expect(stale).toContain("Unavailable (not supported)");
  expect(stale).toContain("Previously verified Perfect Game");
  const unknown = render({ summary: null });
  expect(unknown).toContain("Unlock state unknown");
  expect(unknown).not.toContain("Perfect Game");
  const empty = render({
    definitions: [],
    summary: {
      ...summary,
      availability: { schema: "empty", progress: "empty", rarity: "empty" },
      achievement_total: 0,
      unlocked_count: 0,
      completion_percent: null,
      perfect_game: false,
    },
  });
  expect(empty).toContain("No achievements reported.");
  expect(empty).not.toContain("Perfect Game");
  const locked = render({
    summary: {
      ...summary,
      unlocked_count: 0,
      completion_percent: 0,
      perfect_game: false,
    },
    progress: [
      {
        app_id: 10,
        achievement_key: "One",
        unlocked: false,
        unlocked_at: null,
        observed_at: observed,
      },
    ],
  });
  expect(locked).toContain(">Locked</p>");
  expect(locked).toContain("0 / 1 (0%)");
  expect(locked).not.toContain("Perfect Game");
});

it("renders decimal text unchanged and distinguishes absent, stale and zero statistics", async () => {
  const data = await loadSteamTelemetry(10, signal(), fixture().db);
  const prior = "2025-01-01T00:00:00Z";
  const html = renderToStaticMarkup(
    createElement(SteamTelemetry, {
      data: {
        ...data,
        stats: data.stats.map((row) =>
          row.stat_key === "Precise" ? { ...row, observed_at: prior } : row,
        ),
        statDefinitions: [
          {
            app_id: 10,
            stat_key: "Precise",
            name: "Recorded score",
            description: "Synthetic definition",
            observed_at: observed,
          },
          {
            app_id: 10,
            stat_key: "Zero",
            name: null,
            description: null,
            observed_at: observed,
          },
          {
            app_id: 10,
            stat_key: "Missing",
            name: null,
            description: null,
            observed_at: observed,
          },
        ],
      },
    }),
  );
  expect(html).toContain(exact);
  expect(html).toContain("Recorded score");
  expect(html).toContain("Last known");
  expect(html).toContain("<span>0</span>");
  expect(html).toContain("<span>Value unavailable</span>");
});

it("filters and sorts only Steam AppIDs, including missing and zero metrics", async () => {
  const snapshot = await loadSteamCollection(signal(), fixture().db);
  const data = {
    ...snapshot,
    library: [
      game(10, { status: "Playing", total_minutes: null }),
      game(11, { total_minutes: 0, last_played_at: observed }),
      game(12, {
        igdb_id: null,
        title: "Unmapped",
        total_minutes: 19,
        last_played_at: "2025-01-01T00:00:00Z",
      }),
    ],
    achievements: [
      {
        app_id: 11,
        attempted_at: observed,
        definitions_at: observed,
        progress_at: observed,
        availability: {
          schema: "complete",
          progress: "complete",
          rarity: "complete",
        } as const,
        achievement_total: 1,
        unlocked_count: 0,
        completion_percent: 0,
        perfect_game: false,
      },
    ],
  };
  expect(
    steamShelf(data, " shared ", "All", "Title").map((row) => row.app_id),
  ).toEqual([10, 11]);
  expect(
    steamShelf(data, "", "Unassigned", "Playtime").map((row) => row.app_id),
  ).toEqual([12, 11]);
  expect(
    steamShelf(data, "", "All", "Playtime").map((row) => row.app_id),
  ).toEqual([12, 11, 10]);
  expect(
    steamShelf(data, "", "All", "Last played").map((row) => row.app_id),
  ).toEqual([11, 12, 10]);
  expect(
    steamShelf(data, "", "All", "Achievement completion").map(
      (row) => row.app_id,
    ),
  ).toEqual([11, 10, 12]);
  expect(
    steamShelf(data, "12", "All", "Title").map((row) => row.app_id),
  ).toEqual([12]);
  expect(steamShelf(data, "unmapped", "Playing", "Title")).toEqual([]);
});

it("shows completed sweep history without claiming complete provider data", async () => {
  const data = await loadSteamCollection(signal(), fixture().db);
  const html = renderToStaticMarkup(
    createElement(SteamSyncPanel, { data, onRefresh: () => undefined }),
  );
  expect(html).toContain("Last completed achievement sweep");
  expect(html).toContain("Last completed statistics sweep");
  expect(html).toContain(`dateTime="${observed}"`);
  expect(html).toContain("Unavailable");
  expect(html).not.toContain("Last successful achievement sync");
});
