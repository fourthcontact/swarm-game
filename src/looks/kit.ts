/**
 * WebGL pieces the prototype looks share (#456): blended whole-screen quads and
 * instanced marks. No off-screen targets, so phones keep drawing straight to the
 * screen. A look slips its own
 * layers between the renderer's passes with `Layers`, so renderer.ts stays as it is.
 */
import type { Camera } from '../render/camera';
import type { Renderer } from '../render/renderer';

type GL = WebGL2RenderingContext;

export function makeProgram(gl: GL, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('look shader: ' + gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('look link: ' + gl.getProgramInfoLog(p));
  return p;
}

const SCREEN_VS = `#version 300 es
layout(location=0) in vec2 a_q;
out vec2 v_uv;
void main(){ v_uv = a_q * 0.5 + 0.5; gl_Position = vec4(a_q, 0., 1.); }`;

/** What every whole-screen pass can use: the view, the map, and world position from the pixel, as the background works it out. */
export const SCREEN_HEAD = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform vec2 u_res;   // device px
uniform vec3 u_view;  // cx, cy, map units per device px
uniform vec2 u_rot;
uniform vec2 u_map;
uniform float u_time;
uniform float u_high; // 0 on the ground .. 1 the whole map
uniform float u_css;  // CSS px per map unit
vec2 toWorld(vec2 uv){
  vec2 so = (uv - 0.5) * u_res * vec2(1., -1.) * u_view.z;
  return u_view.xy + vec2(u_rot.x * so.x + u_rot.y * so.y, -u_rot.y * so.x + u_rot.x * so.y);
}
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p){ return vnoise(p) * .5 + vnoise(p * 2.03 + 17.) * .25 + vnoise(p * 4.1 + 5.) * .125 + vnoise(p * 8.3) * .0625; }
`;

/** 0 on the ground (5 CSS px a unit and closer) .. 1 with the whole map in view. */
export function heightOf(cam: Camera, dpr: number): number {
  const near = Math.log(5 * dpr), far = Math.log(cam.fitZoom * 1.05), z = Math.log(cam.zoom);
  return Math.max(0, Math.min(1, (near - z) / Math.max(0.1, near - far)));
}

export class Screen {
  private readonly vao: WebGLVertexArrayObject;
  constructor(private readonly r: Renderer) {
    const gl = r.gl;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, r['quad']);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  make(fs: string): Pass {
    return new Pass(this.r, this.vao, makeProgram(this.r.gl, SCREEN_VS, fs));
  }
}

export class Pass {
  private readonly at = new Map<string, WebGLUniformLocation | null>();
  constructor(private readonly r: Renderer, private readonly vao: WebGLVertexArrayObject, readonly prog: WebGLProgram) {}

  loc(n: string): WebGLUniformLocation | null {
    let l = this.at.get(n);
    if (l === undefined) this.at.set(n, (l = this.r.gl.getUniformLocation(this.prog, n)));
    return l;
  }

  /** Draw over the bound target. Textures go on units 2 up: 0 and 1 are the game's. */
  draw(cam: Camera, time: number, w: number, h: number, tex: Record<string, WebGLTexture> = {}, nums: Record<string, number | readonly number[] | Float32Array> = {}): void {
    const gl = this.r.gl, k = this.r.width / w;
    gl.useProgram(this.prog);
    gl.uniform2f(this.loc('u_res'), w, h);
    const u = cam.uniform(this.r['camU']);
    gl.uniform3f(this.loc('u_view'), u[0], u[1], k / cam.zoom);
    gl.uniform2fv(this.loc('u_rot'), cam.rot(this.r['rotU']));
    gl.uniform2f(this.loc('u_map'), cam.mapW, cam.mapH);
    gl.uniform1f(this.loc('u_time'), time);
    gl.uniform1f(this.loc('u_high'), heightOf(cam, this.r.dpr));
    gl.uniform1f(this.loc('u_css'), cam.zoom / this.r.dpr);
    let unit = 2;
    for (const n in tex) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex[n]);
      gl.uniform1i(this.loc(n), unit++);
    }
    gl.activeTexture(gl.TEXTURE0);
    for (const n in nums) {
      const v = nums[n], l = this.loc(n);
      if (typeof v === 'number') gl.uniform1f(l, v);
      else if (v.length === 2) gl.uniform2fv(l, v as Float32Array);
      else if (v.length === 3) gl.uniform3fv(l, v as Float32Array);
      else gl.uniform4fv(l, v as Float32Array);
    }
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

const STAMP_VS = `#version 300 es
layout(location=0) in vec2 a_q;
layout(location=1) in vec4 a_i;  // x, y, half length, half width
layout(location=2) in vec2 a_s;  // shape, angle
layout(location=3) in vec4 a_c;
uniform vec4 u_cam;   // centre, scale to clip
uniform vec2 u_rot;
out vec2 v_p; out vec4 v_c; flat out float v_s;
void main(){
  float c = cos(a_s.y), s = sin(a_s.y);
  vec2 l = a_q * a_i.zw, d = a_i.xy + vec2(c * l.x - s * l.y, s * l.x + c * l.y) - u_cam.xy;
  v_p = a_q; v_c = a_c; v_s = a_s.x;
  gl_Position = vec4(vec2(u_rot.x * d.x - u_rot.y * d.y, u_rot.y * d.x + u_rot.x * d.y) * u_cam.zw, 0., 1.);
}`;

/** shape 0: soft blob; 1: crisp bar; 2: crisp disc; 3: ring; 4: tight glow. Premultiplied, `u_add` 1 leaves alpha out. */
const STAMP_FS = `#version 300 es
precision mediump float;
in vec2 v_p; in vec4 v_c; flat in float v_s;
uniform float u_add;
out vec4 o;
void main(){
  float L = length(v_p), a;
  if (v_s < .5) { a = max(0., 1. - L); a *= a * (3. - 2. * a); }
  else if (v_s < 1.5) { vec2 e = 1. - abs(v_p); a = smoothstep(0., .35, min(e.x, e.y)); }
  else if (v_s < 2.5) a = 1. - smoothstep(.8, 1., L);
  else if (v_s < 3.5) a = 1. - smoothstep(.0, .12, abs(L - .86));
  else { a = max(0., 1. - L); a = a * a * a; }
  a *= v_c.a;
  o = vec4(v_c.rgb * a, a * (1. - u_add));
}`;

/** Instanced marks in map units. */
export class Stamps {
  private readonly prog: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  private f = new Float32Array(7 * 1024);
  private u8 = new Uint8Array(this.f.buffer);
  n = 0;

  constructor(private readonly r: Renderer) {
    const gl = r.gl;
    this.prog = makeProgram(gl, STAMP_VS, STAMP_FS);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, r['quad']);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    ([[4, gl.FLOAT, false, 0], [2, gl.FLOAT, false, 16], [4, gl.UNSIGNED_BYTE, true, 24]] as const).forEach(([n, t, norm, off], i) => {
      gl.enableVertexAttribArray(i + 1);
      gl.vertexAttribPointer(i + 1, n, t, norm, 28, off);
      gl.vertexAttribDivisor(i + 1, 1);
    });
    gl.bindVertexArray(null);
  }

  add(x: number, y: number, len: number, wid: number, shape: number, angle: number, c: readonly number[], a: number): void {
    if ((this.n + 1) * 7 > this.f.length) {
      const old = this.f;
      this.f = new Float32Array(old.length * 2);
      this.f.set(old);
      this.u8 = new Uint8Array(this.f.buffer);
    }
    const i = this.n++ * 7, b = i * 4 + 24;
    this.f[i] = x;
    this.f[i + 1] = y;
    this.f[i + 2] = len;
    this.f[i + 3] = wid;
    this.f[i + 4] = shape;
    this.f[i + 5] = angle;
    this.u8[b] = c[0];
    this.u8[b + 1] = c[1];
    this.u8[b + 2] = c[2];
    this.u8[b + 3] = Math.max(0, Math.min(255, a * 255));
  }

  private flush(cam: ArrayLike<number>, rot: ArrayLike<number>, add: boolean, light = false): void {
    if (!this.n) return;
    const gl = this.r.gl;
    gl.useProgram(this.prog);
    gl.uniform4f(gl.getUniformLocation(this.prog, 'u_cam'), cam[0], cam[1], cam[2], cam[3]);
    gl.uniform2f(gl.getUniformLocation(this.prog, 'u_rot'), rot[0], rot[1]);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'u_add'), add ? 1 : 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(light ? gl.DST_COLOR : gl.ONE, light ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.f, gl.STREAM_DRAW, 0, this.n * 7);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n);
    this.n = 0;
  }

  /** Onto the bound target, as the camera sees it. `light`: brightens what is there by its own color, up to twice. */
  toView(cam: Camera, add = false, light = false): void {
    this.flush(cam.uniform(this.r['camU']), cam.rot(this.r['rotU']), add || light, light);
  }
}

type Named = 'shapes' | 'beams' | 'streaks' | 'units' | 'overlay';

/** The renderer's frame with a look's layers between its passes. */
export function drawLayered(r: Renderer, base: () => void, before: Partial<Record<Named, () => void>>): void {
  const gl = r.gl;
  const name = new Map<unknown, Named>([[r['shapePass'], 'shapes'], [r['beamPass'], 'beams'], [r['streakPass'], 'streaks'], [r['unitPass'], 'units'], [r['overlayPass'], 'overlay']]);
  const own = r as unknown as { drawPass?: (...a: unknown[]) => void };
  const pass = r['drawPass'].bind(r) as (...a: unknown[]) => void;
  own.drawPass = (p, ...rest) => {
    const n = name.get(p), add = n && before[n];
    if (add) {
      add();
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    pass(p, ...rest);
  };
  try {
    base();
  } finally {
    delete own.drawPass;
  }
}
