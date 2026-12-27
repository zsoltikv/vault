import { expect, it } from "vitest";
import { endFrame, exposure } from "./openingTimeline";

it.each([
  ["full", 4360, 140],
  ["short", 1880, 120],
] as const)(
  "keeps the %s cut ordered, seekable and bounded",
  (cut, hold, exit) => {
    const frames = new Set<number>();
    for (const leaving of [false, true]) {
      const duration = leaving ? exit : hold;
      let previous = -1;
      for (let ms = 0; ms < duration; ms++) {
        const { frame, next } = exposure(ms, cut, leaving);
        if (frame < previous || !next || next <= 0 || ms + next > duration)
          throw new Error(
            `Invalid exposure at ${ms} ms: ${frame}, next ${next}`,
          );
        frames.add(frame);
        previous = frame;
      }
    }
    expect([...frames].filter((f) => f >= 190 && f <= 213)).toHaveLength(24);
    expect([...frames]).toEqual(
      expect.arrayContaining([
        60, 64, 69, 72, 83, 137, 139, 140, 142, 156, 173, 260, 261, 262, 264,
      ]),
    );
    expect(exposure(hold - 1, cut, false).frame).toBe(250);
    expect(exposure(hold, cut, false)).toEqual({ frame: endFrame, next: null });
    expect(exposure(30_000, cut, false)).toEqual({
      frame: endFrame,
      next: null,
    });
    expect(exposure(exit, cut, true)).toEqual({ frame: 266, next: null });
  },
);
