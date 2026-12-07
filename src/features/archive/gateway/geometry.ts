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
    const ridge =
      Math.sin(phase * 7 + t * 8) + 0.52 * Math.sin(phase * 19 - t * 18);
    const damage = Math.pow(0.5 + 0.5 * Math.cos(phase * 3 - 0.9 + t * 2), 3);
    const fold =
      ridge * (0.012 + 0.07 * damage) * Math.cos(t * 7) +
      0.022 * Math.sin(phase * 4 + t * 19);
    const radius = 1 + fold;
    const twist = (portrait ? -0.07 : 0.2) + 0.16 * Math.sin(t * 4);
    const u = radius * (x * Math.cos(twist) - y * Math.sin(twist));
    const v = radius * (x * Math.sin(twist) + y * Math.cos(twist));
    const depth = 1 + t * (portrait ? 5.2 : 1.65) + x * 0.21 - y * 0.06;
    const px = portrait
      ? 0.67 + (0.61 * u + 0.17 * v + 0.16 * t) / depth
      : 0.34 + (0.34 * u - 0.044 * v + 0.052 * t) / depth;
    const py = portrait
      ? 0.59 + (0.88 * v - 0.33 * u + 0.35 * t) / depth
      : 0.48 + (0.62 * v + 0.13 * u + 0.13 * t) / depth;
    const glint = 0.5 + 0.5 * Math.cos(phase * 5 + t * 11 + ridge * 0.6);
    return [px, py, (0.19 + 0.57 * glint * glint) * (1 - 0.48 * t), damage];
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
        if (rand() > next[3] * 0.71) plate.threads.push(...prev, ...next);
        if (step % (portrait ? 4 : 9) === 0)
          plate.threads.push(...next, ...inward);
        const count = Math.floor(density * (1 + (portrait ? 3 : 8) * next[3]));
        for (let j = 0; j < count; j++) {
          const f = rand();
          const drift =
            (rand() - 0.5) * rand() ** 3 * next[3] * (1 - layer / layers);
          plate.grains.push(
            prev[0] + (next[0] - prev[0]) * f + drift * 0.14,
            prev[1] + (next[1] - prev[1]) * f + drift * 0.33,
            0.18 + 0.8 * rand(),
            next[3],
          );
        }
        prev = next;
      }
    }
  }
  return plate;
}
