import {
  footing,
  grainField,
  lerp,
  presets,
  projection,
  stride,
} from "./coreGeometry";
import type { CoreVariant } from "./coreGeometry";

export type { CoreVariant } from "./coreGeometry";

const vertex = `
  attribute vec4 grainFrom, grainTo;
  attribute vec2 pigmentFrom, pigmentTo;
  uniform vec2 frame, gesture;
  uniform float seconds, blend, pixelRatio;
  uniform vec2 character;
  varying vec4 pigment;

  void main() {
    vec4 grain = mix(grainFrom, grainTo, blend);
    vec2 coating = mix(pigmentFrom, pigmentTo, blend);
    vec3 p = grain.xyz;
    float band = floor((p.x + 1.30) * 1.57);
    float wave = sin(6.7 * p.x - seconds * 1.19 + character.y * band);
    float impulse = 0.5 + 0.5 * wave;
    p.y += character.x * (0.028 * sin(seconds * 0.67 + p.x * 2.3) + 0.024 * wave);
    p.z += character.x * (0.034 * sin(seconds * 0.7 - p.y * 3.3) + 0.02 * wave);
    vec2 offset = p.xy - gesture;
    float press = exp(-2.9 * dot(offset, offset));
    p.xy += gesture * p.z * 0.29 + offset * press * length(gesture) * 0.19;
    float tilt = character.x * 0.085 * sin(seconds * 0.37) + 0.17 * gesture.x;
    p.xz = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * p.xz;
    p.y += gesture.y * p.z * 0.14;

    float perspective = 1.0 / (1.0 - p.z * ${projection});
    gl_Position = vec4(p.xy * perspective * frame, 0.0, 1.0);
    gl_PointSize = pixelRatio * (1.73 + 1.18 * pow(grain.w, 1.7)) * perspective;

    vec3 red = mix(vec3(0.35, 0.028, 0.086), vec3(1.0, 0.235, 0.33), grain.w);
    vec3 ivory = mix(vec3(0.57, 0.44, 0.41), vec3(1.0, 0.94, 0.82), grain.w);
    float depthLight = clamp(0.78 + p.z * 0.39, 0.46, 1.0);
    float alpha = coating.y * depthLight * (0.72 + grain.w * 0.28);
    pigment = vec4(mix(red, ivory, coating.x), alpha * (0.95 + 0.13 * impulse * character.x));
  }
`;

const fragment = `
  precision mediump float;
  varying vec4 pigment;
  void main() {
    float radius = length(gl_PointCoord - 0.5);
    gl_FragColor = vec4(pigment.rgb, pigment.a * (1.0 - smoothstep(0.19, 0.5, radius)));
  }
`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

