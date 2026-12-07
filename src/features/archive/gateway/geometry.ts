// Orthographic coordinates on the gate, perspective-divided into the artboard
// before upload. The fixed camera lets ink prints and GPU filaments share a plate.
type Vertex = [number, number, number, number]; // x, y, ink opacity, fracture
export type Plate = { veil: number[]; threads: number[]; grains: number[] };

function randomStream(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function engrave(portrait: boolean, near: boolean, density = 1): Plate {
  const rand = randomStream(near ? 4303 : 4302);
  const plate: Plate = { veil: [], threads: [], grains: [] };
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
  ] as const;
  const layers = portrait ? 70 : 92;
  const divisions = 66;

  function vertex(edge: number, along: number, layer: number): Vertex {
    const a = corners[edge]!,
      b = corners[edge + 1]!;
    const x = a[0] + (b[0] - a[0]) * along;
    const y = a[1] + (b[1] - a[1]) * along;
    const t = layer / layers;
    const phase = ((edge + along) * Math.PI) / 2;
    const asymmetric =
      Math.sin(t * 4.7 + edge * 1.31) * 0.065 +
      Math.sin(t * 11.3 - phase * 1.8) * 0.022;
    const ridge =
      Math.sin(phase * 7 + t * 10) +
      0.52 * Math.sin(phase * 19 - t * 21) +
      0.18 * Math.sin(phase * 31 + t * 14);
    const damage = Math.pow(
      0.5 + 0.5 * Math.cos(phase * 3 - 0.9 + t * 2.7 + edge * 0.42),
      3,
    );
    const fold =
      ridge * (0.01 + 0.058 * damage) * Math.cos(t * 6.4) +
      0.028 * Math.sin(phase * 4 + t * 23) +
      asymmetric;
    const radius = 1 + fold;
    const twist =
      (portrait ? -0.13 : 0.11) +
      0.23 * Math.sin(t * 4.4 + edge * 0.22) +
      0.055 * t;
    const u =
      radius * (x * Math.cos(twist) - y * Math.sin(twist)) +
      0.055 * Math.sin(t * 5.2 + edge * 1.4);
    const v =
      radius * (x * Math.sin(twist) + y * Math.cos(twist)) +
      0.048 * Math.sin(t * 3.1 - edge * 1.1);
    const depth =
      1 +
      t * (portrait ? 5.5 : 2.05) +
      x * 0.2 -
      y * 0.13 +
      0.1 * Math.sin(t * 4.2 + edge);
    const px = portrait
      ? 0.66 + (0.59 * u + 0.2 * v + 0.18 * t) / depth
      : 0.38 +
        (0.27 * u - 0.035 * v + 0.095 * t + 0.025 * Math.sin(phase * 2)) /
          depth;
    const py = portrait
      ? 0.59 + (0.85 * v - 0.31 * u + 0.39 * t) / depth
      : 0.48 +
        (0.62 * v + 0.1 * u + 0.14 * t + 0.028 * Math.sin(t * 5 + phase)) /
          depth;
    const glint = 0.5 + 0.5 * Math.cos(phase * 5 + t * 11 + ridge * 0.6);
    return [px, py, (0.17 + 0.58 * glint * glint) * (1 - 0.48 * t), damage];
  }

  for (let layer = 0; layer < layers; layer++) {
    if (layer < 22 !== near) continue;
    for (let edge = 0; edge < 4; edge++) {
      let prev = vertex(edge, 0, layer);
      for (let step = 1; step <= divisions; step++) {
        const along = step / divisions;
        const next = vertex(edge, along, layer);
        const inward = vertex(edge, along, layer + 1);
        if (layer < 7 && near) {
          const last = vertex(edge, (step - 1) / divisions, layer + 1);
          plate.veil.push(
            ...prev,
            ...next,
            ...inward,
            ...prev,
            ...inward,
            ...last,
          );
        }
        // A torn strand turns to silver dust rather than ending in a clean cut.
        if (rand() > next[3] * 0.76) plate.threads.push(...prev, ...next);
        if (step % (portrait ? 4 : 9) === 0)
          plate.threads.push(...next, ...inward);
        const count = Math.floor(
          density * (1 + (portrait ? 2.4 : 6.4) * next[3]),
        );
        for (let j = 0; j < count; j++) {
          const f = rand();
          const spread =
            next[3] * rand() ** 2.1 * 0.065 * (1 - (layer / layers) * 0.4);
          const angle = rand() * Math.PI * 2;
          plate.grains.push(
            prev[0] + (next[0] - prev[0]) * f + Math.cos(angle) * spread,
            prev[1] + (next[1] - prev[1]) * f + Math.sin(angle) * spread * 0.7,
            (0.18 + 0.8 * rand()) * (1 - spread * 2),
            next[3],
          );
        }
        prev = next;
      }
    }
  }
  return plate;
}
