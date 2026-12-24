import { expect, it } from "vitest";
import type { GameRelease } from "../../src/services/igdb";
import {
  formatGameRelease,
  gameReleaseSortKey,
  gameReleaseYear,
} from "../../src/features/archive/gameRelease";

const source = { sourceId: 11, platformId: 6, regionId: 8 };

it.each([
  ["day", "2028-02-29", "February 29, 2028", "2028-02-29"],
  ["month", "2027-05", "May 2027", "2027-05"],
  ["quarter", "2027-Q1", "Q1 2027", "2027-01"],
  ["quarter", "2027-Q2", "Q2 2027", "2027-04"],
  ["quarter", "2027-Q3", "Q3 2027", "2027-07"],
  ["quarter", "2027-Q4", "Q4 2027", "2027-10"],
  ["year", "2027", "2027", "2027"],
] as const)(
  "preserves %s precision for %s",
  (precision, value, label, sortKey) => {
    const release: GameRelease = { ...source, precision, value };
    const game = { release, releasedAt: precision === "day" ? value : null };
    expect(formatGameRelease(game)).toBe(label);
    expect(gameReleaseYear(game)).toBe(value.slice(0, 4));
    expect(gameReleaseSortKey(game)).toBe(sortKey);
  },
);

it("uses at most the legacy year, even when release is explicitly null", () => {
  const legacy = { releasedAt: "2027-12-31" };
  for (const game of [legacy, { ...legacy, release: null }]) {
    expect(formatGameRelease(game)).toBe("2027");
    expect(gameReleaseYear(game)).toBe("2027");
    expect(gameReleaseSortKey(game)).toBe("2027");
  }
});

it("does not recover a stale date for TBD or invent one for missing data", () => {
  const tbd: GameRelease = { ...source, precision: "tbd", value: null };
  for (const game of [
    { release: tbd, releasedAt: "2027-12-31" },
    { releasedAt: null },
  ]) {
    expect(formatGameRelease(game)).toBe("TBA");
    expect(gameReleaseYear(game)).toBeUndefined();
    expect(gameReleaseSortKey(game)).toBe("");
  }
  expect(gameReleaseSortKey(undefined)).toBe("");
});
