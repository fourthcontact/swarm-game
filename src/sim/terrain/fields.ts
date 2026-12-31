// The store behind the flow fields (flow.ts): for each target tile, the path
// cost and next step of the tiles somebody asked about, and no others.
//
// It used to run a Dijkstra pass over the whole map per target and keep the
// 192 last used. Drawn walls (#534) give every guard and Shield a post of its
// own, so a match walks to more targets than that at once, and each unit then
// rebuilt its field every tick: 6,000 passes in a match second. Now a search
// stops once it has the asker's own way (A*, plus `flowSlack` to each side),
// and only the 8x8-tile pages it reached are kept, in one pool of fixed size
// for the terrain. A unit a step from its post costs a few tiles, not a map.
//
// A tile's answer is a pure function of the terrain, the target and the set's
// extra costs: the least cost, and among equal steps the one nearest the
// target, then the lowest tile index. So which searches ran, in what order,
// and what was dropped never changes the simulation (lockstep-safe).
import { TERRAIN } from '../constants';
import type { Terrain } from './index';
import { nearestFreeTile, T_BLOCK, T_DEEP, T_NEBULA, T_RIFT } from './tiles';

// Neighbor offsets: 4 orthogonal, then 4 diagonal.
export const NX = [1, -1, 0, 0, 1, -1, 1, -1];
export const NY = [0, 0, 1, -1, 1, 1, -1, -1];
/** neighbor index pointing the opposite way */
const OPP = [1, 0, 3, 2, 7, 6, 5, 4];
/** dir code: head straight at the target */
export const STRAIGHT = 8;
/** dir code: the target can't be reached from here */
export const NONE = 255;
export const UNREACHED = 0x7fffffff;

/** tiles along a page's side, and in a page */
const SIDE = 8;
const PAGE = SIDE * SIDE;

/** Fields that share the same extra costs: the terrain's own, or one player's routes through drawn walls (#534). */
export interface FieldSet {
  /** cost, in tenths of a tile, for stepping off each tile; null for none */
  extra: Uint16Array | null;
  readonly fields: Map<number, FlowField>;
}

export interface FlowField {
  readonly target: number;
  /** the target, or the nearest free tile to it */
  readonly seed: number;
  readonly set: FieldSet;
  /** per page of the map: its page in the pool, 0 for none yet */
  readonly pages: Uint16Array;
  /** how many of those it has */
  held: number;
  /** searches since it last lost a page */
  searches: number;
  used: number;
  /** the box of tiles its settled ones span (recost) */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Work done, for probes and tests. Never read by the sim. */
export interface FlowStats {
  searches: number;
  /** tiles settled by all searches: the real cost */
  tiles: number;
  /** answers taken from the terrain's own field instead of a search */
  borrowed: number;
  /** pages dropped for room */
  dropped: number;
}

/** What searches share, made on first use (#314): mapgen builds many terrains that only ever flood-fill. */
interface Scratch {
  /** per tile: its page and its place in the page */
  page: Uint16Array;
  slot: Uint8Array;
  /** per tile: the open area it is in (0: blocked). Tiles in different ones can't reach each other. */
  area: Int32Array;
  /** per tile: a bit for each neighbour that can be stepped to: on the map, free, and no corner cut past walls */
  ways: Uint8Array;
  /** per tile: cost of stepping off it, orthogonally and diagonally */
  orth: Uint8Array;
  diag: Uint8Array;
  /** this search's costs, step and state per tile: `mark` is 2 x run when seen, + 1 when settled */
  dist: Int32Array;
  step: Uint8Array;
  mark: Float64Array;
  /** the straight-line test's answers, stamped the same way: + 1 when clear */
  line: Float64Array;
  /** settled tiles, in order */
  order: Int32Array;
  /** bucket queue: entries' tiles, and the next entry in the same bucket */
  tile: Int32Array;
  next: Int32Array;
}

/** Least cost, in tenths of a tile, of going dx and dy tiles over open ground. */
function open(dx: number, dy: number): number {
  return dx > dy ? 10 * dx + 4 * dy : 10 * dy + 4 * dx;
}

/** A terrain's flow fields, for every set. */
export class FlowFields {
  readonly own: FieldSet = { extra: null, fields: new Map() };
  readonly stats: FlowStats = { searches: 0, tiles: 0, borrowed: 0, dropped: 0 };
  private readonly live = new Set<FlowField>();
  /** pages of PAGE tiles, each cost x 32 + 16 if the line is clear + step + 1, or 0 for not known yet; page 0 is never used */
  private pool = new Uint32Array(0);
  /** per pool page: the field it belongs to, its place in that field's table, and when it was last read (2 x tick, and 4) */
  private readonly owner: (FlowField | null)[] = [null];
  private place = new Uint16Array(0);
  private read = new Float64Array(0);
  private readonly free: number[] = [];
  private made = 1;
  private run = 0;
  private s: Scratch | null = null;
  /** pages across the map, and in all */
  private readonly pcols: number;
  private readonly pn: number;

