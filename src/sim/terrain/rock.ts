// Cave rock (#345): a signed-distance grid per cave, built once and shared.
import { floodGrid } from '../util';
import { capsuleDist, type Capsule } from './geom';
import type { CaveSpec } from './spec';
import { TILE } from './tiles';

/** World px between samples of the rock distance grid. */
export const ROCK_RES = 8;
/** distances are only exact this far from a rock edge; deeper reads clamp */
const ROCK_PAD = 96;

/** Signed distance to cave rock on a grid (positive in the open). */
export interface RockGrid {
  cols: number;
  rows: number;
  d: Float32Array;
}

/** Grids per cave, one for each size asked for (#311). */
const rockCache = new WeakMap<CaveSpec, RockGrid[]>();
/** A cave's rock-zone distances, kept by the zone itself: caves that only differ in their carves share it. */
const zoneCache = new WeakMap<Capsule[], { cols: number; rows: number; d: Float32Array }>();

/** Min signed capsule distance per grid point, within ROCK_PAD of each capsule. */
function unionDist(caps: Capsule[], cols: number, rows: number): Float32Array {
  const g = new Float32Array(cols * rows).fill(ROCK_PAD);
  for (const c of caps) {
    const R = c.r + ROCK_PAD;
    const x0 = Math.max(0, Math.floor((Math.min(c.x1, c.x2) - R) / ROCK_RES));
    const x1 = Math.min(cols - 1, Math.ceil((Math.max(c.x1, c.x2) + R) / ROCK_RES));
    const y0 = Math.max(0, Math.floor((Math.min(c.y1, c.y2) - R) / ROCK_RES));
    const y1 = Math.min(rows - 1, Math.ceil((Math.max(c.y1, c.y2) + R) / ROCK_RES));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const k = y * cols + x;
        const d = capsuleDist(c, x * ROCK_RES, y * ROCK_RES);
        if (d < g[k]) g[k] = d;
      }
    }
  }
  return g;
}

/** open patches of fewer grid cells than this are specks (about a 50 px blob) */
const SPECK_CELLS = 40;

/**
 * Turn the open ground under `tiles` (path tile rows, as in CaveSpec.fill:
 * a pocket and the blocked tiles round it, so it reaches the old rock edge)
 * and any enclosed speck of open ground to rock, in place.
 * Its cells then get a rock depth from a chamfer walk to the open ground
 * that's left, as do old rock cells that were only shallow because of it.
 */
function plug(d: Float32Array, cols: number, rows: number, tiles: [number, number, number][]): void {
  const n = cols * rows, half = TILE / 2;
  const mark = new Uint8Array(n);
  let any = false;
  for (const [x1, x2, y] of tiles) {
    const gy0 = Math.max(0, Math.ceil((y - half) / ROCK_RES)), gy1 = Math.min(rows - 1, Math.floor((y + half) / ROCK_RES));
    const gx0 = Math.max(0, Math.ceil((x1 - half) / ROCK_RES)), gx1 = Math.min(cols - 1, Math.floor((x2 + half) / ROCK_RES));
    for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
      const k = gy * cols + gx;
      if (d[k] > 0) {
        mark[k] = 1;
        any = true;
      }
    }
  }
  // Specks: enclosed open patches too small to hold a path tile, so mapgen
  // can't list them. Smaller than a crystal's hold ring, nothing needs them.
  const seen = new Uint8Array(n), queue = new Int32Array(n);
  const open = (k: number) => !mark[k] && d[k] > 0;
  for (let s0 = 0; s0 < n; s0++) {
    if (seen[s0] || !open(s0)) continue;
    const tail = floodGrid(cols, rows, [s0], open, false, seen, queue);
    if (tail < SPECK_CELLS) {
      for (let q = 0; q < tail; q++) mark[queue[q]] = 1;
      any = true;
    }
  }
  if (!any) return;
  // Chamfer distance (px) from every cell to the open ground left.
  const D = new Float32Array(n), DIAG = ROCK_RES * 1.41421356;
  for (let k = 0; k < n; k++) D[k] = d[k] > 0 && !mark[k] ? 0 : 1e9;
  const relax = (k: number, x: number, y: number, dx: number, dy: number) => {
    const xx = x + dx, yy = y + dy;
    if (xx < 0 || yy < 0 || xx >= cols || yy >= rows) return;
    const c = D[yy * cols + xx] + (dx && dy ? DIAG : ROCK_RES);
    if (c < D[k]) D[k] = c;
  };
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const k = y * cols + x;
    relax(k, x, y, -1, 0); relax(k, x, y, -1, -1); relax(k, x, y, 0, -1); relax(k, x, y, 1, -1);
  }
  for (let y = rows - 1; y >= 0; y--) for (let x = cols - 1; x >= 0; x--) {
    const k = y * cols + x;
    relax(k, x, y, 1, 0); relax(k, x, y, 1, 1); relax(k, x, y, 0, 1); relax(k, x, y, -1, 1);
  }
  for (let k = 0; k < n; k++) {
    const depth = Math.min(ROCK_PAD, Math.max(0.5, D[k] - ROCK_RES / 2));
    if (mark[k]) d[k] = -depth;
    // Old rock whose nearest open ground was the pocket.
    else if (d[k] <= 0 && depth > -d[k] + ROCK_RES) d[k] = -depth;
  }
}

/** The rock distance grid for a cave, built once per spec and shared (sim, mapgen, renderer). */
export function rockGrid(cave: CaveSpec, width: number, height: number): RockGrid {
  const cols = Math.ceil(width / ROCK_RES) + 1, rows = Math.ceil(height / ROCK_RES) + 1;
  // A hit must match the size too (#311): the same spec at another size needs its own grid.
  const sized = rockCache.get(cave) ?? [];
  const hit = sized.find((g) => g.cols === cols && g.rows === rows);
  if (hit) return hit;
  const open = unionDist(cave.carves, cols, rows);
  let zone: Float32Array | null = null;
  if (cave.zone) {
    const z = zoneCache.get(cave.zone);
    zone = z && z.cols === cols && z.rows === rows ? z.d : unionDist(cave.zone, cols, rows);
    zoneCache.set(cave.zone, { cols, rows, d: zone });
  }
  // Rock = zone minus carves. Its signed distance (negative inside rock) is
  // the max of the zone's and the carves' inverted one: positive in the open.
  const d = new Float32Array(cols * rows);
  for (let k = 0; k < d.length; k++) d[k] = Math.max(zone ? zone[k] : -ROCK_PAD, -open[k]);
  plug(d, cols, rows, cave.fill ?? []);
  const g = { cols, rows, d };
  sized.push(g);
  rockCache.set(cave, sized);
  return g;
}

/** Bilinear sample of a rock grid at a world point. */
export function sampleRock(g: RockGrid, x: number, y: number): number {
  let fx = x / ROCK_RES, fy = y / ROCK_RES;
  fx = fx < 0 ? 0 : fx > g.cols - 1.001 ? g.cols - 1.001 : fx;
  fy = fy < 0 ? 0 : fy > g.rows - 1.001 ? g.rows - 1.001 : fy;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const ax = fx - x0, ay = fy - y0;
  const k = y0 * g.cols + x0;
  const d = g.d;
  const top = d[k] + (d[k + 1] - d[k]) * ax;
  const bot = d[k + g.cols] + (d[k + g.cols + 1] - d[k + g.cols]) * ax;
  return top + (bot - top) * ay;
}
