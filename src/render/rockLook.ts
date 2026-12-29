/**
 * The drawn rock styles (rockStyle.ts, #456), with rifts to match (riftLook.ts):
 * detail finer than a dot, so there is something on screen that says how small a
 * dot is. The floor is the plain background's. The detail sits in a tiling texture with mipmaps, so it fades out by
 * itself as the view widens.
 *
 * The shader is the game's own background with lines added at a few anchors.
 * Rock is only ever drawn a little inside its true outline, never outside it.
 */
import type { Renderer } from './renderer';
import { BURN, RAGGED, RIFT_HELPERS, RIM } from './riftLook';
import type { RiftStyle, RockStyle } from './rockStyle';
import { BG_FS } from './shaders';

/** texels across the detail tile, and the map units it covers */
const TILE = 512, TILE_U = 64;

/** a cheap repeatable random in [0, 1) for a cell of the tile */
function rnd(x: number, y: number, k: number): number {
  let h = Math.imul(x + 1, 0x27d4eb2d) ^ Math.imul(y + 1, 0x165667b1) ^ Math.imul(k + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

const wrap = (v: number, n: number) => ((v % n) + n) % n;

/** Smooth noise that repeats every `n` cells; u, v in cells. */
function noise(u: number, v: number, n: number, k: number): number {
  const x = Math.floor(u), y = Math.floor(v);
  let fx = u - x, fy = v - y;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const at = (i: number, j: number) => rnd(wrap(x + i, n), wrap(y + j, n), k);
  return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
}

/** Nearest and second nearest cell point at (u, v), on a grid that repeats every `n` cells. */
function cells(u: number, v: number, n: number, k: number, out: { d1: number; d2: number; x: number; y: number }): void {
  const cx = Math.floor(u), cy = Math.floor(v);
  out.d1 = out.d2 = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const x = wrap(cx + i, n), y = wrap(cy + j, n);
    const d = Math.hypot(cx + i + rnd(x, y, k) - u, cy + j + rnd(x, y, k + 1) - v);
    if (d < out.d1) {
      out.d2 = out.d1;
      out.d1 = d;
      out.x = x;
      out.y = y;
    } else if (d < out.d2) out.d2 = d;
  }
}

/**
 * One row of the detail tile, RGBA: small facets (128: flat), cracks (0: none), big
 * facets (128: flat) and fine grain (128: even).
 */
function detailRow(data: Uint8Array, y: number): void {
  const c = { d1: 0, d2: 0, x: 0, y: 0 };
  const CHIPS = 22, CRACKS = 5, FACETS = 9;
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  /** each cell its own tone, with a dark seam round it */
  const facet = (k: number) => byte(134 + 150 * (rnd(c.x, c.y, k) - 0.5) - 80 * Math.max(0, 1 - (c.d2 - c.d1) / 0.09));
  for (let x = 0; x < TILE; x++) {
    const u = x / TILE, v = y / TILE, o = (y * TILE + x) * 4;
    const bx = (noise(u * 16, v * 16, 16, 20) - 0.5) * 0.35, by = (noise(u * 16, v * 16, 16, 21) - 0.5) * 0.35;
    cells(u * CHIPS + bx, v * CHIPS + by, CHIPS, 1, c);
    data[o] = facet(5);
    // Cracks: the edges of big bent cells, only here and there.
    cells(u * CRACKS + bx, v * CRACKS + by, CRACKS, 7, c);
    const open = Math.max(0, Math.min(1, (noise(u * 6, v * 6, 6, 22) - 0.42) * 4));
    data[o + 1] = byte(255 * Math.max(0, 1 - (c.d2 - c.d1) / 0.08) * open);
    cells(u * FACETS + bx, v * FACETS + by, FACETS, 9, c);
    data[o + 2] = facet(11);
    data[o + 3] = byte(128 + 150 * (noise(u * 128, v * 128, 128, 30) - 0.5) + 60 * (noise(u * 32, v * 32, 32, 31) - 0.5));
  }
}

/** The whole tile at once, for tests. */
export function detailTile(): Uint8Array {
  const data = new Uint8Array(TILE * TILE * 4);
  for (let y = 0; y < TILE; y++) detailRow(data, y);
  return data;
}

/** Where the lines go in, each once in BG_FS (a test checks they are still there). */
export const ANCHORS = {
  helpers: 'void main(){',
  outline: '    float neb = ',
  rift: '    float rin = ',
  burn: '    col = mix(col, col * 0.45 + shield, rin);',
  rim: '    col += vec3(1.0, 0.30, 0.24) * exp',
  rock: '    col = mix(col, rock, win);',
  edge: '    col += vec3(0.28, 0.40, 0.72) * exp',
} as const;

const HELPERS = `uniform float u_dpr;
uniform sampler2D u_detail;
// The tile at two sizes, turned against each other so its repeat doesn't show.
vec4 fine(vec2 w){ return texture(u_detail, w / ${TILE_U}.0); }
vec4 wide(vec2 w){ return texture(u_detail, vec2(0.819 * w.x + 0.574 * w.y, -0.574 * w.x + 0.819 * w.y) / 125.0); }
`;

/** What rock and rifts both read: the detail tile at this point, and how close in the view is. */
const DETAIL = `    vec4 dt = fine(w), dw = wide(w);
    // no detail left at this zoom: 0 far out, 1 close in
    float near = 1.0 - smoothstep(0.45, 1.6, px * u_dpr);
`;

/** Rock crumbles a little inside its true outline, so its edge isn't a clean curve. */
const CRUMBLE = `    wd += (vnoise(w * 0.16) * 1.6 + vnoise(w * 0.45) * 1.2 * near) * (1.0 - smoothstep(4.0, 9.0, abs(wd)));
`;

/** Which way the rock faces, against a light from the top left of the screen, whatever the turn. */
const LIT = `    vec2 e = u_texel.xy * 5.0, at = w * u_texel.xy + u_texel.zw;
    vec2 slope = vec2(texture(u_ter, at + vec2(e.x, 0.0)).r - texture(u_ter, at - vec2(e.x, 0.0)).r,
                      texture(u_ter, at + vec2(0.0, e.y)).r - texture(u_ter, at - vec2(0.0, e.y)).r);
    vec2 lit = vec2(-0.707 * u_rot.x - 0.707 * u_rot.y, 0.707 * u_rot.y - 0.707 * u_rot.x);
    float face = clamp(dot(slope * 6.4, lit), -1.0, 1.0);
`;

/** Facets: lit from one side, so it stands up; broken into facets, with grain. */
const FACETS = `${LIT}    float broken = (dt.b - 0.5) * 0.65 * near + (dw.b - 0.5) * 1.1;
    float bank = smoothstep(-22.0, -1.0, wd);
    vec3 stone = vec3(0.074, 0.084, 0.118) + vec3(0.135, 0.156, 0.210) * (0.70 * face * bank + broken * 0.95 + 0.12 * bank);
    stone *= 1.0 + (dt.a - 0.5) * 0.7 * near;
    stone *= 1.0 - 0.5 * dt.g * near;
    rock = max(stone, vec3(0.006, 0.007, 0.012));
`;

/**
 * Ledges, one above the other toward the middle, each with a lit or a shaded
 * lip. The wall distance stops 24 px in, so past the last ledge a big rock's
 * top would be one flat plateau: there, noise raises terraces and sinks
 * hollows, with the same lips.
 */
const LEDGES = `${LIT}    float up = -wd + (vnoise(w * 0.05) - 0.5) * 8.0 + (dw.b - 0.5) * 3.0 + (dt.b - 0.5) * 2.5 * near;
    float level = 0.0, lip = 0.0;
    for (int k = 0; k < 3; k++) {
      float to = up - (3.5 + 6.5 * float(k));
      level += smoothstep(-px, px, to);
      // the riser: just outside the ledge's edge
      lip = max(lip, smoothstep(-2.6 - px, -px, to) * (1.0 - smoothstep(-px, px, to)));
    }
    vec3 stone = vec3(0.040, 0.047, 0.072) + vec3(0.030, 0.035, 0.047) * level;
    stone += vec3(0.20, 0.23, 0.31) * max(face, 0.0) * lip;
    stone *= 1.0 - 0.75 * max(0.25 - face, 0.0) * lip;
    float hill = vnoise(w * 0.019 + 31.0) * 0.62 + vnoise(w * 0.047) * 0.30 + (dw.b - 0.5) * 0.06;
    // its slope on the screen, where the light comes from the top left
    vec2 fall = vec2(dFdx(hill), dFdy(hill));
    float steep = max(length(fall), 1e-5);
    float sun = dot(fall / steep, vec2(0.707, -0.707));
    float top = smoothstep(17.0, 23.0, -wd), tier = 0.0, brow = 0.0;
    for (int k = 0; k < 4; k++) {
      // how far (px) inside this terrace's edge
      float to = (hill - (0.27 + 0.13 * float(k))) / steep * px;
      tier += smoothstep(-px, px, to);
      brow = max(brow, smoothstep(-2.4 - px, -px, to) * (1.0 - smoothstep(-px, px, to)));
    }
    stone *= 1.0 + top * (tier - 2.6) * 0.14;
    stone += top * brow * vec3(0.10, 0.116, 0.155) * max(sun, 0.0);
    stone *= 1.0 - top * brow * 0.6 * max(0.2 - sun, 0.0);
    stone *= 1.0 - top * 0.18 * dt.g * near;
    stone *= 1.0 + (dw.b - 0.5) * 0.30 + ((dt.r - 0.5) * 0.22 + (dt.a - 0.5) * 0.45) * near;
    rock = max(stone, vec3(0.006, 0.007, 0.012));
`;

/** The neon rim, dimmed close in, where it makes rock one more icon. Far out it stays, or small rocks would be lost. */
const EDGE = `    float rim = mix(0.8, 0.42, near);
`;

/** The background's shader with a rock style's lines in it, and a rift style's. */
export function rockShader(rock: RockStyle, rift: RiftStyle): string {
  const put = (src: string, at: string, code: string): string => {
    if (src.split(at).length !== 2) throw new Error(`rock style: BG_FS has no single "${at.trim()}"`);
    return src.replace(at, () => code + at);
  };
  const lava = rift === 'lava', drawn = rock !== 'plain';
  let fs = put(BG_FS, ANCHORS.helpers, HELPERS + (lava ? RIFT_HELPERS : ''));
  fs = put(fs, ANCHORS.outline, DETAIL + (drawn ? CRUMBLE : ''));
  if (lava) {
    fs = put(fs, ANCHORS.rift, RAGGED);
    fs = put(fs, ANCHORS.burn, BURN);
    fs = put(fs, ANCHORS.rim, '').replace(ANCHORS.rim, RIM);
  }
  if (!drawn) return fs;
  fs = put(fs, ANCHORS.rock, rock === 'facets' ? FACETS : LEDGES);
  return put(fs, ANCHORS.edge, EDGE).replace(ANCHORS.edge, '    col += rim * vec3(0.28, 0.40, 0.72) * exp');
}

/**
 * The styles' backgrounds, each one's program made the first time it's on.
 * The detail tile takes a fifth of a second on a fast computer, so it is made
 * a few rows at a time, between frames.
 */
export async function makeRock(r: Renderer): Promise<Rock> {
  const data = new Uint8Array(TILE * TILE * 4);
  for (let y = 0; y < TILE; ) {
    for (const end = performance.now() + 5; y < TILE && performance.now() < end; y++) detailRow(data, y);
    await new Promise((go) => setTimeout(go));
  }
  return new Rock(r, data);
}

export class Rock {
  private readonly plain: Renderer['bg'];
  private readonly made = new Map<string, Renderer['bg']>();

  constructor(private readonly r: Renderer, tile: Uint8Array) {
    const gl = r.gl;
    this.plain = r.bg;
    // Unit 1 is nobody else's (the game binds only 0), so binding once is enough.
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, TILE, TILE, 0, gl.RGBA, gl.UNSIGNED_BYTE, tile);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.activeTexture(gl.TEXTURE0);
  }

  show(rock: RockStyle, rift: RiftStyle): void {
    if (rock === 'plain' && rift === 'classic') {
      this.r.bg = this.plain;
      return;
    }
    const key = `${rock} ${rift}`;
    let bg = this.made.get(key);
    if (!bg) {
      const gl = this.r.gl;
      bg = this.r.makeBg(rockShader(rock, rift));
      gl.useProgram(bg.prog);
      gl.uniform1i(gl.getUniformLocation(bg.prog, 'u_detail'), 1);
      this.made.set(key, bg);
    }
    this.r.bg = bg;
  }
}
