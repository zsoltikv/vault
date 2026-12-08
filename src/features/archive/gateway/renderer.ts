import { engrave } from "./geometry";
import { observeGatewayActivity } from "./activity";

const revealDuration = 420;
const ambientDuration = 3200;
const ambientPause = 10_000;
const ambientFrameInterval = 1000 / 18;

const vertexSource = `
precision mediump float;
attribute vec4 mark;
uniform vec3 light;
uniform float mode, scale, reveal, motion, clock;
varying float ink;
void main() {
  vec2 d = (mark.xy-light.xy)*vec2(2.6,1.);
  float local = exp(-12.*dot(d,d))*light.z;
  float depth = mode < .5 ? .012 : mode < 1.5 ? .024 : .036;
  vec2 perspective = (mark.xy-vec2(.5))*vec2(d.y,-d.x)*depth*.65;
  vec2 parallax = ((light.xy-vec2(.5))*depth + perspective)*light.z;
  vec2 ambient = vec2(sin(clock*.65+mark.w*2.),cos(clock*.52+mark.w*3.));
  vec2 drift = parallax + ambient*motion*depth*.22;
  if (mode > 1.5) drift += vec2(.003,-.012)*mark.w*local;
  vec2 p = mark.xy + drift;
  gl_Position = vec4(2.*p.x-1.,1.-2.*p.y,0.,1.);
  gl_PointSize = scale*(.8+mark.z*.8+local*.5);
  ink = mode < .5 ? .88 : min(1.,mark.z*(.8+local*.8+ambient.y*motion*.12))*(.6+.4*reveal);
}`;
const fragmentSource = `
precision mediump float;
uniform float mode;
varying float ink;
void main() {
  float tone = mode < .5 ? .032 : .965;
  gl_FragColor = vec4(vec3(tone*ink),ink);
}`;