  constructor(private readonly t: Terrain) {
    this.pcols = Math.ceil(t.cols / SIDE);
    this.pn = this.pcols * Math.ceil(t.rows / SIDE);
  }

  /** Bytes in use: the pool and its bookkeeping, each field's page table, and what searches share. */
  get bytes(): number {
    let b = this.pool.byteLength + this.place.byteLength + this.read.byteLength + this.live.size * this.pn * 2;
    if (this.s) for (const a of Object.values(this.s) as Uint8Array[]) b += a.byteLength;
    return b;
  }

  get kept(): number {
    return this.live.size;
  }

  /** The field toward tile `target`. Nothing is searched until a tile is asked for. */
  field(target: number, tick: number, set: FieldSet = this.own): FlowField {
    let f = set.fields.get(target);
    if (!f) {
      if (this.live.size >= TERRAIN.maxFields) this.fewer();
      const { flags, cols, rows } = this.t;
      const seed = nearestFreeTile(flags, cols, rows, target), x = seed % cols, y = (seed / cols) | 0;
      f = { target, seed, set, pages: new Uint16Array(this.pn), held: 0, searches: 0, used: tick, x0: x, y0: y, x1: x, y1: y };
      set.fields.set(target, f);
      this.live.add(f);
    }
    f.used = tick;
    return f;
  }

  /** Path cost from tile v to the target, in tenths of a tile (UNREACHED if there is no way). */
  dist(f: FlowField, v: number): number {
    const a = this.at(f, v);
    return a ? a >>> 5 : UNREACHED;
  }

  /** Next step from tile v: neighbor index 0..7, STRAIGHT, or NONE. */
  dir(f: FlowField, v: number): number {
    const a = this.at(f, v);
    return a ? (a & 16 ? STRAIGHT : (a & 15) - 1) : NONE;
  }

  /**
   * Give a set new extra costs, and forget the fields they could change. A
   * breach or a new segment changes a few tiles, and most posts are nowhere
   * near it. A field stands when every changed tile is more than one tile
   * clear of the box its settled tiles span. Every way it knows and every line
   * it judged lies in the box, and a new way that is as good would leave the
   * settled tiles at a changed one: up to there it costs what it did, and a
   * search settles all that is as near as its goal.
   */
  recost(set: FieldSet, extra: Uint16Array | null): void {
    const { cols, rows } = this.t, old = set.extra;
    const xs: number[] = [], ys: number[] = [];
    for (let v = 0; v < cols * rows; v++) if ((old ? old[v] : 0) !== (extra ? extra[v] : 0)) xs.push(v % cols), ys.push((v / cols) | 0);
    set.extra = extra;
    for (const f of set.fields.values()) {
      // one tile more than the box: a diagonal step is priced by the tiles beside it too
      if (xs.some((x, k) => x >= f.x0 - 1 && x <= f.x1 + 1 && ys[k] >= f.y0 - 1 && ys[k] <= f.y1 + 1)) this.remove(f);
    }
  }

  /**
   * About to ask field f for these tiles: search for all it doesn't know at once. One by one, each search
   * starts over from the target, and a bot weighing every nest did ten or more in one tick (#456).
   */
  want(f: FlowField, tiles: readonly number[]): void {
    const s = (this.s ??= this.scratch()), goals: number[] = [];
    if (f.set.extra) this.want(this.field(f.target, f.used), tiles); // borrow() reads these
    for (const v of tiles) {
      const p = f.pages[s.page[v]];
      if (goals.includes(v) || (p && this.pool[p * PAGE + s.slot[v]]) || !this.linked(s, f, v)) continue;
      if (!f.set.extra || !this.borrow(s, f, v)) goals.push(v);
    }
    if (goals.length) this.search(s, f, goals);
  }

  /** Is there any way from tile v to f's target? */
  private linked(s: Scratch, f: FlowField, v: number): boolean {
    return v === f.seed || (s.area[v] !== 0 && s.area[v] === s.area[f.seed]);
  }

