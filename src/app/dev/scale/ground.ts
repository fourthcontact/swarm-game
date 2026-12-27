/**
 * The Ground trial (`?scale`, #456): ground and rock with detail finer than a
 * dot, so there is something on screen that says how small a dot is. It sits in
 * a tiling texture with mipmaps, so it fades out by itself as the view widens:
 * zooming in shows more, and from far out only broad tones are left.
 *
 * The shader is the game's own background with lines added at a few anchors, so
 * nebula and the map edge stay the same. Rock is only ever drawn a little inside
 * its true outline, never outside it.
 */
import type { Renderer } from '../../../render/renderer';
import { BG_FS } from '../../../render/shaders';
import type { World } from '../../../sim/world';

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
 * The detail tile, RGBA: gravel lit from the top left (128: bare), cracks
 * (0: none), rock facets (128: flat) and fine grain (128: even).
 */
export function detailTile(): Uint8Array {
  const data = new Uint8Array(TILE * TILE * 4);
  const c = { d1: 0, d2: 0, x: 0, y: 0 };
  const GRAVEL = 26, CRACKS = 5, FACETS = 9;
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const u = x / TILE, v = y / TILE, o = (y * TILE + x) * 4;
    // Gravel: a third of the cells hold a stone, lit on one side.
    cells(u * GRAVEL, v * GRAVEL, GRAVEL, 1, c);
    const size = rnd(c.x, c.y, 5) < 0.36 ? 0.12 + 0.18 * rnd(c.x, c.y, 6) : 0;
    let g = 0;
    if (c.d1 < size) {
      const px = c.x + rnd(c.x, c.y, 1) - u * GRAVEL, py = c.y + rnd(c.x, c.y, 2) - v * GRAVEL;
      // (a stone over the tile's seam: its offset wraps too)
      const ox = px - Math.round(px / GRAVEL) * GRAVEL, oy = py - Math.round(py / GRAVEL) * GRAVEL;
      g = 0.35 + ((ox + oy) / size) * 0.55;
    }
    data[o] = byte(128 + 120 * g);
    // Cracks: the edges of big bent cells, only here and there.
    const bx = (noise(u * 16, v * 16, 16, 20) - 0.5) * 0.35, by = (noise(u * 16, v * 16, 16, 21) - 0.5) * 0.35;
    cells(u * CRACKS + bx, v * CRACKS + by, CRACKS, 7, c);
    const open = Math.max(0, Math.min(1, (noise(u * 6, v * 6, 6, 22) - 0.42) * 4));
    data[o + 1] = byte(255 * Math.max(0, 1 - (c.d2 - c.d1) / 0.08) * open);
    // Facets: each cell of rock its own tone, with a dark seam round it.
    cells(u * FACETS + bx, v * FACETS + by, FACETS, 9, c);
    data[o + 2] = byte(128 + 150 * (rnd(c.x, c.y, 11) - 0.5) - 80 * Math.max(0, 1 - (c.d2 - c.d1) / 0.09));
    data[o + 3] = byte(128 + 150 * (noise(u * 128, v * 128, 128, 30) - 0.5) + 60 * (noise(u * 32, v * 32, 32, 31) - 0.5));
  }
  return data;
}

/** Where the lines go in, each once in BG_FS (a test checks they are still there). */
export const ANCHORS = {
  helpers: 'void main(){',
  floor: '  if (u_terOn > 0.5 && inside > 0.0) {',
  outline: '    float neb = ',
  rift: '    vec3 shield = ',
  field: '    // The rim itself: ',
  wall: '    float win = ',
  rock: '    col = mix(col, rock, win);',
  edge: '    col += vec3(0.28, 0.40, 0.72) * exp',
} as const;

const HELPERS = `uniform sampler2D u_detail;
uniform sampler2D u_yard;
uniform float u_yardOn;
// The tile at two sizes, turned against each other so its repeat doesn't show.
vec4 fine(vec2 w){ return texture(u_detail, w / ${TILE_U}.0); }
vec4 wide(vec2 w){ return texture(u_detail, vec2(0.819 * w.x + 0.574 * w.y, -0.574 * w.x + 0.819 * w.y) / 125.0); }
`;

