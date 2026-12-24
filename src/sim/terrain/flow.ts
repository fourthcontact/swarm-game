// Flow fields (#345): one Dijkstra per destination tile, cached and shared,
// and the walks that read them (steer, pathDist, trace).
import { TERRAIN } from '../constants';
import type { Terrain } from './index';
import { nearestFreeTile, TILE, T_BLOCK, T_DEEP, T_NEBULA, T_RIFT } from './tiles';

// Neighbor offsets: 4 orthogonal, then 4 diagonal.
const NX = [1, -1, 0, 0, 1, -1, 1, -1];
const NY = [0, 0, 1, -1, 1, 1, -1, -1];
/** neighbor index pointing the opposite way */
const OPP = [1, 0, 3, 2, 7, 6, 5, 4];
const INV_SQRT2 = 0.7071067811865476;
const DIR_X = NX.map((v, k) => (k < 4 ? v : v * INV_SQRT2));
const DIR_Y = NY.map((v, k) => (k < 4 ? v : v * INV_SQRT2));
/** dir code: head straight at the target */
export const STRAIGHT = 8;
const NONE = 255;
export const UNREACHED = 0x7fffffff;

export interface FlowField {
  target: number;
  /** path cost to the target, in tenths of a tile (UNREACHED if none) */
  dist: Int32Array;
  /** next step per tile: neighbor index 0..7, STRAIGHT, or NONE */
  dir: Uint8Array;
  used: number;
}

/** Movement cost multiplier (x10) for entering a tile. */
function cost(flags: Uint8Array, t: number, diag: boolean): number {
  const f = flags[t];
  const m = f & T_DEEP ? TERRAIN.riftDeepCost : f & T_RIFT ? TERRAIN.riftCost : f & T_NEBULA ? TERRAIN.nebulaCost : 1;
  return Math.round((diag ? 14 : 10) * m);
}

/** A terrain's flow fields: built on first use, least recently used evicted. */
export class FlowFields {
  private readonly cache = new Map<number, FlowField>();
  // Dijkstra heap for build(), made on first use (#314): mapgen builds many
  // terrains that only ever flood-fill.
  private heapK: Int32Array | null = null;
  private heapV: Int32Array | null = null;

  constructor(private readonly t: Terrain) {}

  /** The flow field toward tile `target`, built on first use. */
  field(target: number, tick: number): FlowField {
    let f = this.cache.get(target);
    if (f) {
      f.used = tick;
      return f;
    }
    if (this.cache.size >= TERRAIN.maxFields) this.evict();
    f = this.build(target);
    f.used = tick;
    this.cache.set(target, f);
    return f;
  }

  private evict(): void {
    // Drop the least recently used quarter. Fields are pure functions of the
    // terrain, so which ones get dropped never affects the simulation.
    const all = [...this.cache.values()].sort((a, b) => a.used - b.used);
    for (let k = 0; k < all.length / 4; k++) this.cache.delete(all[k].target);
  }

