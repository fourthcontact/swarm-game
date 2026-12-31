// The tile grid (#345): tile flags and the helpers that write and search them.
import { segDist2, type Capsule } from './geom';

export const TILE = 16;
/** the finer grid of a match with the `gaps` rule (#456): dots path through gaps the coarse one misses or finds by luck */
export const FINE_TILE = 8;
/** tile center too close to a wall to path through */
export const T_BLOCK = 1;
export const T_NEBULA = 2;
export const T_RIFT = 4;
/** a tile in the core of a wide rift (`TERRAIN.riftWide`/`riftDeep`): crossing there would burn a unit up */
export const T_DEEP = 8;

/** Flag every tile whose center lies within the capsule (grown by margin). */
export function rasterCapsule(flags: Uint8Array, cols: number, rows: number, c: Capsule, margin: number, bit: number, tile = TILE): void {
  const R = c.r + margin;
  const tx0 = Math.max(0, Math.floor((Math.min(c.x1, c.x2) - R) / tile));
  const tx1 = Math.min(cols - 1, Math.floor((Math.max(c.x1, c.x2) + R) / tile));
  const ty0 = Math.max(0, Math.floor((Math.min(c.y1, c.y2) - R) / tile));
  const ty1 = Math.min(rows - 1, Math.floor((Math.max(c.y1, c.y2) + R) / tile));
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const d2 = segDist2((tx + 0.5) * tile, (ty + 0.5) * tile, c.x1, c.y1, c.x2, c.y2);
      if (d2 < R * R) flags[ty * cols + tx] |= bit;
    }
  }
}

/** Nearest tile to t with no T_BLOCK (t itself if free), by ring search. */
export function nearestFreeTile(flags: Uint8Array, cols: number, rows: number, t: number): number {
  if (!(flags[t] & T_BLOCK)) return t;
  const tx = t % cols, ty = (t / cols) | 0;
  for (let r = 1; r < Math.max(cols, rows); r++) {
    let best = -1, bd = Infinity;
    // Walk only the ring's perimeter (#311), in the same row-major order the
    // full-square scan used, so ties still go to the same tile.
    for (let dy = -r; dy <= r; dy++) {
      const edge = dy === -r || dy === r;
      for (let dx = -r; dx <= r; dx += edge ? 1 : 2 * r) {
        const x = tx + dx, y = ty + dy;
        if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        const k = y * cols + x;
        if (flags[k] & T_BLOCK) continue;
        const d = dx * dx + dy * dy;
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
    }
    if (best >= 0) return best;
  }
  return t;
}
