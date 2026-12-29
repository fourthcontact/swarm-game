// Reachability (#345): flood fills over a terrain's open tiles, for mapgen's
// connectivity checks and for bots asking who can walk where.
import { TERRAIN } from '../constants';
import { floodGrid, floodMask } from '../util';
import type { Capsule } from './geom';
import type { Terrain } from './index';
import { nearestFreeTile, rasterCapsule, TILE, T_BLOCK } from './tiles';

/** Tiles a walker can reach from (x, y), 4-connected. */
function reach(t: Terrain, x: number, y: number): Uint8Array {
  const start = nearestFreeTile(t.flags, t.cols, t.rows, t.tileOf(x, y));
  return floodMask(t.cols, t.rows, [start], (v) => !(t.flags[v] & T_BLOCK));
}

/** Can a walker get from (x, y) to a point? One flood fill, for many checks. */
export function reachableFrom(t: Terrain, x: number, y: number): (px: number, py: number) => boolean {
  const seen = reach(t, x, y);
  return (px, py) => {
    const k = t.tileOf(px, py);
    return !(t.flags[k] & T_BLOCK) && seen[k] === 1;
  };
}

/** Is every listed point reachable from the first? (mapgen validation) */
export function connected(t: Terrain, points: readonly [number, number][]): boolean {
  if (points.length < 2) return true;
  const seen = reach(t, points[0][0], points[0][1]);
  for (const [x, y] of points) {
    const k = t.tileOf(x, y);
    if (t.flags[k] & T_BLOCK || !seen[k]) return false;
  }
  return true;
}

/**
 * Open ground nobody can walk to from (x, y), as runs of tiles along each
 * row: [x1, x2, y] tile centers, px. For mapgen to fill in (#98). With
 * `rim`, also the blocked tiles round it that touch no reachable tile, so
 * the fill reaches the rock edge without narrowing anyone's way.
 */
export function cutOff(t: Terrain, x: number, y: number, rim = false): [number, number, number][] {
  const seen = reach(t, x, y);
  const { cols, rows, flags } = t;
  const lost = new Uint8Array(cols * rows);
  for (let k = 0; k < lost.length; k++) if (!seen[k] && !(flags[k] & T_BLOCK)) lost[k] = 1;
  if (rim) {
    const near = (k: number, set: Uint8Array) => {
      const tx = k % cols, ty = (k / cols) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = tx + dx, yy = ty + dy;
        if (xx >= 0 && yy >= 0 && xx < cols && yy < rows && set[yy * cols + xx] === 1) return true;
      }
      return false;
    };
    const edge: number[] = [];
    for (let k = 0; k < lost.length; k++) if (flags[k] & T_BLOCK && near(k, lost) && !near(k, seen)) edge.push(k);
    for (const k of edge) lost[k] = 2;
  }
  const out: [number, number, number][] = [];
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; ) {
      const k = ty * cols + tx;
      if (!lost[k]) {
        tx++;
        continue;
      }
      let e = tx;
      while (e + 1 < cols && lost[k + e + 1 - tx]) e++;
      out.push([(tx + 0.5) * t.tile, (e + 0.5) * t.tile, (ty + 0.5) * t.tile]);
      tx = e + 1;
    }
  }
  return out;
}

/**
 * The blocked tiles of a terrain, for mapgen's connectivity checks (#314).
 * Mapgen tries hundreds of candidate walls a map; building a whole Terrain
 * for each (cell lists, rock sampling, every wall rastered again) was most
 * of its cost. This keeps the blocked tiles once and rasters only the
 * candidate on a copy. Answers match `new Terrain(...).connected(points)`
 * with the same walls.
 */
export class BlockMask {
  readonly cols: number;
  readonly rows: number;
  private readonly base: Uint8Array;
  private readonly work: Uint8Array;
  private readonly seen: Uint8Array;
  private readonly queue: Int32Array;

  constructor(t: Terrain) {
    this.cols = t.cols;
    this.rows = t.rows;
    const n = t.cols * t.rows;
    this.base = new Uint8Array(n);
    for (let k = 0; k < n; k++) this.base[k] = t.flags[k] & T_BLOCK;
    this.work = new Uint8Array(n);
    this.seen = new Uint8Array(n);
    this.queue = new Int32Array(n);
  }

  /** Block these capsules for good, as walls. */
  add(caps: readonly Capsule[]): void {
    for (const c of caps) rasterCapsule(this.base, this.cols, this.rows, c, TERRAIN.wallMargin, T_BLOCK);
  }

  /** Is every point reachable from the first, with `extra` added as walls? */
  connected(points: readonly [number, number][], extra: readonly Capsule[] = []): boolean {
    if (points.length < 2) return true;
    const { cols, rows, work: f, seen } = this;
    f.set(this.base);
    for (const c of extra) rasterCapsule(f, cols, rows, c, TERRAIN.wallMargin, T_BLOCK);
    seen.fill(0);
    const start = nearestFreeTile(f, cols, rows, this.tileOf(points[0][0], points[0][1]));
    floodGrid(cols, rows, [start], (v) => !(f[v] & T_BLOCK), false, seen, this.queue);
    for (const [x, y] of points) {
      const t = this.tileOf(x, y);
      if (f[t] & T_BLOCK || !seen[t]) return false;
    }
    return true;
  }

  private tileOf(x: number, y: number): number {
    let tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    tx = tx < 0 ? 0 : tx >= this.cols ? this.cols - 1 : tx;
    ty = ty < 0 ? 0 : ty >= this.rows ? this.rows - 1 : ty;
    return ty * this.cols + tx;
  }
}