  /**
   * One field. `extra` (drawn walls, #534) adds a cost, in tenths of a tile,
   * for stepping off each tile; such a field is the caller's to cache.
   */
  build(target: number, extra?: Uint16Array): FlowField {
    const { cols, rows, flags } = this.t;
    const n = cols * rows;
    const dist = new Int32Array(n).fill(UNREACHED);
    const dir = new Uint8Array(n).fill(NONE);
    const seed = nearestFreeTile(flags, cols, rows, target);
    const hk = (this.heapK ??= new Int32Array(n * 8 + 16)), hv = (this.heapV ??= new Int32Array(n * 8 + 16));
    let size = 0;
    const push = (k: number, v: number) => {
      let i = size++;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (hk[p] < k || (hk[p] === k && hv[p] <= v)) break;
        hk[i] = hk[p];
        hv[i] = hv[p];
        i = p;
      }
      hk[i] = k;
      hv[i] = v;
    };
    const pop = (): number => {
      const v = hv[0];
      const k = hk[--size], kv = hv[size];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= size) break;
        if (c + 1 < size && (hk[c + 1] < hk[c] || (hk[c + 1] === hk[c] && hv[c + 1] < hv[c]))) c++;
        if (hk[c] > k || (hk[c] === k && hv[c] >= kv)) break;
        hk[i] = hk[c];
        hv[i] = hv[c];
        i = c;
      }
      hk[i] = k;
      hv[i] = kv;
      return v;
    };

    dist[seed] = 0;
    dir[seed] = STRAIGHT;
    push(0, seed);
    while (size > 0) {
      const d0 = hk[0];
      const u = pop();
      if (d0 > dist[u]) continue;
      const ux = u % cols, uy = (u / cols) | 0;
      for (let k = 0; k < 8; k++) {
        const x = ux + NX[k], y = uy + NY[k];
        if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        const v = y * cols + x;
        if (flags[v] & T_BLOCK) continue;
        // No corner cutting past walls.
        if (k >= 4 && (flags[uy * cols + x] & T_BLOCK || flags[y * cols + ux] & T_BLOCK)) continue;
        let nd = d0 + cost(flags, v, k >= 4);
        // a diagonal step can't slip between two wall tiles
        if (extra) nd += k < 4 ? extra[v] : Math.max(extra[v], extra[uy * cols + x], extra[y * cols + ux]);
        if (nd < dist[v]) {
          dist[v] = nd;
          // v steps back toward u: the opposite of offset k.
          dir[v] = OPP[k];
          push(nd, v);
        }
      }
    }

    // Where the cheapest path is as cheap as open ground, nothing is in the
    // way: head straight for the target instead of zig-zagging on tiles. On
    // eight-way tiles a way round a field often costs no more than the line
    // itself, so with fields the line must also clear them (#58): a tile's
    // line is clear if it is off every field and the tiles the line passes
    // between next (straight on, and diagonally) are clear. Tiles are decided
    // ring by ring out from the target, so those are known.
    const sx = seed % cols, sy = (seed / cols) | 0;
    const FIELD = T_NEBULA | T_RIFT;
    let clear: Uint8Array | null = null;
    if (this.t.hasFields || extra) {
      clear = new Uint8Array(n);
      const ring = (t: number) => Math.max(Math.abs((t % cols) - sx), Math.abs(((t / cols) | 0) - sy));
      const start = new Int32Array(Math.max(cols, rows) + 2);
      for (let t = 0; t < n; t++) start[ring(t) + 1]++;
      for (let r = 1; r < start.length; r++) start[r] += start[r - 1];
      const order = new Int32Array(n);
      for (let t = 0; t < n; t++) order[start[ring(t)]++] = t;
      clear[seed] = 1;
      for (let k = 0; k < n; k++) {
        const t = order[k];
        if (t === seed || flags[t] & FIELD || (extra && extra[t])) continue;
        const tx = t % cols, ty = (t / cols) | 0;
        const ax = Math.abs(sx - tx), ay = Math.abs(sy - ty), gx = Math.sign(sx - tx), gy = Math.sign(sy - ty);
        const diag = t + gy * cols + gx, on = ax > ay ? t + gx : ay > ax ? t + gy * cols : diag;
        if (clear[on] && (ax === 0 || ay === 0 || clear[diag])) clear[t] = 1;
      }
    }
    for (let t = 0; t < n; t++) {
      if (dist[t] === UNREACHED || t === seed || (clear && !clear[t])) continue;
      const dx = Math.abs((t % cols) - sx), dy = Math.abs(((t / cols) | 0) - sy);
      const open = 10 * Math.max(dx, dy) + 4 * Math.min(dx, dy);
      if (dist[t] <= open) dir[t] = STRAIGHT;
    }
    return { target, dist, dir, used: 0 };
  }
}

/** Tile t, or the nearest pathable one if f never reached it. */
function nearestFreeIn(t: Terrain, f: FlowField, k: number): number {
  return f.dist[k] !== UNREACHED ? k : nearestFreeTile(t.flags, t.cols, t.rows, k);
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
  const fx = x / TILE - 0.5, fy = y / TILE - 0.5;
  let x0 = Math.floor(fx), y0 = Math.floor(fy);
  const ax = fx - x0, ay = fy - y0;
  let sx = 0, sy = 0, straight = 0, wsum = 0;
  for (let k = 0; k < 4; k++) {
    const cx = x0 + (k & 1), cy = y0 + (k >> 1);
    if (cx < 0 || cy < 0 || cx >= t.cols || cy >= t.rows) continue;
    const d = f.dir[cy * t.cols + cx];
    if (d === NONE) continue;
    const wt = (k & 1 ? ax : 1 - ax) * (k >> 1 ? ay : 1 - ay);
    if (wt <= 0) continue;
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
      if (f.dist[v] < bd) {
        bd = f.dist[v];
        best = v;
      }
    }
    if (best < 0) return false;
    const bx = ((best % t.cols) + 0.5) * TILE - x, by = (((best / t.cols) | 0) + 0.5) * TILE - y;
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
  const d = f.dist[nearestFreeIn(t, f, t.tileOf(fx, fy))];
  return d === UNREACHED ? Infinity : (d / 10) * TILE;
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
  if (f.dir[k] === STRAIGHT) return d;
  const p = f.dist[k];
  return p === UNREACHED ? d : Math.max(d, (p / 10) * TILE);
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
    for (let s = TILE; s < L && len + s <= maxPx; s += TILE) out.push(x + (dx * s) / L, y + (dy * s) / L);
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
    const x = ((k % t.cols) + 0.5) * TILE, y = (((k / t.cols) | 0) + 0.5) * TILE;
    out.push(x, y);
    const d = f.dir[k];
    if (d === STRAIGHT) {
      line(x, y, len);
      return out;
    }
    if (d === NONE || len >= maxPx) return out;
    k += NY[d] * t.cols + NX[d];
    len += d >= 4 ? TILE * 1.4142135623730951 : TILE;
  }
}
