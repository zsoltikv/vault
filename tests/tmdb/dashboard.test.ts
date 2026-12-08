import { expect, it } from "vitest";
import type { TmdbMetadataRow } from "../../src/services/collection";
import type { Entry } from "../../src/services/database";
import {
  selectDashboardBackdrop,
  sortManualGames,
} from "../../src/features/archive/dashboard";

function movie(id: string, addedAt: string): Entry {
  return {
    id,
    kind: "movie",
    title: id,
    status: "Watchlist",
    added_at: addedAt,
    primary_provider: "tmdb",
    primary_external_id: id,
  };
}

function show(
  id: string,
  status: "Watching" | "Watchlist",
  addedAt: string,
): Entry {
  return {
    id,
    kind: "tv",
    title: id,
    status,
    added_at: addedAt,
    primary_provider: "tmdb",
    primary_external_id: id,
  };
}

function metadata(
  entryId: string,
  kind: "movie" | "tv",
  backdropPath: string | null,
): TmdbMetadataRow {
  return {
    entry_id: entryId,
    kind,
    provider: "tmdb",
    external_id: entryId,
    original_title: null,
    release_date: null,
    overview: null,
    runtime: null,
    poster_path: null,
    backdrop_path: backdropPath,
    genres: [],
  };
}

it("prefers an available backdrop from the currently watched show", () => {
  const recentMovie = movie("recent-movie", "2026-03-01T00:00:00Z");
  const watchingShow = show(
    "watching-show",
    "Watching",
    "2026-01-01T00:00:00Z",
  );
  const selected = selectDashboardBackdrop(
    [recentMovie, watchingShow],
    [
      metadata(recentMovie.id, "movie", "/movie.jpg"),
      metadata(watchingShow.id, "tv", "/show.jpg"),
    ],
  );

  expect(selected?.backdrop_path).toBe("/show.jpg");
});

it("falls through missing artwork to the most recent saved media backdrop", () => {
  const missingShow = show("missing-show", "Watching", "2026-03-01T00:00:00Z");
  const recentMovie = movie("recent-movie", "2026-02-01T00:00:00Z");

  expect(
    selectDashboardBackdrop(
      [missingShow, recentMovie],
      [
        metadata(missingShow.id, "tv", null),
        metadata(recentMovie.id, "movie", "/movie.jpg"),
      ],
    )?.backdrop_path,
  ).toBe("/movie.jpg");

  expect(
    selectDashboardBackdrop(
      [missingShow],
      [metadata(missingShow.id, "tv", null)],
    ),
  ).toBeNull();
});

it("returns no dynamic backdrop for an empty collection", () => {
  expect(selectDashboardBackdrop([], [])).toBeNull();
});

it("sorts saved games by title or newest known release without disturbing ties", () => {
  const entries = ["missing-z", "new-z", "old", "new-a", "missing-a"].map(
    (id): Entry => ({
      ...movie(id, ""),
      kind: "game",
      status: "Playing",
      primary_provider: "igdb",
      primary_external_id: String(id.length),
    }),
  );
  const details = (id: number, releasedAt: string) => ({
    id,
    releasedAt,
    title: "",
    cover: null,
    artwork: null,
    overview: null,
    genres: [],
    platforms: [],
    externalGames: [],
  });
  const metadata = new Map([
    ["old", details(1, "2000-01-01")],
    ["new-z", details(2, "2010-01-01")],
    ["new-a", details(3, "2010-01-01")],
  ]);
  const sorted = [...entries];
  const ids = () => sorted.map(({ id }) => id);
  sortManualGames(sorted, "Recent", metadata);
  expect(sorted).toEqual(entries);
  sortManualGames(sorted, "Release date", metadata);
  expect(ids()).toEqual(["new-z", "new-a", "old", "missing-z", "missing-a"]);
  sortManualGames(sorted, "Title", metadata);
  expect(ids()).toEqual(["missing-a", "missing-z", "new-a", "new-z", "old"]);
  for (const entry of sorted)
    expect(entry).toBe(entries.find(({ id }) => id === entry.id));
});