/** Floor: stones, cracks and patches of tone; a trodden yard round each nest. */
const FLOOR = `  vec4 dt = fine(w), dw = wide(w);
  // no detail left at this zoom: 0 far out, 1 close in
  float near = 1.0 - smoothstep(0.45, 1.6, px * u_dpr);
  if (inside > 0.0) {
    float yard = u_yardOn * texture(u_yard, w * u_texel.xy + u_texel.zw).r;
    float patchy = vnoise(w * 0.013) * 0.6 + vnoise(w * 0.041 + 7.0) * 0.4;
    float stony = smoothstep(0.35, 0.7, patchy) * (1.0 - yard);
    vec3 tint = mix(vec3(0.60, 0.72, 1.0), vec3(1.0, 0.86, 0.84), smoothstep(0.3, 0.7, patchy));
    col += tint * (0.010 + 0.058 * patchy);
    col += tint * ((dw.a - 0.5) * 0.050 + (dw.b - 0.5) * 0.030);
    col += tint * ((dt.a - 0.5) * 0.085 + (dt.r - 0.5) * (0.10 + 0.24 * stony) * (1.0 - 0.8 * yard)) * near;
    col *= 1.0 - 0.65 * dt.g * near * (1.0 - yard);
    col *= 1.0 - 0.35 * dw.g * (1.0 - 0.7 * yard);
    // a yard: smoother and a little lighter, scuffed by feet
    col += vec3(0.034, 0.038, 0.056) * yard * (0.5 + dw.a);
  }
`;

/** Rock crumbles a little inside its true outline, so its edge isn't a clean curve. */
const OUTLINE = `    wd += (vnoise(w * 0.16) * 1.6 + vnoise(w * 0.45) * 1.2 * near) * (1.0 - smoothstep(4.0, 9.0, abs(wd)));
`;

/** Rift: the hexes split into smaller ones as you come close. */
const RIFT = `    vec2 hid2;
    float he2 = hexEdge(w / (HEX / 4.0), hid2);
    lattice = max(lattice, 0.55 * (1.0 - smoothstep(0.0, px * 1.2 / (HEX / 4.0) + 0.02, he2)) * smoothstep(HEX / 22.0, HEX / 48.0, px) * (0.35 + 0.65 * hash(hid2)));
`;

/** ...and the ground under it is broken into plates with heat in the cracks. */
const FIELD = `    float plate = (dw.b - 0.5) * 0.5 + (dt.b - 0.5) * 0.4 * near - 0.12;
    col = mix(col, max(col * (1.0 + plate), vec3(0.0)), rin);
    col += rin * vec3(1.0, 0.24, 0.12) * (dw.g * 0.10 + dt.g * 0.12 * near) * (0.6 + 0.4 * shimmer);
`;

/** Loose stones at the foot of the rock, thinning out within a few dots of it. */
const WALL = `    float foot = (1.0 - smoothstep(1.0, 7.0, wd)) * step(0.0, wd) * near;
    col += vec3(0.6, 0.7, 1.0) * ((fine(w * 0.5).r - 0.5) * 0.26 + (dt.r - 0.5) * 0.14) * foot;
`;

/** Rock: lit from one side, so it stands up; broken into facets, with grain. */
const ROCK = `    vec2 e = u_texel.xy * 5.0, at = w * u_texel.xy + u_texel.zw;
    vec2 slope = vec2(texture(u_ter, at + vec2(e.x, 0.0)).r - texture(u_ter, at - vec2(e.x, 0.0)).r,
                      texture(u_ter, at + vec2(0.0, e.y)).r - texture(u_ter, at - vec2(0.0, e.y)).r);
    // up and left on the screen, whatever the turn
    vec2 lit = vec2(-0.707 * u_rot.x - 0.707 * u_rot.y, 0.707 * u_rot.y - 0.707 * u_rot.x);
    float face = clamp(dot(slope * 6.4, lit), -1.0, 1.0);
    float broken = (dt.b - 0.5) * 0.65 * near + (dw.b - 0.5) * 1.1;
    float bank = smoothstep(-22.0, -1.0, wd);
    vec3 stone = vec3(0.074, 0.084, 0.118) + vec3(0.135, 0.156, 0.210) * (0.70 * face * bank + broken * 0.95 + 0.12 * bank);
    stone *= 1.0 + (dt.a - 0.5) * 0.7 * near;
    stone *= 1.0 - 0.5 * dt.g * near;
    rock = max(stone, vec3(0.006, 0.007, 0.012));
`;

