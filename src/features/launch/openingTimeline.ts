export type Cut = "full" | "short";

// Source frame (30 Hz), full ms, return ms.
const wordmarkStart = [140, 1667, 780] as const;
const bendStart = [190, 2810, 1285] as const;
const bendEnd = [213, 3577, 1630] as const;
const cues = [
  [0, 0, 0],
  [52, 100, 65],
  [60, 200, 130],
  [64, 333, 175],
  [67, 433, 212],
  [69, 500, 248],
  [71, 567, 270],
  [72, 600, 285],
  [74, 667, 315],
  [76, 733, 350],
  [78, 800, 380],
  [81, 900, 425],
  [83, 967, 460],
  [85, 1033, 505],
  [96, 1167, 555],
  [98, 1233, 590],
  [132, 1400, 650],
  [134, 1467, 680],
  [137, 1567, 715],
  [139, 1633, 755],
  wordmarkStart,
  [142, 1733, 820],
  [144, 1800, 855],
  [147, 1900, 900],
  [149, 1967, 940],
  [151, 2033, 980],
  [156, 2140, 1020],
  [168, 2370, 1090],
  [169, 2403, 1115],
  [171, 2470, 1150],
  [173, 2537, 1185],
  bendStart,
  bendEnd,
  [230, 3870, 1720],
  [232, 3937, 1755],
  [248, 4120, 1800],
  [250, 4187, 1840],
  [259, 4360, 1880],
] as const;

export const endFrame = 259;
const exit = [
  [260, 0, 0],
  [261, 33, 30],
  [262, 67, 60],
  [264, 120, 100],
  [266, 140, 120],
] as const;

// Grow the rails across held CRT frames without retiming the signal.
export function wordmarkProgress(ms: number, cut: Cut) {
  const column = cut === "full" ? 1 : 2;
  const start = wordmarkStart[column];
  const bend = bendStart[column];
  const end = bendEnd[column];
  if (ms < start) return 0;
  if (ms >= end) return 1;
  if (ms < bend)
    return 0.028 + (0.54 - 0.028) * ((ms - start) / (bend - start));
  return 0.54 + 0.46 * ((ms - bend) / (end - bend));
}

export function exposure(ms: number, cut: Cut, leaving: boolean) {
  const track = leaving ? exit : cues;
  const column = cut === "full" ? 1 : 2;
  // Continuous final bend: one source frame per step between the two anchors.
  const from = bendStart[column],
    to = bendEnd[column];
  if (!leaving && ms >= from && ms < to) {
    const interval = (to - from) / (bendEnd[0] - bendStart[0]);
    const step = Math.floor((ms - from) / interval);
    return {
      frame: bendStart[0] + step,
      next: from + (step + 1) * interval - ms,
    };
  }
  let frame: number = track[0][0];
  for (const cue of track) {
    if (ms < cue[column]) return { frame, next: cue[column] - ms };
    frame = cue[0];
  }
  return { frame, next: null };
}