// The quiet far field remains an engraved print. Only the torn front lip
// needs lighting/deformation: one buffer, three primitive ranges, no textures.
export function mountGateway(canvas: HTMLCanvasElement, stage: HTMLElement) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: true,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) return () => {};
  const shaders: WebGLShader[] = [];
  let program: WebGLProgram | null = null,
    buffer: WebGLBuffer | null = null;
  let frame = 0,
    timer = 0,
    active = false,
    ready = false,
    disposed = false;
  let uLight: WebGLUniformLocation | null = null,
    uMode: WebGLUniformLocation | null = null,
    uScale: WebGLUniformLocation | null = null,
    uReveal: WebGLUniformLocation | null = null,
    uMotion: WebGLUniformLocation | null = null,
    uClock: WebGLUniformLocation | null = null;
  let triangles = 0,
    lines = 0,
    points = 0,
    reveal = 0,
    last = 0,
    ambientStart = 0,
    draws = 0;
  let x = 0.4,
    y = 0.45,
    intensity = 0,
    targetX = x,
    targetY = y,
    targetIntensity = 0;
  let width = stage.clientWidth,
    height = stage.clientHeight;

  function stop() {
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    frame = 0;
    timer = 0;
    last = 0;
    ambientStart = 0;
  }
  function release() {
    stop();
    canvas.removeAttribute("data-ready");
    stage.style.removeProperty("--gateway-far-x");
    stage.style.removeProperty("--gateway-far-y");
    ready = false;
    gl!.deleteBuffer(buffer);
    gl!.deleteProgram(program);
    for (const shader of shaders.splice(0)) gl!.deleteShader(shader);
    buffer = null;
    program = null;
  }
  function request() {
    if (!frame && active && ready && !disposed)
      frame = requestAnimationFrame(draw);
  }
  function scheduleAmbient(delay: number, startBurst = false) {
    if (timer || !active || !ready) return;
    timer = window.setTimeout(() => {
      timer = 0;
      if (startBurst) {
        ambientStart = performance.now();
        canvas.removeAttribute("data-ambient");
      }
      request();
    }, delay);
  }
  function draw(now: number) {
    frame = 0;
    if (!active || !ready || gl!.isContextLost()) return;
    const dt = last ? Math.min(64, now - last) : 16;
    last = now;
    const elapsed = ambientStart ? Math.max(0, now - ambientStart) : 0;
    const motion =
      ambientStart && elapsed < ambientDuration
        ? Math.sin((Math.PI * elapsed) / ambientDuration)
        : 0;
    const blend = 1 - Math.exp(-dt / 75);
    x += (targetX - x) * blend;
    y += (targetY - y) * blend;
    intensity += (targetIntensity - intensity) * blend;
    reveal = Math.min(1, reveal + dt / revealDuration);
    stage.style.setProperty(
      "--gateway-far-x",
      `${(0.5 - x) * 12 * intensity}px`,
    );
    stage.style.setProperty(
      "--gateway-far-y",
      `${(0.5 - y) * 8 * intensity}px`,
    );
    const scale = Math.min(devicePixelRatio, 1.5, 1600 / width, 650 / height);
    const w = Math.max(1, Math.round(width * scale)),
      h = Math.max(1, Math.round(height * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl!.viewport(0, 0, w, h);
    gl!.clear(gl!.COLOR_BUFFER_BIT);
    gl!.uniform3f(uLight, x, y, intensity);
    gl!.uniform1f(uReveal, reveal);
    gl!.uniform1f(uMotion, motion);
    gl!.uniform1f(uClock, elapsed / 1000);
    gl!.uniform1f(uScale, scale);
    gl!.uniform1f(uMode, 0);
    gl!.drawArrays(gl!.TRIANGLES, 0, triangles);
    gl!.uniform1f(uMode, 1);
    gl!.drawArrays(gl!.LINES, triangles, lines);
    gl!.uniform1f(uMode, 2);
    gl!.drawArrays(gl!.POINTS, triangles + lines, points);
    canvas.dataset.drawCount = String(++draws);
    if (!canvas.hasAttribute("data-ready"))
      canvas.setAttribute("data-ready", "");
    if (elapsed >= ambientDuration) {
      ambientStart = 0;
      canvas.setAttribute("data-ambient", "complete");
    }
    if (
      reveal < 1 ||
      Math.max(
        Math.abs(x - targetX),
        Math.abs(y - targetY),
        Math.abs(intensity - targetIntensity),
      ) > 0.003
    )
      request();
    else if (ambientStart) scheduleAmbient(ambientFrameInterval);
    else {
      last = 0;
      scheduleAmbient(ambientPause, true);
    }
  }
  function init() {
    try {
      program = gl!.createProgram();
      buffer = gl!.createBuffer();
      if (!program || !buffer) throw Error();
      for (const [type, source] of [
        [gl!.VERTEX_SHADER, vertexSource],
        [gl!.FRAGMENT_SHADER, fragmentSource],
      ] as const) {
        const shader = gl!.createShader(type);
        if (!shader) throw Error();
        shaders.push(shader);
        gl!.shaderSource(shader, source);
        gl!.compileShader(shader);
        gl!.attachShader(program, shader);
      }
      gl!.linkProgram(program);
      if (!gl!.getProgramParameter(program, gl!.LINK_STATUS)) throw Error();
      gl!.useProgram(program);
      const plate = engrave(false, true, width < 1150 ? 0.55 : 1);
      const vertices = new Float32Array([
        ...plate.veil,
        ...plate.threads,
        ...plate.grains,
      ]);
      triangles = plate.veil.length / 4;
      lines = plate.threads.length / 4;
      points = plate.grains.length / 4;
      gl!.bindBuffer(gl!.ARRAY_BUFFER, buffer);
      gl!.bufferData(gl!.ARRAY_BUFFER, vertices, gl!.STATIC_DRAW);
      const attr = gl!.getAttribLocation(program, "mark");
      gl!.vertexAttribPointer(attr, 4, gl!.FLOAT, false, 0, 0);
      gl!.enableVertexAttribArray(attr);
      uLight = gl!.getUniformLocation(program, "light");
      uReveal = gl!.getUniformLocation(program, "reveal");
      uMotion = gl!.getUniformLocation(program, "motion");
      uClock = gl!.getUniformLocation(program, "clock");
      uMode = gl!.getUniformLocation(program, "mode");
      uScale = gl!.getUniformLocation(program, "scale");
      gl!.enable(gl!.BLEND);
      gl!.blendFunc(gl!.ONE, gl!.ONE_MINUS_SRC_ALPHA);
      if (gl!.getError() !== gl!.NO_ERROR) throw Error();
      ready = true;
      reveal = 0;
      ambientStart = active ? performance.now() : 0;
      canvas.removeAttribute("data-ambient");
      request();
    } catch {
      release();
    }
  }
  function move(e: PointerEvent) {
    if (!active || !ready || e.pointerType === "touch") return;
    const rect = canvas.getBoundingClientRect();
    targetX = (e.clientX - rect.left) / rect.width;
    targetY = (e.clientY - rect.top) / rect.height;
    targetIntensity = 1;
    request();
  }
  function leave() {
    targetX = 0.5;
    targetY = 0.5;
    targetIntensity = 0;
    request();
  }
  function lost(e: Event) {
    e.preventDefault();
    release();
  }
  const unobserve = observeGatewayActivity(stage, (next) => {
    active = next;
    canvas.toggleAttribute("data-suspended", !next);
    if (active) {
      if (reveal === 0) ambientStart = performance.now();
      request();
    } else {
      targetX = x = 0.5;
      targetY = y = 0.5;
      targetIntensity = intensity = 0;
      stop();
    }
  });
  const resize = new ResizeObserver(() => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    request();
  });
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", init);
  stage.addEventListener("pointermove", move, { passive: true });
  stage.addEventListener("pointerleave", leave);
  resize.observe(canvas);
  init();
  return () => {
    disposed = true;
    resize.disconnect();
    unobserve();
    stage.removeEventListener("pointermove", move);
    stage.removeEventListener("pointerleave", leave);
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.removeEventListener("webglcontextrestored", init);
    release();
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
}