  private at(f: FlowField, v: number): number {
    const s = (this.s ??= this.scratch());
    const p = f.pages[s.page[v]];
    if (p) {
      const a = this.pool[p * PAGE + s.slot[v]];
      if (a) {
        this.read[p] = f.used * 2 + 4;
        return a;
      }
    }
    if (!this.linked(s, f, v)) return 0;
    if (!f.set.extra || !this.borrow(s, f, v)) this.search(s, f, [v]);
    const q = f.pages[s.page[v]];
    this.read[q] = f.used * 2 + 4;
    return this.pool[q * PAGE + s.slot[v]];
  }

  private remove(f: FlowField): void {
    for (const p of f.pages) if (p) this.release(p);
    this.forget(f);
  }

  private forget(f: FlowField): void {
    this.live.delete(f);
    if (f.set.fields.get(f.target) === f) f.set.fields.delete(f.target);
  }

  private release(p: number): FlowField {
    const f = this.owner[p]!;
    f.pages[this.place[p]] = 0;
    f.held--;
    this.owner[p] = null;
    this.free.push(p);
    return f;
  }

  /** Drop the least recently used quarter of the fields. */
  private fewer(): void {
    const all = [...this.live].sort((a, b) => a.used - b.used);
    for (let k = 0; k < all.length / 4; k++) this.remove(all[k]);
  }

  /**
   * Free the least recently read quarter of the pool, but none of `keep`'s. By
   * page, not by field: a unit reads the few pages it stands on every tick and
   * the rest of its way once, so however many posts there are, what goes is
   * the ground ahead, and a unit searches again when it gets there, not every tick.
   */
  private evict(keep: FlowField): void {
    const all = new Float64Array(this.made - 1);
    for (let p = 1; p < this.made; p++) all[p - 1] = this.read[p] * 65536 + p;
    all.sort();
    for (let k = 0, left = all.length / 4; k < all.length && left > 0; k++) {
      const p = all[k] % 65536;
      if (!this.owner[p] || this.owner[p] === keep) continue;
      const f = this.release(p);
      f.searches = 0;
      if (!f.held) this.forget(f);
      this.stats.dropped++;
      left--;
    }
  }

  /** An empty page for `f`. */
  private newPage(f: FlowField, at: number): number {
    if (!this.free.length && this.made >= TERRAIN.flowPages) this.evict(f);
    let p = this.free.pop();
    if (p === undefined) {
      p = this.made++;
      if ((p + 1) * PAGE > this.pool.length) {
        const { pool, place, read } = this, n = Math.min(TERRAIN.flowPages, Math.max(256, place.length * 2));
        (this.pool = new Uint32Array(n * PAGE)).set(pool);
        (this.place = new Uint16Array(n)).set(place);
        (this.read = new Float64Array(n)).set(read);
      }
    } else this.pool.fill(0, p * PAGE, (p + 1) * PAGE);
    this.owner[p] = f;
    this.place[p] = at;
    // Not read yet: it ranks below every page read this tick or the last.
    this.read[p] = f.used * 2 + 1;
    f.held++;
    return p;
  }

  private scratch(): Scratch {
    const { cols, rows, flags } = this.t;
    const n = cols * rows;
    const s: Scratch = {
      page: new Uint16Array(n), slot: new Uint8Array(n), area: new Int32Array(n), ways: new Uint8Array(n), orth: new Uint8Array(n), diag: new Uint8Array(n),
      dist: new Int32Array(n), step: new Uint8Array(n), mark: new Float64Array(n), line: new Float64Array(n),
      order: new Int32Array(n), tile: new Int32Array(n * 8 + 16), next: new Int32Array(n * 8 + 16),
    };
    for (let v = 0; v < n; v++) {
      const x = v % cols, y = (v / cols) | 0, f = flags[v];
      s.page[v] = ((y / SIDE) | 0) * this.pcols + ((x / SIDE) | 0);
      s.slot[v] = (y % SIDE) * SIDE + (x % SIDE);
      const m = f & T_DEEP ? TERRAIN.riftDeepCost : f & T_RIFT ? TERRAIN.riftCost : f & T_NEBULA ? TERRAIN.nebulaCost : 1;
      s.orth[v] = Math.round(10 * m);
      s.diag[v] = Math.round(14 * m);
      for (let k = 0; k < 8; k++) {
        const nx = x + NX[k], ny = y + NY[k];
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || flags[ny * cols + nx] & T_BLOCK) continue;
        if (k < 4 || !((flags[y * cols + nx] | flags[ny * cols + x]) & T_BLOCK)) s.ways[v] |= 1 << k;
      }
    }
    // Areas: a diagonal step needs both tiles beside it free, so orthogonal steps reach all there is.
    let areas = 0;
    const stack = s.order;
    for (let v = 0; v < n; v++) {
      if (s.area[v] || flags[v] & T_BLOCK) continue;
      const id = ++areas;
      let top = 0;
      s.area[v] = id;
      stack[top++] = v;
      while (top) {
        const u = stack[--top], ux = u % cols, uy = (u / cols) | 0;
        for (let k = 0; k < 4; k++) {
          const x = ux + NX[k], y = uy + NY[k];
          if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
          const q = y * cols + x;
          if (s.area[q] || flags[q] & T_BLOCK) continue;
          s.area[q] = id;
          stack[top++] = q;
        }
      }
    }
    return s;
  }

