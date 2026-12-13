import { expect, test } from "vitest";
import {
  formatAchievementPercent,
  formatDuration,
  formatLastPlayed,
} from "../../src/features/archive/archiveFormat";

test.each([
  [null, "Unavailable"],
  [0, "0 min"],
  [37, "37 min"],
  [45, "45 min"],
  [60, "1 h"],
  [95, "1 h 35 min"],
  [120, "2 h"],
  [137, "2 h 17 min"],
  [990, "16 h 30 min"],
  [2276, "37 h 56 min"],
  [164461, "2741 h 1 min"],
] as const)("formats duration %s as %s", (value, label) => {
  expect(formatDuration(value)).toBe(label);
});

test("only complete achievement evidence renders 100%", () => {
  expect(formatAchievementPercent(2.8571, 1, 35)).toBe("3%");
  expect(formatAchievementPercent(82.2222, 37, 45)).toBe("82%");
  expect(formatAchievementPercent(30.303, 10, 33)).toBe("30%");
  expect(formatAchievementPercent(100, 200, 200)).toBe("100%");
  expect(formatAchievementPercent(99.995, 19999, 20000)).toBe("99%");
  expect(formatAchievementPercent(100, 19999, 20000)).toBe("99%");
  expect(formatAchievementPercent(null, null, null)).toBe("Unavailable");
});

test("formats valid Last Played timestamps with Budapest daylight saving", () => {
  expect(formatLastPlayed("2026-01-13T14:35:00Z")).toBe("2026-01-13 · 15:35");
  expect(formatLastPlayed("2026-07-13T19:50:00Z")).toBe("2026-07-13 · 21:50");
  expect(formatLastPlayed("2026-07-13T22:00:00Z")).toBe("2026-07-14 · 00:00");
  expect(formatLastPlayed("not a timestamp")).toBeNull();
  expect(formatLastPlayed("2026-02-30T12:00:00Z")).toBeNull();
  expect(formatLastPlayed("2026-07-13T19:50:00")).toBeNull();
  expect(formatLastPlayed(null)).toBeNull();
});