/** The neon rim, dimmed close in, where it makes rock one more icon. Far out it stays, or small rocks would be lost. */
const EDGE = `    float rim = mix(0.8, 0.42, near);
`;

/** The background's shader with the trial's lines in it. */
export function groundShader(): string {
  const put = (src: string, at: string, code: string): string => {
    if (src.split(at).length !== 2) throw new Error(`scale trial: BG_FS has no single "${at.trim()}"`);
    return src.replace(at, () => code + at);
  };
  let fs = put(BG_FS, ANCHORS.helpers, `uniform float u_dpr;\n${HELPERS}`);
  fs = put(fs, ANCHORS.floor, FLOOR);
  fs = put(fs, ANCHORS.outline, OUTLINE);
  fs = put(fs, ANCHORS.rift, RIFT);
  fs = put(fs, ANCHORS.field, FIELD);
  fs = put(fs, ANCHORS.wall, WALL);
  fs = put(fs, ANCHORS.rock, ROCK);
  return put(fs, ANCHORS.edge, EDGE).replace(ANCHORS.edge, '    col += rim * vec3(0.28, 0.40, 0.72) * exp');
}

/** The yards, one byte a texel on the terrain texture's own grid (so u_texel fits both). */
export function yardMap(w: World, tw: number, th: number, scale: number): Uint8Array {
  const out = new Uint8Array(tw * th);
  for (const n of w.nests) {
    // inside the capture edge: past it, a yard would look like a second zone
    const R = n.r - 1;
    for (let y = Math.max(0, Math.floor((n.y - R) / scale)); y <= Math.min(th - 1, (n.y + R) / scale); y++) {
      for (let x = Math.max(0, Math.floor((n.x - R) / scale)); x <= Math.min(tw - 1, (n.x + R) / scale); x++) {
        // a ragged edge, so it reads as trodden ground and not as a zone
        const a = Math.atan2(y * scale - n.y, x * scale - n.x);
        const rag = 1.5 * Math.sin(a * 5 + n.id) + Math.sin(a * 9 - n.id * 2) - 2;
        const t = Math.max(0, Math.min(1, (R + rag - Math.hypot(x * scale - n.x, y * scale - n.y)) / 12));
        out[y * tw + x] = Math.max(out[y * tw + x], Math.round(255 * t * t * (3 - 2 * t)));
      }
    }
  }
  return out;
}

/** The trial's background: its program, made once, and its yards, made once a match. */
export class Ground {
  private readonly plain: Renderer['bg'];
  private readonly rough: Renderer['bg'];
  private readonly detail: WebGLTexture;
  private readonly yard: WebGLTexture;
  private readonly uYardOn: WebGLUniformLocation | null;
  private readonly uDpr: WebGLUniformLocation | null;
  private seen: World | null = null;

  constructor(private readonly r: Renderer) {
    const gl = r.gl;
    this.plain = r.bg;
    this.rough = r.makeBg(groundShader());
    const prog = this.rough.prog;
    this.uYardOn = gl.getUniformLocation(prog, 'u_yardOn');
    this.uDpr = gl.getUniformLocation(prog, 'u_dpr');
    this.detail = gl.createTexture()!;
    this.yard = gl.createTexture()!;
    // Units 1 and 2 are nobody else's (the game binds only 0), so binding once is enough.
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.detail);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, TILE, TILE, 0, gl.RGBA, gl.UNSIGNED_BYTE, detailTile());
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.useProgram(prog);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_detail'), 1);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_yard'), 2);
    gl.activeTexture(gl.TEXTURE0);
  }

  set on(on: boolean) {
    this.r.bg = on ? this.rough : this.plain;
  }

  /** Each frame the trial is on: a new match's yards, and the screen's pixel ratio. */
  update(w: World, scale: number): void {
    const gl = this.r.gl;
    gl.useProgram(this.rough.prog);
    gl.uniform1f(this.uDpr, this.r.dpr);
    if (w === this.seen) return;
    this.seen = w;
    const tw = Math.ceil(w.width / scale) + 1, th = Math.ceil(w.height / scale) + 1;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.yard);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, tw, th, 0, gl.RED, gl.UNSIGNED_BYTE, yardMap(w, tw, th, scale));
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
    // Maps with no terrain texture have no u_texel to place the yards by.
    gl.uniform1f(this.uYardOn, w.terrain.hasPaths || w.terrain.spec.crystals.length ? 1 : 0);
  }
}
