import { useEffect, useRef } from "react";

const vertexSource = `
  attribute vec2 position;
  varying vec2 uv;
  void main() {
    uv = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const fragmentSource = `
  precision highp float;
  varying vec2 uv;
  uniform vec2 resolution;
  uniform vec2 pointer;
  uniform vec2 velocity;
  uniform float time;
  uniform float touch;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  float fbm(vec2 p) {
    float sum = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 4; i++) {
      sum += noise(p) * amplitude;
      p = mat2(1.6, -1.2, 1.2, 1.6) * p;
      amplitude *= 0.5;
    }
    return sum;
  }

  float calmHeight(vec2 p, float t) {
    float broad = 0.013 * sin(dot(p, vec2(2.0, 5.2)) + t * 0.8)
                + 0.009 * sin(dot(p, vec2(-4.8, 1.8)) - t * 0.65)
                + 0.005 * sin(dot(p, vec2(8.3, 3.0)) + t * 0.42);
    float texture = (fbm(p * 3.3 + vec2(t * 0.11, -t * 0.08)) - 0.5) * 0.018;
    return broad + texture;
  }

  void main() {
    float aspect = resolution.x / resolution.y;
    vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);
    float t = time;
    float h = calmHeight(p, t);

    vec2 delta = vec2((uv.x - pointer.x) * aspect, uv.y - pointer.y);
    float distanceToTouch = length(delta);
    float speed = length(velocity);
    float energy = touch * (0.42 + clamp(speed * 1.25, 0.0, 1.2));
    float cup = exp(-distanceToTouch * 8.5);
    float ripple = sin(distanceToTouch * 77.0 - t * (7.0 + min(speed * 12.0, 12.0)))
                 * exp(-distanceToTouch * 4.0);
    float wake = sin(distanceToTouch * 35.0 - t * 4.6) * exp(-distanceToTouch * 2.25);
    h -= 0.018 * energy * cup;
    h += 0.008 * energy * ripple + 0.0035 * touch * wake;

    float eps = 0.0015;
    float baseHeight = calmHeight(p, t);
    float hx = calmHeight(p + vec2(eps, 0.0), t);
    float hy = calmHeight(p + vec2(0.0, eps), t);
    vec2 gradient = vec2((hx - baseHeight) / eps, (hy - baseHeight) / eps);
    vec2 radial = delta / max(distanceToTouch, 0.0001);
    float rippleSlope = 0.008 * energy
      * (77.0 * cos(distanceToTouch * 77.0 - t * (7.0 + min(speed * 12.0, 12.0))) - 4.0 * ripple);
    float cupSlope = 0.018 * energy * 8.5 * cup;
    float wakeSlope = 0.0035 * touch
      * (35.0 * cos(distanceToTouch * 35.0 - t * 4.6) - 2.25 * wake);
    gradient -= radial * (rippleSlope + cupSlope + wakeSlope);

    vec3 normal = normalize(vec3(-gradient * 2.6, 1.0));
    vec3 view = vec3(0.0, 0.0, 1.0);
    vec3 keyLight = normalize(vec3(-0.38, 0.52, 0.76));
    vec3 rimLight = normalize(vec3(0.42, 0.28, 0.86));
    float key = pow(max(dot(normal, keyLight), 0.0), 38.0);
    float broad = pow(max(dot(normal, keyLight), 0.0), 9.0);
    float rim = pow(1.0 - max(dot(normal, view), 0.0), 3.5);
    float glint = pow(max(dot(normal, rimLight), 0.0), 52.0);
    float reflected = fbm(p * 7.0 + vec2(t * 0.05, -t * 0.08));
    float caustic = pow(max(0.0, sin(p.x * 14.0 + reflected * 6.0 + t * 0.17)
                                * sin(p.y * 15.0 - p.x * 5.0 - t * 0.2)), 9.0);

    vec3 deep = vec3(0.09, 0.012, 0.027);
    vec3 wine = vec3(0.22, 0.025, 0.035);
    vec3 water = mix(deep, wine, 0.35 + 0.32 * reflected);
    water += vec3(0.8, 0.32, 0.18) * (key * 0.56 + glint * 0.32);
    water += vec3(0.42, 0.11, 0.055) * (broad * 0.24 + caustic * 0.13);
    water += vec3(0.36, 0.23, 0.12) * rim * 0.16;

    float contactMeniscus = exp(-abs(distanceToTouch - 0.024) * 250.0) * touch * exp(-distanceToTouch * 14.0);
    water += vec3(0.8, 0.43, 0.24) * contactMeniscus * 0.14;

    // The translucent base preserves the portfolio's red identity; directional glints carry the water.
    float alpha = 0.22 + broad * 0.13 + key * 0.48 + glint * 0.22 + caustic * 0.08 + rim * 0.06;
    gl_FragColor = vec4(water, clamp(alpha, 0.0, 0.68));
  }
