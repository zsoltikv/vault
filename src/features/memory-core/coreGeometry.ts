export const presets = {
  origin: {
    twist: 2.85,
    height: 1.08,
    spread: 0.09,
    facets: 0.12,
    layers: 2,
    tempo: 1,
    breath: 1,
    phase: 0,
    exposure: 1.16,
    fill: 1,
    fps: 30,
  },
  overview: {
    twist: 2.62,
    height: 0.93,
    spread: 0.06,
    facets: 0.14,
    layers: 2,
    tempo: 0.7,
    breath: 0.68,
    phase: 0.12,
    exposure: 1.03,
    fill: 0.95,
    fps: 27,
  },
  movies: {
    twist: 2.33,
    height: 0.62,
    spread: 0.04,
    facets: 0.14,
    layers: 2,
    tempo: 0.6,
    breath: 0.63,
    phase: 0.08,
    exposure: 1.05,
    fill: 0.75,
    fps: 22,
  },
  tv: {
    twist: 2.38,
    height: 0.69,
    spread: 0.24,
    facets: 0.19,
    layers: 3,
    tempo: 0.68,
    breath: 0.67,
    phase: 0.84,
    exposure: 1.04,
    fill: 0.8,
    fps: 22,
  },
  games: {
    twist: 3.04,
    height: 0.72,
    spread: 0.2,
    facets: 0.52,
    layers: 3,
    tempo: 0.89,
    breath: 0.58,
    phase: 0.49,
    exposure: 1.12,
    fill: 1,
    fps: 24,
  },
  settings: {
    twist: 2.2,
    height: 0.64,
    spread: 0.05,
    facets: 0.18,
    layers: 2,
    tempo: 0,
    breath: 0,
    phase: 0,
    exposure: 0.69,
    fill: 0.5,
    fps: 0,
  },
} as const;

export type CoreVariant = keyof typeof presets;
export const stride = 6;
export const projection = 0.27;
export const footing = (width: number, height: number) =>
  Math.min(width * 0.71, height * 1.17);
export const lerp = (a: number, b: number, mix: number) => a + (b - a) * mix;

function randomSequence() {
  let seed = 62013;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

type Preset = (typeof presets)[CoreVariant];
type Vec3 = [number, number, number];

function fold(u: number, v: number, band: number, preset: Preset): Vec3 {
  const polarity = band % 2 ? -1 : 1;
  const layer = (band - (preset.layers - 1) / 2) * preset.spread;
  const envelope = Math.pow(Math.max(0.003, 1 - u * u), 0.59);
  const twist = preset.twist * u + polarity * 0.83 + 0.23 * Math.sin(4.5 * u);
  const width =
    envelope * (0.37 + 0.46 * Math.pow(Math.sin(2.6 * u + polarity * 0.42), 2));
  const across = width * v;
  const ridge =
    envelope *
    (0.21 * Math.exp(-13 * (v - 0.13 * polarity) ** 2) + 0.13 * v * v);
  const centerY = 0.23 * Math.sin(u * 3.65 + polarity * 0.95) + 0.1 * u;
  const centerZ = 0.31 * Math.cos(u * 3.4 + polarity * 1.29);
  return [
    1.24 * u + envelope * (0.065 * v + 0.048 * Math.sin(v * 2.2 + polarity)),
    preset.height *
      (centerY + across * Math.cos(twist) - ridge * Math.sin(twist)) +
      layer,
    centerZ + across * Math.sin(twist) + ridge * Math.cos(twist) + layer * 0.57,
  ];
}

export function grainField(variant: CoreVariant, count: number) {
  const preset = presets[variant];
  const random = randomSequence();
  const data = new Float32Array(count * stride);
  for (let i = 0; i < count; i++) {
    // Stratified sweep with stable grain IDs; most grains cling to the film, not the void.
    const u = 2 * ((i * 0.618033988749895 + random() * 0.012) % 1) - 1;
    const raw = random() * 2 - 1;
    const placement = random();
    const grain =
      placement < 0.39 ? Math.sign(raw) * Math.pow(Math.abs(raw), 2.45) : raw;
    const v = lerp(grain, Math.round(grain * 19) / 19, preset.facets);
    const band = Math.min(
      preset.layers - 1,
      Math.floor(random() * preset.layers),
    );
    const thickness = (random() - 0.5) * (placement > 0.98 ? 0.073 : 0.017);
    const spark = random();
    const texture = 0.97 + 0.06 * random();
    const [x, y, z] = fold(u, v, band, preset);
    const [ax, ay, az] = fold(u + 0.006, v, band, preset);
    const [bx, by, bz] = fold(u, v + 0.006, band, preset);
    const nx = (ay - y) * (bz - z) - (az - z) * (by - y);
    const ny = (az - z) * (bx - x) - (ax - x) * (bz - z);
    const nz = (ax - x) * (by - y) - (ay - y) * (bx - x);
    const grazing = Math.abs(
      (nx * -0.36 + ny * 0.59 + nz * 0.72) / (Math.hypot(nx, ny, nz) || 1),
    );
    const seam =
      Math.exp(-21 * (v - 0.09 * (band % 2 ? -1 : 1)) ** 2) *
      Math.exp(-2.7 * u * u);
    const lip = Math.exp(-95 * (Math.abs(v) - 0.85) ** 2);
    const light = Math.min(
      1,
      0.28 +
        0.42 * grazing ** 1.42 +
        0.27 * seam +
        0.23 * lip +
        0.12 * spark ** 5,
    );
    const division = 0.51 + 0.44 * Math.sin(u * 3.15 + band * 2.4) + 0.26 * v;
    const tone = Math.max(0, Math.min(1, (division - 0.37) * 2.4 + 0.2 * seam));
    const weight =
      i < Math.round(count * preset.fill)
        ? Math.min(1, texture * preset.exposure * (0.53 + 0.57 * light))
        : 0;
    data.set(
      [x, y + thickness, z + thickness, light, tone, weight],
      i * stride,
    );
  }
  return data;
}