  /**
   * Settle the tiles `goals` of field f and keep every tile settled on the way: A*
   * from the target until nothing within `flowSlack` of the last goal's own way is
   * left (the estimate is to the nearest goal, settled or not). The slack doubles with each search of the same field, so a target
   * many walk to soon has the whole map, in a handful of searches. The estimate
   * (open ground) never overshoots a step, so a settled tile's cost is final,
   * and so are all the steps that tie for it.
   */
  private search(s: Scratch, f: FlowField, goals: readonly number[]): void {
    const { cols } = this.t;
    const { dist, step, mark, order, tile, next, ways, orth, diag } = s;
    const off = NX.map((x, k) => NY[k] * cols + x);
    const extra = f.set.extra, seed = f.seed;
    const slack = TERRAIN.flowSlack * (1 << Math.min(12, f.searches++));
    const n = goals.length, gx = goals.map((v) => v % cols), gy = goals.map((v) => (v / cols) | 0);
    const est = (x: number, y: number): number => {
      let d = open(Math.abs(x - gx[0]), Math.abs(y - gy[0]));
      for (let j = 1; j < n; j++) d = Math.min(d, open(Math.abs(x - gx[j]), Math.abs(y - gy[j])));
      return d;
    };
    let left = n;
    // Buckets, one per total cost, used round and round: no step adds as much as there are.
    let most = 0;
    for (const m of [1, TERRAIN.nebulaCost, TERRAIN.riftCost, TERRAIN.riftDeepCost]) most = Math.max(most, Math.round(14 * m));
    if (extra) most += this.mostExtra(extra);
    let size = 64;
    while (size <= most + 14) size *= 2;
    const head = new Int32Array(size).fill(-1), mask = size - 1;
    const seen = ++this.run * 2, done = seen + 1;

    let entries = 0, waiting = 0, settled = 0, limit = Infinity;
    let key = est(seed % cols, (seed / cols) | 0);
    const push = (k: number, v: number): void => {
      tile[entries] = v;
      next[entries] = head[k & mask];
      head[k & mask] = entries++;
      waiting++;
    };
    dist[seed] = 0;
    step[seed] = STRAIGHT;
    mark[seed] = seen;
    push(key, seed);
    while (waiting > 0 && key <= limit) {
      const e = head[key & mask];
      if (e < 0) {
        key++;
        continue;
      }
      head[key & mask] = next[e];
      waiting--;
      const u = tile[e];
      if (mark[u] === done) continue;
      mark[u] = done;
      order[settled++] = u;
      if (goals.includes(u) && --left === 0) limit = key + slack;
      const d0 = dist[u], ux = u % cols, uy = (u / cols) | 0, go = ways[u];
      for (let k = 0; k < 8; k++) {
        if (!(go & (1 << k))) continue;
        const v = u + off[k];
        let nd = d0 + (k < 4 ? orth[v] : diag[v]);
        // a diagonal step can't slip between two wall tiles
        if (extra) nd += k < 4 ? extra[v] : Math.max(extra[v], extra[u + NX[k]], extra[v - NX[k]]);
        if (mark[v] >= seen) {
          if (nd > dist[v]) continue;
          if (nd === dist[v]) {
            // As cheap by either step: the one nearer the target, then the lower index. That tile can
            // come up after v is settled, when the estimate ranks them level.
            const p = v + off[step[v]];
            if (d0 < dist[p] || (d0 === dist[p] && u < p)) step[v] = OPP[k];
            continue;
          }
        }
        dist[v] = nd;
        // v steps back toward u: the opposite of offset k.
        step[v] = OPP[k];
        mark[v] = seen;
        push(nd + est(ux + NX[k], uy + NY[k]), v);
      }
    }
    this.stats.searches++;
    this.stats.tiles += settled;

    // Where the cheapest path is as cheap as open ground, nothing is in the
    // way: head straight for the target instead of zig-zagging on tiles.
    const sx = seed % cols, sy = (seed / cols) | 0;
    const lines = this.t.hasFields || !!extra;
    for (let j = 0; j < settled; j++) {
      const v = order[j];
      const x = v % cols, y = (v / cols) | 0;
      if (x < f.x0) f.x0 = x;
      if (x > f.x1) f.x1 = x;
      if (y < f.y0) f.y0 = y;
      if (y > f.y1) f.y1 = y;
      const straight = dist[v] <= open(Math.abs(x - sx), Math.abs(y - sy)) && (!lines || this.clear(s, extra, v, sx, sy, seen));
      const pg = s.page[v];
      const p = f.pages[pg] || (f.pages[pg] = this.newPage(f, pg));
      this.pool[p * PAGE + s.slot[v]] = dist[v] * 32 + (straight ? 16 : 0) + step[v] + 1;
    }
    this.live.add(f); // in case the caller held on to a field that was dropped
  }

