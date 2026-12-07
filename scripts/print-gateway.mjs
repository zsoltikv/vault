// Offline printmaking: Node 22.23+, no image library or build dependency.
import { Buffer } from "node:buffer";
import { URL } from "node:url";
import { writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { engrave } from "../src/features/archive/gateway/geometry.ts";

for (const portrait of [false, true]) {
  const w = portrait ? 880 : 1600,
    h = portrait ? 680 : 520;
  for (const near of [false, true]) {
    const plate = engrave(portrait, near);
    const tone = new Float32Array(w * h),
      alpha = new Float32Array(w * h);
    function ink(x, y, coverage, light) {
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const i = y * w + x;
      tone[i] = tone[i] * (1 - coverage) + light * coverage;
      alpha[i] = alpha[i] * (1 - coverage) + coverage;
    }
    function dot(x, y, a) {
      const col = Math.floor(x),
        row = Math.floor(y),
        dx = x - col,
        dy = y - row;
      ink(col, row, a * (1 - dx) * (1 - dy), 1);
      ink(col + 1, row, a * dx * (1 - dy), 1);
      ink(col, row + 1, a * (1 - dx) * dy, 1);
      ink(col + 1, row + 1, a * dx * dy, 1);
    }
    const v = plate.veil;
    for (let i = 0; i < v.length; i += 12) {
      const xx = [v[i] * w, v[i + 4] * w, v[i + 8] * w],
        yy = [v[i + 1] * h, v[i + 5] * h, v[i + 9] * h];
      for (
        let y = Math.max(0, Math.ceil(Math.min(...yy)));
        y <= Math.min(h - 1, Math.max(...yy));
        y++
      ) {
        const hits = [];
        for (let k = 0; k < 3; k++) {
          const n = (k + 1) % 3;
          if (yy[k] > y !== yy[n] > y)
            hits.push(
              xx[k] + ((xx[n] - xx[k]) * (y - yy[k])) / (yy[n] - yy[k]),
            );
        }
        if (hits.length === 2)
          for (
            let x = Math.max(0, Math.ceil(Math.min(...hits)));
            x <= Math.min(w - 1, Math.max(...hits));
            x++
          )
            ink(x, y, 0.88, 0.032);
      }
    }
    const l = plate.threads;
    for (let i = 0; i < l.length; i += 8) {
      const x = l[i] * w,
        y = l[i + 1] * h,
        dx = l[i + 4] * w - x,
        dy = l[i + 5] * h - y;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
      for (let k = 0; k < steps; k++)
        dot(x + (dx * k) / steps, y + (dy * k) / steps, l[i + 2] * 0.94);
    }
    const p = plate.grains;
    for (let i = 0; i < p.length; i += 4) dot(p[i] * w, p[i + 1] * h, p[i + 2]);

    // Grayscale + alpha PNG; a Sub filter compresses the fine silver strands.
    const stride = 1 + w * 2;
    const pixels = Buffer.alloc(stride * h);
    for (let y = 0; y < h; y++) {
      pixels[y * stride] = 1;
      let lastGray = 0,
        lastAlpha = 0;
      for (let x = 0; x < w; x++) {
        const i = y * w + x,
          j = y * stride + 1 + 2 * x;
        const gray = alpha[i] ? Math.round((246 * tone[i]) / alpha[i]) : 0;
        const opacity = Math.round(255 * alpha[i]);
        pixels[j] = gray - lastGray;
        pixels[j + 1] = opacity - lastAlpha;
        lastGray = gray;
        lastAlpha = opacity;
      }
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(w);
    header.writeUInt32BE(h, 4);
    header[8] = 8;
    header[9] = 4;
    const file = new URL(
      `../src/features/archive/gateway/${portrait ? "portrait" : "wide"}-${near ? "near" : "far"}.png`,
      import.meta.url,
    );
    writeFileSync(
      file,
      Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk("IHDR", header),
        chunk("IDAT", deflateSync(pixels, { level: 9 })),
        chunk("IEND", Buffer.alloc(0)),
      ]),
    );
  }
}
function chunk(type, payload) {
  const bytes = Buffer.concat([Buffer.from(type), payload]);
  const result = Buffer.alloc(8 + bytes.length);
  result.writeUInt32BE(payload.length);
  bytes.copy(result, 4);
  result.writeUInt32BE(crc32(bytes), 4 + bytes.length);
  return result;
}
