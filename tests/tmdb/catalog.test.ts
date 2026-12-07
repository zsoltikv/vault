import { describe, expect, it } from "vitest";
import type { ExternalIdentifierRow } from "../../src/services/collection";
import type { Entry } from "../../src/services/database";
import { CatalogError } from "../../src/services/tmdb";
import {
  catalogErrorMessage,
  findArchiveMatch,
  mergeSearchPages,
  mutationErrorMessage,
  summarizeSeasonProgress,
} from "../../src/features/archive/tmdbCatalog";

const entries: Entry[] = [
  {
    id: "1",
    kind: "movie",
    status: "Watched",
    title: "Dune",
    added_at: "2026-01-01T00:00:00Z",
    primary_provider: "tmdb",
    primary_external_id: "438631",
  },
  {
    id: "2",
    kind: "movie",
    status: "Watchlist",
    title: "Solaris",
    added_at: "2026-01-02T00:00:00Z",
    primary_provider: "tmdb",
    primary_external_id: "593",
  },
  {
    id: "3",
    kind: "tv",
    status: "Watching",
    title: "Severance",
    added_at: "2026-01-03T00:00:00Z",
    primary_provider: "manual",
    primary_external_id: "manual-3",
  },
];

const externalMappings: ExternalIdentifierRow[] = [
  {
    entry_id: "3",
    kind: "tv",
    provider: "tmdb",
    external_id: "95396",
  },
];

describe("findArchiveMatch", () => {
  it("matches by tmdb primary provider and external id", () => {
    expect(
      findArchiveMatch(entries, externalMappings, "movie", 438631)?.id,
    ).toBe("1");
  });

  it("matches by confirmed external_identifiers mapping", () => {
    expect(findArchiveMatch(entries, externalMappings, "tv", 95396)?.id).toBe(
      "3",
    );
  });

  it("does not match a different TMDB movie with an identical title", () => {
    expect(
      findArchiveMatch(entries, externalMappings, "movie", 2103),
    ).toBeNull();
  });

  it("does not match across different media kinds", () => {
    expect(
      findArchiveMatch(entries, externalMappings, "movie", 95396),
    ).toBeNull();
  });
});

describe("catalogErrorMessage and mutationErrorMessage", () => {
  it("formats rate-limit and duplicate messages", () => {
    expect(catalogErrorMessage(new CatalogError("limited", 12))).toContain(
      "12s",
    );
    expect(catalogErrorMessage(new CatalogError("limited", null))).toContain(
      "wait a moment",
    );
    expect(mutationErrorMessage(new CatalogError("duplicate"))).toContain(
      "already in your archive",
    );
    expect(mutationErrorMessage({ code: "23505" })).toContain(
      "already in your archive",
    );
  });

  it("maps session, denied, configuration, and unavailable errors", () => {
    expect(catalogErrorMessage(new CatalogError("session"))).toContain(
      "expired",
    );
    expect(catalogErrorMessage(new CatalogError("denied"))).toContain("Owner");
    expect(catalogErrorMessage(new CatalogError("configuration"))).toContain(
      "configured",
    );
    expect(mutationErrorMessage(new Error("boom"))).toContain(
      "Unable to update",
    );
  });
});

describe("mergeSearchPages", () => {
  it("interleaves movie and show results and computes max totalPages", () => {
    const merged = mergeSearchPages(
      {
        page: 1,
        totalPages: 4,
        results: [
          {
            kind: "movie",
            id: 10,
            title: "M1",
            originalTitle: null,
            date: "2024-01-01",
            year: 2024,
            overview: null,
            poster: null,
            backdrop: null,
            genreIds: [],
          },
        ],
      },
      {
        page: 1,
        totalPages: 2,
        results: [
          {
            kind: "tv",
            id: 20,
            title: "T1",
            originalTitle: null,
            date: "2024-02-01",
            year: 2024,
            overview: null,
            poster: null,
            backdrop: null,
            genreIds: [],
          },
        ],
      },
      1,
    );
    expect(merged.totalPages).toBe(4);
    expect(merged.results.map((r) => r.title)).toEqual(["M1", "T1"]);
  });
});

describe("summarizeSeasonProgress", () => {
  it("separates specials (season 0) from regular numbered seasons", () => {
    const summary = summarizeSeasonProgress(
      [
        { number: 0, name: "Specials", poster: null, episodeCount: 2 },
        { number: 1, name: "Season 1", poster: null, episodeCount: 8 },
        { number: 2, name: "Season 2", poster: null, episodeCount: 10 },
      ],
      [
        { entry_id: "e1", season_number: 0, watched: true },
        { entry_id: "e1", season_number: 1, watched: true },
        { entry_id: "e1", season_number: 2, watched: false },
      ],
    );
    expect(summary.regularTotal).toBe(2);
    expect(summary.regularWatched).toBe(1);
    expect(summary.specialsTotal).toBe(1);
    expect(summary.specialsWatched).toBe(1);
  });
});
