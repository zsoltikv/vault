import { expect, it, vi } from "vitest";
import {
  fetchReleaseDates,
  normalizeReleaseDate,
  selectReleaseDate,
} from "../../supabase/functions/igdb/release-dates";
import { formatGameRelease } from "../../src/features/archive/gameRelease";

const row = (format: string, fields: Record<string, unknown> = {}) => ({
  id: 11,
  platform: 6,
  release_region: 8,
  date_format: { id: 739, format },
  y: 2027,
  ...fields,
});

it.each([
  ["YYYY MMMM DD", { m: 5, d: 15 }, "day", "2027-05-15", "May 15, 2027"],
  ["YYYY MMMM", { m: 5, d: 31 }, "month", "2027-05", "May 2027"],
  ["YYYY Q2", { m: 6, d: 30 }, "quarter", "2027-Q2", "Q2 2027"],
  ["YYYY", { m: 12, d: 31, date: 1830211200 }, "year", "2027", "2027"],
  ["TBD", {}, "tbd", null, "TBA"],
] as const)(
  "preserves %s without rendering placeholder days",
  (format, fields, precision, value, label) => {
    const release = selectReleaseDate([row(format, fields)]);
    expect(release).toEqual({
      precision,
      value,
      sourceId: 11,
      platformId: 6,
      regionId: 8,
    });
    expect(formatGameRelease({ release, releasedAt: null })).toBe(label);
  },
);

it("selects the earliest candidate across platforms and regions independently of input order", () => {
  const releases = [
    row("YYYY", { id: 12, y: 2028 }),
    row("YYYY MMMM DD", { id: 13, m: 3, d: 20 }),
    row("YYYY MMMM", { id: 14, m: 2, platform: 167, release_region: 1 }),
    row("TBD", { id: 15 }),
    row("YYYY MMMM", { id: 14, m: 2, platform: 167, release_region: 1 }),
  ];
  const expected = {
    precision: "month",
    value: "2027-02",
    sourceId: 14,
    platformId: 167,
    regionId: 1,
  };
  expect(selectReleaseDate(releases)).toEqual(expected);
  expect(selectReleaseDate([...releases].reverse())).toEqual(expected);
});

it.each([
  { y: 2027 },
  { y: 2027, m: 6, d: 30 },
  { y: 2027, date: Date.UTC(2027, 5, 30) / 1000, m: 6, d: 30 },
])("accepts consistent quarter evidence: %j", (fields) => {
  expect(normalizeReleaseDate(row("YYYYQ2", fields))).toMatchObject({
    precision: "quarter",
    value: "2027-Q2",
  });
});

it.each([
  { m: 12 },
  { date: Date.UTC(2027, 11, 31) / 1000 },
  { date: Date.UTC(2028, 5, 30) / 1000 },
  { date: Date.UTC(2027, 5, 30) / 1000, m: 4 },
  { date: Date.UTC(2027, 5, 30) / 1000, d: 29 },
  { m: 0, d: 0 },
  { m: 4, d: 0 },
  { m: 6, d: 31 },
  { d: 15 },
  { date: "2027-06-30" },
  { date: 1.5 },
  { date: null },
])("rejects contradictory or unverified quarter components: %j", (fields) => {
  expect(normalizeReleaseDate(row("YYYYQ2", fields))).toBeNull();
});

it.each([
  row("unrecognized"),
  { id: 12, date_format: 0 },
  row("YYYY MMMM DD", { m: 2, d: 30 }),
])("rejects an invalid record instead of selecting another date", (invalid) => {
  expect(() => selectReleaseDate([row("YYYY", { id: 20 }), invalid])).toThrow(
    "Invalid release record",
  );
});

it("advances through a full release page and can pick an earlier record on the next page", async () => {
  const first = Array.from({ length: 500 }, (_, i) =>
    row("YYYY", { id: i + 1, game: 7 }),
  );
  const query = vi
    .fn()
    .mockResolvedValueOnce(first.reverse())
    .mockResolvedValueOnce([row("YYYY", { id: 501, game: 7, y: 2026 })]);
  const records = await fetchReleaseDates(
    7,
    Array.from({ length: 501 }, (_, i) => i + 1),
    query,
  );
  expect(query).toHaveBeenLastCalledWith(
    expect.stringContaining("id > 500; sort id asc"),
    500,
  );
  expect(selectReleaseDate(records)).toMatchObject({
    value: "2026",
    sourceId: 501,
  });
});

it("does not return a partial observation if the next provider page fails", async () => {
  const full = Array.from({ length: 500 }, (_, i) =>
    row("YYYY", { id: i + 1, game: 7 }),
  );
  const query = vi
    .fn()
    .mockResolvedValueOnce(full)
    .mockRejectedValueOnce(new Error("Unavailable"));
  await expect(
    fetchReleaseDates(
      7,
      Array.from({ length: 501 }, (_, i) => i + 1),
      query,
    ),
  ).rejects.toThrow("Unavailable");
});

it("keeps absent platform and region unknown and validates the leap cycle", () => {
  expect(
    normalizeReleaseDate(
      row("YYYY-MM-DD", {
        y: 2028,
        m: 2,
        d: 29,
        platform: undefined,
        release_region: undefined,
      }),
    ),
  ).toEqual({
    sourceId: 11,
    platformId: null,
    regionId: null,
    precision: "day",
    value: "2028-02-29",
  });
});

it.each([
  row("YYYY", { platform: 0 }),
  row("YYYY", { release_region: -1 }),
  row("YYYY", { id: Number.MAX_SAFE_INTEGER + 1 }),
  row("YYYY", { m: 13 }),
  row("YYYY MMMM", { m: 2, d: 29 }),
  row("YYYY MMMM", { m: 3, date: Date.UTC(2027, 1, 1) / 1000 }),
  row("YYYY MMMM DD", { m: 3, d: 2, date: Date.UTC(2027, 2, 1) / 1000 }),
  row("YYYY MMMM DD", { d: null, date: Date.UTC(2027, 2, 1) / 1000 }),
  row("YYYY MMMM DD", { m: 3 }),
])("rejects malformed or contradictory release evidence: %j", (input) => {
  expect(normalizeReleaseDate(input)).toBeNull();
});

it("fails closed at the page cap rather than persisting a truncated observation", async () => {
  const refs = Array.from({ length: 1500 }, (_, i) => i + 1);
  let page = 0;
  const query = vi.fn(async () => {
    const start = page++ * 500;
    return refs
      .slice(start, start + 500)
      .map((id) => row("YYYY", { id, game: 7 }));
  });
  await expect(fetchReleaseDates(7, refs, query)).rejects.toThrow("page limit");
  expect(query).toHaveBeenCalledTimes(3);
});