function renderer(canvas: HTMLCanvasElement, ratio: number) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  const program = gl.createProgram();
  const vs = compile(gl, gl.VERTEX_SHADER, vertex);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragment);
  const buffers = [gl.createBuffer(), gl.createBuffer()];
  const dispose = () => {
    buffers.forEach((buffer) => gl.deleteBuffer(buffer));
    gl.deleteProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
  };
  if (!program || !vs || !fs || buffers.some((buffer) => !buffer)) {
    dispose();
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    dispose();
    return null;
  }
  gl.useProgram(program);
  for (const [index, suffix] of ["From", "To"].entries()) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers[index] ?? null);
    const grain = gl.getAttribLocation(program, `grain${suffix}`);
    const pigment = gl.getAttribLocation(program, `pigment${suffix}`);
    gl.enableVertexAttribArray(grain);
    gl.vertexAttribPointer(grain, 4, gl.FLOAT, false, stride * 4, 0);
    gl.enableVertexAttribArray(pigment);
    gl.vertexAttribPointer(pigment, 2, gl.FLOAT, false, stride * 4, 16);
  }
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(
    gl.SRC_ALPHA,
    gl.ONE_MINUS_SRC_ALPHA,
    gl.ONE,
    gl.ONE_MINUS_SRC_ALPHA,
  );
  const frame = gl.getUniformLocation(program, "frame");
  const seconds = gl.getUniformLocation(program, "seconds");
  const gesture = gl.getUniformLocation(program, "gesture");
  const blend = gl.getUniformLocation(program, "blend");
  const character = gl.getUniformLocation(program, "character");
  gl.uniform1f(gl.getUniformLocation(program, "pixelRatio"), ratio);
  return {
    upload(from: Float32Array, to: Float32Array) {
      [from, to].forEach((field, index) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers[index] ?? null);
        gl.bufferData(gl.ARRAY_BUFFER, field, gl.DYNAMIC_DRAW);
      });
    },
    resize(width: number, height: number) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);
      const size = footing(width, height);
      gl.uniform2f(frame, size / width, size / height);
    },
    draw(
      time: number,
      x: number,
      y: number,
      mix: number,
      breath: number,
      phase: number,
      count: number,
    ) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(seconds, time);
      gl.uniform2f(gesture, x, y);
      gl.uniform1f(blend, mix);
      gl.uniform2f(character, breath, phase);
      gl.drawArrays(gl.POINTS, 0, count);
    },
    dispose,
    release() {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

const palette = Array.from({ length: 64 }, (_, index) => {
  const tone = (index % 8) / 7;
  const light = Math.floor(index / 8) / 7;
  return `rgb(${Math.round(lerp(lerp(89, 255, light), lerp(145, 255, light), tone))}, ${Math.round(lerp(lerp(7, 60, light), lerp(112, 240, light), tone))}, ${Math.round(lerp(lerp(22, 84, light), lerp(104, 209, light), tone))})`;
});

function paintStill(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  ratio: number,
  field: Float32Array,
) {
  const context = canvas.getContext("2d");
  if (!context) return;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const focal = footing(canvas.width, canvas.height) * 0.5;
  for (let i = 0; i < field.length; i += stride) {
    const [x = 0, y = 0, z = 0, light = 0, tone = 0, coverage = 0] =
      field.subarray(i, i + stride);
    if (!coverage) break;
    const depth = 1 / (1 - projection * z);
    const size = ratio * (1.73 + 1.18 * light ** 1.7) * depth * 0.78;
    context.globalAlpha =
      coverage * Math.min(1, 0.78 + z * 0.39) * (0.72 + 0.28 * light);
    context.fillStyle =
      palette[Math.round(light * 7) * 8 + Math.round(tone * 7)] ?? "#f0ede7";
    context.fillRect(
      canvas.width / 2 + x * focal * depth - size / 2,
      canvas.height / 2 - y * focal * depth - size / 2,
      size,
      size,
    );
  }
}

const duration = 820;
const settled = { tempo: 0, breath: 0, phase: 0 };
type Motion = typeof settled;

export function createSculpture() {
  const mobile = matchMedia("(pointer: coarse)").matches || innerWidth < 700;
  const count = mobile ? 5400 : 10800;
  const ratio = Math.min(devicePixelRatio || 1, mobile ? 1.25 : 1.55);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const live = Object.assign(document.createElement("canvas"), {
    className: "core-live",
  });
  const print = Object.assign(document.createElement("canvas"), {
    className: "core-print",
  });
  const visual = Object.assign(document.createElement("div"), {
    className: "core-visual",
  });
  visual.append(print, live);
  const fields = new Map<CoreVariant, Float32Array>();
  let surface: HTMLElement | null = null;
  let variant: CoreVariant | null = null;
  let rect: DOMRect | null = null;
  let shift: Animation | null = null;
  let gpu: ReturnType<typeof renderer> = null;
  let attempted = false;
  let lost = false;
  let visible: boolean | null = null;
  let modalOpen = false;
  let paused = false;
  let frame = 0;
  let frameCount = 0;
  let last = 0;
  let seconds = 0;
  let started = 0;
  let blend = 1;
  let x = 0;
  let y = 0;
  let aimX = 0;
  let aimY = 0;
  let from: Float32Array | null = null;
  let to: Float32Array | null = null;
  let motionFrom: Motion = settled;
  let motionTo: Motion = settled;
  let width = 0;
  let height = 0;

  function motion(): Motion {
    return {
      tempo: lerp(motionFrom.tempo, motionTo.tempo, blend),
      breath: lerp(motionFrom.breath, motionTo.breath, blend),
      phase: lerp(motionFrom.phase, motionTo.phase, blend),
    };
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
  }
  function stillMode() {
    stop();
    blend = 1;
    shift?.cancel();
    shift = null;
    if (surface) surface.dataset.renderer = "still";
    if (variant === "settings") delete live.dataset.frames;
  }
  function canAnimate() {
    return (
      visible === true &&
      !document.hidden &&
      !paused &&
      !reduced.matches &&
      !lost &&
      !modalOpen
    );
  }
  function resize() {
    if (!surface || !to) return;
    const next = surface.getBoundingClientRect();
    if (
      next.width < 1 ||
      next.height < 1 ||
      (next.width === width && next.height === height)
    )
      return;
    width = next.width;
    height = next.height;
    paintStill(print, width, height, ratio, to);
    gpu?.resize(width, height);
    if (frame && canAnimate()) draw();
  }
  function draw() {
    if (!gpu || !variant) return;
    const character = motion();
    const activeCount =
      blend === 1 ? Math.round(count * presets[variant].fill) : count;
    gpu.draw(
      seconds,
      x,
      y,
      blend,
      character.breath,
      character.phase,
      activeCount,
    );
    live.dataset.frames = String(++frameCount);
  }
  function tick(now: number) {
    frame = 0;
    if (!surface || !variant || !canAnimate()) {
      update();
      return;
    }
    const interval =
      1000 / Math.min(mobile ? 24 : 30, presets[variant].fps || 24);
    if (!last || now - last >= interval - 1.6) {
      const dt = last ? Math.min(0.09, (now - last) / 1000) : 0.016;
      last = now;
      if (blend !== 1) {
        const elapsed = Math.min(1, (now - started) / duration);
        blend = elapsed * elapsed * (3 - 2 * elapsed);
      }
      if (variant === "settings" && blend === 1) {
        stillMode();
        return;
      }
      const ease = 1 - Math.exp(-dt * 5);
      x += (aimX - x) * ease;
      y += (aimY - y) * ease;
      seconds += dt * motion().tempo;
      draw();
    }
    frame = requestAnimationFrame(tick);
  }
  function update() {
    if (!surface || !variant || !from || !to) return;
    if (
      paused ||
      reduced.matches ||
      lost ||
      modalOpen ||
      (variant === "settings" &&
        (blend === 1 || !gpu || visible === false || document.hidden))
    ) {
      stillMode();
      return;
    }
    if (!canAnimate()) {
      stop();
      return;
    }
    if (!attempted) {
      attempted = true;
      try {
        gpu = renderer(live, ratio);
      } catch {
        // A disabled or restricted context must not affect archive controls.
        gpu = null;
      }
      gpu?.resize(width, height);
      gpu?.upload(from, to);
    }
    if (!gpu) {
      stillMode();
      return;
    }
    if (!frame) {
      surface.dataset.renderer = variant === "settings" ? "morphing" : "live";
      draw();
      frame = requestAnimationFrame(tick);
    }
  }

  const sizing = new ResizeObserver(resize);
  const intersection = new IntersectionObserver((entries) => {
    const entry = entries.at(-1);
    if (entry?.target !== surface) return;
    visible = entry.isIntersecting;
    update();
  });
  function point(event: PointerEvent) {
    if (!surface || variant === "settings") return;
    const bounds = surface.getBoundingClientRect();
    aimX = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
    aimY = 1 - ((event.clientY - bounds.top) / bounds.height) * 2;
  }
  function reset() {
    aimX = aimY = 0;
  }
  function lose(event: Event) {
    event.preventDefault();
    lost = true;
    gpu?.dispose();
    gpu = null;
    update();
  }
  function restore() {
    lost = false;
    attempted = false;
    update();
  }
  const pointerEvents = ["pointermove", "pointerdown"] as const;
  const resetEvents = ["pointerleave", "pointerup", "pointercancel"] as const;
  // Native top-layer dialogs also include the independent Steam detail view.
  const dialogs = new MutationObserver(() => {
    const next = document.querySelector("dialog[open]") !== null;
    if (next === modalOpen) return;
    modalOpen = next;
    update();
  });
  modalOpen = document.querySelector("dialog[open]") !== null;
  dialogs.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["open"],
  });
  document.addEventListener("visibilitychange", update);
  reduced.addEventListener("change", update);
  live.addEventListener("webglcontextlost", lose);
  live.addEventListener("webglcontextrestored", restore);

  function detach(target: HTMLElement) {
    if (surface !== target) return;
    rect = visual.getBoundingClientRect();
    shift?.cancel();
    shift = null;
    for (const event of pointerEvents) target.removeEventListener(event, point);
    for (const event of resetEvents) target.removeEventListener(event, reset);
    sizing.unobserve(target);
    intersection.unobserve(target);
    intersection.takeRecords();
    stop();
    reset();
    surface = null;
  }

  return {
    attach(target: HTMLElement, next: CoreVariant, stopped: boolean) {
      if (surface) detach(surface);
      if (next !== variant) {
        const previous = to;
        motionFrom = motion();
        if (from && previous && blend < 1) {
          const startField = from;
          from = previous.map((value, index) =>
            lerp(startField[index] ?? value, value, blend),
          );
        } else {
          from = previous;
        }
        to = fields.get(next) ?? grainField(next, count);
        fields.set(next, to);
        from ??= to;
        motionTo = presets[next];
        blend =
          previous &&
          !stopped &&
          !reduced.matches &&
          (gpu || next !== "settings")
            ? 0
            : 1;
        started = performance.now();
        variant = next;
        gpu?.upload(from, to);
      }
      paused = stopped;
      visible = null;
      width = height = 0;
      surface = target;
      // The slot may be new or React may have reused it. Neither its JSX
      // default nor the previous route's display state describes this handoff.
      target.dataset.renderer = "pending";
      target.append(visual);
      resize();
      const bounds = target.getBoundingClientRect();
      if (rect && blend < 1 && bounds.width && bounds.height) {
        const dx = rect.x + rect.width / 2 - bounds.x - bounds.width / 2;
        const dy = rect.y + rect.height / 2 - bounds.y - bounds.height / 2;
        const scale =
          footing(rect.width, rect.height) /
          footing(bounds.width, bounds.height);
        if (Math.abs(dy) < innerHeight * 0.72 && rect.width && visual.animate) {
          shift = visual.animate(
            [
              {
                transform: `translate(${dx}px, ${dy}px) scale(${Math.min(2.35, Math.max(0.43, scale))})`,
              },
              { transform: "none" },
            ],
            { duration, easing: "cubic-bezier(.36, 0, .32, 1)" },
          );
        }
      }
      for (const event of pointerEvents)
        target.addEventListener(event, point, { passive: true });
      for (const event of resetEvents) target.addEventListener(event, reset);
      sizing.observe(target);
      intersection.observe(target);
      update();
      return () => detach(target);
    },
    setPaused(value: boolean) {
      paused = value;
      update();
    },
    dispose() {
      if (surface) detach(surface);
      sizing.disconnect();
      intersection.disconnect();
      dialogs.disconnect();
      document.removeEventListener("visibilitychange", update);
      reduced.removeEventListener("change", update);
      live.removeEventListener("webglcontextlost", lose);
      live.removeEventListener("webglcontextrestored", restore);
      gpu?.dispose();
      gpu?.release();
      visual.remove();
    },
  };
}

export type Sculpture = ReturnType<typeof createSculpture>;
