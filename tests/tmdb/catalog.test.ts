import { describe, expect, it } from "vitest";
import type { Entry } from "../../src/services/database";
import { CatalogError } from "../../src/services/tmdb";
import {
  catalogErrorMessage,
  findArchiveMatch,
  mergeSearchPages,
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
    kind: "tv",
    status: "Watching",
    title: "Severance",
    added_at: "2026-01-02T00:00:00Z",
    primary_provider: "manual",
    primary_external_id: "manual-2",
  },
];

describe("findArchiveMatch", () => {
  it("matches by tmdb provider and external id", () => {
    expect(
      findArchiveMatch(entries, "movie", 438631, "Dune: Part One")?.id,
    ).toBe("1");
  });

  it("matches by normalized title within the same kind", () => {
    expect(findArchiveMatch(entries, "tv", 95396, "  severance ")?.id).toBe(
      "2",
    );
    expect(findArchiveMatch(entries, "movie", 999, "Severance")).toBeNull();
  });
});

describe("catalogErrorMessage", () => {
  it("formats rate-limit messages with and without Retry-After", () => {
    expect(catalogErrorMessage(new CatalogError("limited", 12))).toContain(
      "12s",
    );
    expect(catalogErrorMessage(new CatalogError("limited", null))).toContain(
      "wait a moment",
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
    expect(catalogErrorMessage(new Error("boom"))).toContain("unavailable");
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
