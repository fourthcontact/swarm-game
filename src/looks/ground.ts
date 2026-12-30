/**
 * The game's own ground shader with a look's lines in it (#456), so light, stains
 * and haze cost one pass, not a chain of them. Same trick as rockLook.ts.
 */
import type { Renderer } from '../render/renderer';
import { rockShader } from '../render/rockLook';
import { riftStyle, rockStyle } from '../render/rockStyle';
import type { Camera } from '../render/camera';
import { heightOf } from './kit';

export interface Patch {
  /** uniforms and helpers */
  head: string;
  /** sets `base`, the bare floor; `inside` is 1 on the map */
  floor?: string;
  /** the grid lines' strength */
  grid?: string;
  /** nebula in place of the game's: sees `neb`, `n1`, `n2` */
  nebula?: string;
  /** after everything on the map, before the screen: sees col, w, px, db, inside, and g_wd, g_rock, g_face, g_rift (1 in a rift, fading just outside), g_neb */
  end: string;
  /** lines of the game's own to change */
  swaps?: [string, string][];
  /** keep the glowing map border */
  border?: boolean;
}

const COMMON = `
uniform float u_high, u_css;
float g_wd = 40.0, g_rock = 0.0, g_face = 0.0, g_rift = 0.0, g_neb = 0.0;
`;

export function groundShader(p: Patch): string {
  let fs = rockShader(rockStyle(), riftStyle());
  const swap = (from: string, to: string) => {
    if (fs.split(from).length !== 2) throw new Error(`look: the ground shader has no single "${from}"`);
    fs = fs.replace(from, () => to);
  };
  swap('void main(){', COMMON + p.head + 'void main(){');
  if (p.floor) swap('vec3 base = mix(vec3(0.010, 0.010, 0.022), vec3(0.030, 0.034, 0.068), inside);', 'vec3 base; ' + p.floor);
  if (p.grid) swap('vec3 col = base + vec3(0.05, 0.07, 0.13)', `vec3 col = base + (${p.grid}) * vec3(0.05, 0.07, 0.13)`);
  if (p.nebula) {
    swap('col += vec3(0.15, 0.07, 0.28) * neb * (0.35 + 0.5 * n1 + 0.3 * n2);', p.nebula);
    swap('col += vec3(0.30, 0.20, 0.55) * neb * smoothstep(0.82, 0.95, n2) * 0.25;', '');
  }
  swap('    col = mix(col, rock, win);', `    col = mix(col, rock, win); g_wd = wd; g_rock = win; g_neb = neb; g_rift = max(rin, 0.75 * exp(-max(rd, 0.0) / 5.0)) * (1.0 - win);${fs.includes('float face') ? ' g_face = face;' : ''}`);
  if (!p.border) swap('col += vec3(0.18, 0.26, 0.5) * edge * 0.6;', '');
  for (const [from, to] of p.swaps ?? []) swap(from, to);
  swap('  col *= 1.0 - dot(uv, uv) * 0.7;', p.end);
  return fs;
}

export class Ground {
  private readonly bg: Renderer['bg'];
  private readonly at = new Map<string, WebGLUniformLocation | null>();

  constructor(private readonly r: Renderer, p: Patch) {
    this.bg = r.makeBg(groundShader(p));
    r.gl.useProgram(this.bg.prog);
    r.gl.uniform1i(this.loc('u_detail'), 1);
  }

  private loc(n: string): WebGLUniformLocation | null {
    let l = this.at.get(n);
    if (l === undefined) this.at.set(n, (l = this.r.gl.getUniformLocation(this.bg.prog, n)));
    return l;
  }

  /** Draw `frame` with this ground. Textures go on units 2 up. */
  with(cam: Camera, tex: Record<string, WebGLTexture>, nums: Record<string, number | readonly number[]>, frame: () => void): void {
    const gl = this.r.gl, was = this.r.bg;
    gl.useProgram(this.bg.prog);
    let unit = 2;
    for (const n in tex) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex[n]);
      gl.uniform1i(this.loc(n), unit++);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(this.loc('u_high'), heightOf(cam, this.r.dpr));
    gl.uniform1f(this.loc('u_css'), cam.zoom / this.r.dpr);
    for (const n in nums) {
      const v = nums[n];
      if (typeof v === 'number') gl.uniform1f(this.loc(n), v);
      else if (v.length === 2) gl.uniform2f(this.loc(n), v[0], v[1]);
      else if (v.length === 3) gl.uniform3f(this.loc(n), v[0], v[1], v[2]);
      else gl.uniform4f(this.loc(n), v[0], v[1], v[2], v[3]);
    }
    // (a rock style that finishes loading would put its own back: take it for this frame only)
    this.r.bg = this.bg;
    try {
      frame();
    } finally {
      if (this.r.bg === this.bg) this.r.bg = was;
    }
  }

  free(): void {
    this.r.gl.deleteProgram(this.bg.prog);
  }
}

/** A small picture of the whole map, worked out on the CPU and uploaded now and then. */
export class MapTex {
  readonly tex: WebGLTexture;
  private w = 0;
  private h = 0;
  constructor(private readonly gl: WebGL2RenderingContext, private readonly smooth = true) {
    this.tex = gl.createTexture()!;
  }

  put(data: Uint8Array, w: number, h: number): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (w === this.w && h === this.h) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
    else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      const f = this.smooth ? gl.LINEAR : gl.NEAREST;
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, f);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      this.w = w;
      this.h = h;
    }
  }

  /** `n` rows from row `y` on, of a picture that is up already. */
  rows(data: Uint8Array, y: number, n: number): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, this.w, n, gl.RGBA, gl.UNSIGNED_BYTE, data, y * this.w * 4);
  }

  free(): void {
    this.gl.deleteTexture(this.tex);
  }
}
