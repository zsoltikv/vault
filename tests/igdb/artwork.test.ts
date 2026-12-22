import { expect, test } from "vitest";
import { gameImageUrl } from "../../supabase/functions/igdb/contracts";
import {
  gameArtworkSize,
  gameArtworkTier,
  type GameArtworkProfile,
} from "../../src/features/archive/gameArtwork";

test.each([
  "cover_small",
  "cover_small_2x",
  "cover_big",
  "cover_big_2x",
  "720p",
  "1080p",
] as const)("builds the canonical URL for %s", (size) => {
  expect(gameImageUrl("co_123", size)).toBe(
    `https://images.igdb.com/igdb/image/upload/t_${size}/co_123.jpg`,
  );
});

test("rejects invalid IDs and unlisted variants at runtime", () => {
  for (const id of [
    null,
    undefined,
    "",
    42,
    {},
    ["valid"],
    " x",
    "co\n",
    "../co",
    "co%2F123",
    "co.jpg",
    "á",
    "a".repeat(65),
  ]) {
    expect(gameImageUrl(id, "cover_big")).toBeNull();
  }
  expect(gameImageUrl("a".repeat(64), "cover_big")).not.toBeNull();
  expect(gameImageUrl("co_123", "original" as "cover_big")).toBeNull();
});

test.each<[GameArtworkProfile, number, number, number, string]>([
  ["thumbnail", 45, 64, 2, "cover_small"],
  ["thumbnail", 46, 64, 2, "cover_small_2x"],
  ["thumbnail", 54, 80, 3, "cover_small_2x"],
  ["poster", 264, 374, 1, "cover_big"],
  ["poster", 130, 188, 2, "cover_big_2x"],
  ["poster", 264, 374, 2, "cover_big_2x"],
  ["poster", 265, 374, 2, "1080p"],
  ["poster", 176, 249, 4, "cover_big_2x"],
  ["backdrop", 640, 360, 2, "720p"],
  ["backdrop", 640, 361, 2, "1080p"],
  ["backdrop", 1920, 1080, 3, "1080p"],
])("%s %sx%s at %s DPR selects %s", (profile, width, height, dpr, expected) => {
  expect(
    gameArtworkSize(profile, gameArtworkTier(profile, width, height, dpr)),
  ).toBe(expected);
});