  /**
   * Answer tile v of a field with extra costs from the terrain's own field to the same target, if the way
   * there meets no extra cost; false if it does. The answer is the one a search would give. Extra costs only
   * add, so a way free of them is still a cheapest one, and of the steps that tied without them some may
   * drop out, but not the one chosen, which is on that way. The own fields outlive every breach and
   * new segment, and those used to have each bot search the map again for its way to every nest (#456).
   */
  private borrow(s: Scratch, f: FlowField, v: number): boolean {
    const { cols } = this.t, extra = f.set.extra!, own = this.field(f.target, f.used), seed = f.seed;
    const tiles: number[] = [], answers: number[] = [];
    for (let u = v; ; ) {
      const a = this.at(own, u);
      tiles.push(u);
      answers.push(a);
      if (u === seed) break;
      const k = (a & 15) - 1, to = u + NY[k] * cols + NX[k];
      // what search() charges for this step
      if (extra[u] || (k >= 4 && (extra[u + NX[k]] || extra[u + NY[k] * cols]))) return false;
      u = to;
    }
    const sx = seed % cols, sy = (seed / cols) | 0, seen = ++this.run * 2;
    for (let j = 0; j < tiles.length; j++) {
      const u = tiles[j], x = u % cols, y = (u / cols) | 0, d = answers[j] >>> 5;
      // the box recost() checks: the way, and the lines, which lie between it and the target
      if (x < f.x0) f.x0 = x;
      if (x > f.x1) f.x1 = x;
      if (y < f.y0) f.y0 = y;
      if (y > f.y1) f.y1 = y;
      const straight = d <= open(Math.abs(x - sx), Math.abs(y - sy)) && this.clear(s, extra, u, sx, sy, seen);
      const pg = s.page[u], p = f.pages[pg] || (f.pages[pg] = this.newPage(f, pg));
      this.pool[p * PAGE + s.slot[u]] = d * 32 + (straight ? 16 : 0) + (answers[j] & 15);
    }
    this.stats.borrowed++;
    this.live.add(f); // as in search()
    return true;
  }

  /**
   * On eight-way tiles a way round a field often costs no more than the line
   * itself, so with fields the line must also clear them (#58): a tile's line
   * is clear if it is off every field and the tiles the line passes between
   * next (straight on, and diagonally) are clear.
   */
  private clear(s: Scratch, extra: Uint16Array | null, v: number, sx: number, sy: number, seen: number): boolean {
    const { cols, flags } = this.t;
    const x = v % cols, y = (v / cols) | 0;
    const ax = Math.abs(sx - x), ay = Math.abs(sy - y);
    if (!ax && !ay) return true;
    if (s.line[v] >= seen) return s.line[v] > seen;
    let ok = !(flags[v] & (T_NEBULA | T_RIFT)) && !(extra && extra[v]);
    if (ok) {
      const gx = Math.sign(sx - x), gy = Math.sign(sy - y);
      const on = v + gy * cols + gx, next = ax > ay ? v + gx : ay > ax ? v + gy * cols : on;
      ok = this.clear(s, extra, next, sx, sy, seen) && (ax === 0 || ay === 0 || this.clear(s, extra, on, sx, sy, seen));
    }
    s.line[v] = ok ? seen + 1 : seen;
    return ok;
  }

  private readonly tops = new WeakMap<Uint16Array, number>();

  private mostExtra(extra: Uint16Array): number {
    let m = this.tops.get(extra);
    if (m === undefined) {
      m = 0;
      for (const v of extra) if (v > m) m = v;
      this.tops.set(extra, m);
    }
    return m;
  }
}