`;

function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(message || "Could not compile the water surface shader.");
  }
  return shader;
}

function createProgram(gl) {
  const program = gl.createProgram();
  gl.attachShader(program, createShader(gl, gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, createShader(gl, gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || "Could not link the water surface shader.");
  }
  return program;
}

export default function WaterSurface() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const surface = canvas?.parentElement;
    const gl = canvas?.getContext("webgl", {
      alpha: true,
      antialias: false,
      powerPreference: "low-power",
      premultipliedAlpha: false,
    });
    if (!canvas || !surface || !gl) {
      canvas?.classList.add("water-surface--fallback");
      return undefined;
    }

    let program;
    try {
      program = createProgram(gl);
    } catch {
      canvas.classList.add("water-surface--fallback");
      return undefined;
    }

    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1, 1, -1, -1, 1,
      -1, 1, 1, -1, 1, 1,
    ]), gl.STATIC_DRAW);

    const position = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    const uniforms = {
      resolution: gl.getUniformLocation(program, "resolution"),
      pointer: gl.getUniformLocation(program, "pointer"),
      velocity: gl.getUniformLocation(program, "velocity"),
      time: gl.getUniformLocation(program, "time"),
      touch: gl.getUniformLocation(program, "touch"),
    };

    let width = 1;
    let height = 1;
    let pixelRatio = 1;
    let frame = 0;
    let previousFrame = performance.now();
    let lastPointerTime = previousFrame;
    let target = { x: -2, y: -2 };
    let pointer = { x: -2, y: -2 };
    let velocity = { x: 0, y: 0 };
    let previousPointer = null;
    let touch = 0;
    let time = 0;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const rect = surface.getBoundingClientRect();
      pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, Math.round(rect.width * pixelRatio));
      height = Math.max(1, Math.round(rect.height * pixelRatio));
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
      gl.uniform2f(uniforms.resolution, width, height);
    };

    const move = (event) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = (event.clientX - rect.left) / rect.width;
      const y = 1 - (event.clientY - rect.top) / rect.height;
      const now = performance.now();
      const seconds = Math.max((now - lastPointerTime) / 1000, 0.008);
      velocity = previousPointer
        ? { x: (x - previousPointer.x) / seconds, y: (y - previousPointer.y) / seconds }
        : { x: 0, y: 0 };
      const speed = Math.hypot(velocity.x, velocity.y);
      const maxSpeed = 2.2;
      if (speed > maxSpeed) {
        velocity.x *= maxSpeed / speed;
        velocity.y *= maxSpeed / speed;
      }
      target = { x, y };
      previousPointer = target;
      lastPointerTime = now;
      touch = Math.max(touch, event.pointerType === "touch" ? 1.15 : 0.82);
    };

    const leave = () => { target = { x: -2, y: -2 }; };
    const onVisibility = () => { previousFrame = performance.now(); };
    surface.addEventListener("pointermove", move, { passive: true });
    surface.addEventListener("pointerdown", move, { passive: true });
    surface.addEventListener("pointerleave", leave, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    const observer = new ResizeObserver(resize);
    observer.observe(surface);
    resize();
    gl.clearColor(0, 0, 0, 0);

    const render = (now) => {
      const delta = Math.min((now - previousFrame) / 1000, 0.05);
      previousFrame = now;
      if (!reducedMotion) time += delta;
      const ease = 1 - Math.exp(-delta * 9);
      pointer.x += (target.x - pointer.x) * ease;
      pointer.y += (target.y - pointer.y) * ease;
      velocity.x *= Math.exp(-delta * 3.6);
      velocity.y *= Math.exp(-delta * 3.6);
      touch *= Math.exp(-delta * 1.15);

      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uniforms.pointer, pointer.x, pointer.y);
      gl.uniform2f(uniforms.velocity, velocity.x, velocity.y);
      gl.uniform1f(uniforms.time, time);
      gl.uniform1f(uniforms.touch, touch);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      frame = window.requestAnimationFrame(render);
    };
    frame = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      surface.removeEventListener("pointermove", move);
      surface.removeEventListener("pointerdown", move);
      surface.removeEventListener("pointerleave", leave);
      document.removeEventListener("visibilitychange", onVisibility);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, []);

  return <canvas ref={canvasRef} className="water-surface" aria-hidden="true" />;
}
