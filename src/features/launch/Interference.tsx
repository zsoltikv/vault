import { useLayoutEffect, useRef } from "react";

// A fixed signal raster, independent of the high-DPI vector artwork.
// Redraw only on tape faults, not once per refresh or during a slow read.
const width = 1120,
  height = 630;

function paint(ctx: CanvasRenderingContext2D, frame: number) {
  ctx.clearRect(0, 0, width, height);
  let seed = frame;
  function noise() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function line(x: number, y: number, w: number, h: number, intensity: number) {
    ctx.globalAlpha = intensity;
    ctx.fillRect(x, y, w, h);
  }
  function dropout(x: number, y: number, count: number, spacing: number) {
    ctx.fillStyle = "#ff6571";
    for (let i = 0; i < count; i++)
      line(
        x + i * spacing,
        y + noise() * 3,
        spacing * noise() * 0.8 + 2,
        2 + noise() * 4,
        0.36 + noise() * 0.49,
      );
  }
  function band(y: number, h: number, power: number) {
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, "#140003");
    grad.addColorStop(0.52, "#990015");
    grad.addColorStop(1, h < 0 ? "#ffa5a1" : "#f6293d");
    ctx.fillStyle = grad;
    line(0, y, width, h, power);
    ctx.fillStyle = "#080000";
    for (let i = 0; i < width; i += 4)
      line(i, y, 1.7, h, 0.16 + noise() * 0.38);
    for (let i = 0; i < Math.abs(h); i += 2) {
      const row = y + i * Math.sign(h);
      line(0, row, width, 1, noise() * 0.5);
      if (noise() > 0.85)
        line(
          noise() * width - 260,
          row,
          220 + noise() * width,
          noise() * 11,
          noise() * 0.5,
        );
    }
    ctx.fillStyle = "#ff5364";
    for (let i = 0; i < 320; i++)
      line(
        noise() * width,
        y + noise() * h,
        noise() * 120,
        noise() * 2,
        noise() * power * 0.5,
      );
  }
  ctx.fillStyle = "#ed1937";
  for (let i = 0; i < 90; i++)
    line(noise() * width, noise() * height, noise() * 9, 2, noise() * 0.055);
  if (frame === 52 || frame === 96) {
    ctx.fillStyle = "#99001b";
    for (let i = 0; i < 6; i++)
      line(
        (frame === 96 ? 786 : 120) + noise() * 170,
        frame === 52 ? 447 : 162,
        6,
        2,
        0.56,
      );
  } else if (frame === 248) {
    dropout(0, 162, 8, 47);
  } else if (frame === 60 || frame === 168 || frame === 232) {
    band(473, 32, 0.08);
  } else if (frame === 83 || frame === 149) {
    band(-48, 84, 0.58);
    for (const y of [86, 193, 300, 450, 513]) band(y, 24, 0.13);
    band(553, 79, 0.66);
  } else if (frame === 151) {
    band(-45, 391, 0.39);
    band(5, 55, 0.34);
    band(174, 24, 0.46);
    band(441, 145, 0.13);
  } else if (frame === 156 || frame === 132 || frame === 230) {
    band(445, 185, frame === 156 ? 0.48 : 0.12);
    if (frame === 156) {
      band(42, 123, 0.12);
      dropout(-46, 623, 16, 76);
    }
  } else if (frame === 137 || frame === 140 || frame === 262) {
    band(142, -150, 0.92);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = "#090002";
    ctx.beginPath();
    ctx.moveTo(780, 0);
    ctx.lineTo(913, 0);
    ctx.lineTo(716, 137);
    ctx.lineTo(582, 137);
    ctx.fill();
    line(0, 119, width, 8, 0.88);
    dropout(756, 204, 8, 49);
    line(349, 202, 54, 6, 0.86);
    if (frame === 137) dropout(387, 325, 21, 17);
    if (frame === 140) line(0, 324, width, 3, 0.78);
  } else if (frame === 139) {
    band(-88, 269, 0.13);
    dropout(0, 201, 22, 29);
    line(0, 290, width, 31, 0.85);
  } else if (frame === 260 || frame === 261) {
    band(0, 580, 0.17);
    dropout(0, 55, 18, 63);
    for (const y of [12, 265, 321, 370]) line(0, y, width, 5, 0.82);
    if (frame === 260) line(0, 378, width, 132, 0.72);
  }
}

export function Interference({ frame }: { frame: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // The registration bend changes only the vectors. Keep the raster still.
  const raster = frame >= 190 && frame <= 213 ? 190 : frame;
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (ctx) paint(ctx, raster);
  }, [raster]);
  return frame < 52 || frame === 259 || frame >= 264 ? null : (
    <canvas ref={ref} width={width} height={height} />
  );
}
