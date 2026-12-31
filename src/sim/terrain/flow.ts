// Walking by flow field (#345): steer, pathDist, walkDist and trace, on the
// per-target costs and steps that fields.ts searches and keeps.
import type { Terrain } from './index';
import { type FlowField, NONE, NX, NY, STRAIGHT, UNREACHED } from './fields';
import { nearestFreeTile } from './tiles';

export { type FieldSet, type FlowField, STRAIGHT, UNREACHED } from './fields';

const INV_SQRT2 = 0.7071067811865476;
const DIR_X = NX.map((v, k) => (k < 4 ? v : v * INV_SQRT2));
const DIR_Y = NY.map((v, k) => (k < 4 ? v : v * INV_SQRT2));

/** Tile t, or the nearest pathable one if f never reached it. */
function nearestFreeIn(t: Terrain, f: FlowField, k: number): number {
  return t.flows.dist(f, k) !== UNREACHED ? k : nearestFreeTile(t.flags, t.cols, t.rows, k);
}

/**
 * Direction to walk from (x, y) toward (tx, ty), blended over the four
 * nearest tiles for smooth turns. Returns false to mean "go straight";
 * otherwise the unit vector is in (t.ox, t.oy).
 */
export function steer(t: Terrain, x: number, y: number, tx: number, ty: number, tick: number): boolean {
  return steerIn(t, t.field(t.tileOf(tx, ty), tick), x, y, tx, ty);
}

/** steer() on a given field. */
export function steerIn(t: Terrain, f: FlowField, x: number, y: number, tx: number, ty: number): boolean {
  const fx = x / t.tile - 0.5, fy = y / t.tile - 0.5;
  let x0 = Math.floor(fx), y0 = Math.floor(fy);
  const ax = fx - x0, ay = fy - y0;
  let sx = 0, sy = 0, straight = 0, wsum = 0;
  for (let k = 0; k < 4; k++) {
    const cx = x0 + (k & 1), cy = y0 + (k >> 1);
    if (cx < 0 || cy < 0 || cx >= t.cols || cy >= t.rows) continue;
    const wt = (k & 1 ? ax : 1 - ax) * (k >> 1 ? ay : 1 - ay);
    if (wt <= 0) continue;
    const d = t.flows.dir(f, cy * t.cols + cx);
    if (d === NONE) continue;
    wsum += wt;
    if (d === STRAIGHT) straight += wt;
    else {
      sx += DIR_X[d] * wt;
      sy += DIR_Y[d] * wt;
    }
  }
  if (wsum <= 0) {
    // Squeezed against a wall: step to the best open neighbor tile.
    const u = t.tileOf(x, y);
    const ux = u % t.cols, uy = (u / t.cols) | 0;
    let best = -1, bd = UNREACHED;
    for (let k = 0; k < 8; k++) {
      const nx = ux + NX[k], ny = uy + NY[k];
      if (nx < 0 || ny < 0 || nx >= t.cols || ny >= t.rows) continue;
      const v = ny * t.cols + nx;
      const d = t.flows.dist(f, v);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    if (best < 0) return false;
    const bx = ((best % t.cols) + 0.5) * t.tile - x, by = (((best / t.cols) | 0) + 0.5) * t.tile - y;
    const l = Math.sqrt(bx * bx + by * by) || 1;
    t.ox = bx / l;
    t.oy = by / l;
    return true;
  }
  if (straight >= wsum * 0.999) return false;
  if (straight > 0) {
    const dx = tx - x, dy = ty - y;
    const l = Math.sqrt(dx * dx + dy * dy) || 1;
    sx += (dx / l) * straight;
    sy += (dy / l) * straight;
  }
  const l = Math.sqrt(sx * sx + sy * sy);
  if (l < 1e-6) return false;
  t.ox = sx / l;
  t.oy = sy / l;
  return true;
}

/** Walking distance in px between two points (Infinity if cut off). */
export function pathDist(t: Terrain, fx: number, fy: number, tx: number, ty: number, tick: number): number {
  if (!t.hasPaths) return Math.sqrt((fx - tx) ** 2 + (fy - ty) ** 2);
  const f = t.field(t.tileOf(tx, ty), tick);
  const d = t.flows.dist(f, nearestFreeIn(t, f, t.tileOf(fx, fy)));
  return d === UNREACHED ? Infinity : (d / 10) * t.tile;
}

/**
 * How far (x, y) is from (tx, ty) on foot, for deciding whether a unit has
 * arrived (#481). The straight line when it is clear; when walls are in the
 * way, the path round them (never less than the line). A unit across a wall
 * from its target is not there yet, however close it looks.
 */
export function walkDist(t: Terrain, x: number, y: number, tx: number, ty: number, tick: number): number {
  const d = Math.sqrt((tx - x) ** 2 + (ty - y) ** 2);
  if (!t.hasWalls) return d;
  const f = t.field(t.tileOf(tx, ty), tick);
  const k = nearestFreeIn(t, f, t.tileOf(x, y));
  if (t.flows.dir(f, k) === STRAIGHT) return d;
  const p = t.flows.dist(f, k);
  return p === UNREACHED ? d : Math.max(d, (p / 10) * t.tile);
}

/**
 * The walking path from (fx, fy) toward (tx, ty), as flat x, y pairs about
 * a tile apart, stopping once it is maxPx long. For bots reading the map.
 */
export function trace(t: Terrain, fx: number, fy: number, tx: number, ty: number, tick: number, maxPx = Infinity): number[] {
  const out: number[] = [];
  const line = (x: number, y: number, len: number) => {
    const dx = tx - x, dy = ty - y;
    const L = Math.sqrt(dx * dx + dy * dy);
    for (let s = t.tile; s < L && len + s <= maxPx; s += t.tile) out.push(x + (dx * s) / L, y + (dy * s) / L);
    if (len + L <= maxPx) out.push(tx, ty);
  };
  if (!t.hasPaths) {
    out.push(fx, fy);
    line(fx, fy, 0);
    return out;
  }
  const f = t.field(t.tileOf(tx, ty), tick);
  let k = nearestFreeIn(t, f, t.tileOf(fx, fy));
  let len = 0;
  for (;;) {
    const x = ((k % t.cols) + 0.5) * t.tile, y = (((k / t.cols) | 0) + 0.5) * t.tile;
    out.push(x, y);
    const d = t.flows.dir(f, k);
    if (d === STRAIGHT) {
      line(x, y, len);
      return out;
    }
    if (d === NONE || len >= maxPx) return out;
    k += NY[d] * t.cols + NX[d];
    len += d >= 4 ? t.tile * 1.4142135623730951 : t.tile;
  }
}
