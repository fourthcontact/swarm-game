/**
 * What the ground remembers of the match (#456): where feet went, where they
 * fought, who died where, and whose ground it became. Kept for every look at once,
 * so switching looks, or opening a prepared fight, never starts on clean ground.
 * Client side only, from what the renderer already sees.
 */
import { Kind, NEUTRAL, TICK_HZ } from '../sim/constants';
import type { World } from '../sim/world';

/** map units a cell */
export const CELL = 4;
/** ticks between two looks at the same dot: a quarter of them each tick, so no frame pays for all */
const EVERY = 4;
export const HUSKS = 4000;

/** The dead, one by one, oldest first in a ring. */
export class Husks {
  readonly x = new Float32Array(HUSKS);
  readonly y = new Float32Array(HUSKS);
  /** tick it fell */
  readonly t = new Float32Array(HUSKS);
  readonly owner = new Uint8Array(HUSKS);
  /** 0 none, 1 lying, 2 carried, 3 laid to rest */
  readonly state = new Uint8Array(HUSKS);
  head = 0;
  count = 0;

  add(x: number, y: number, owner: number, t: number): void {
    const h = this.head;
    this.head = (h + 1) % HUSKS;
    this.count = Math.min(HUSKS, this.count + 1);
    this.x[h] = x;
    this.y[h] = y;
    this.t[h] = t;
    this.owner[h] = owner;
    this.state[h] = 1;
  }

  copy(o: Husks): void {
    for (const k of ['x', 'y', 't', 'owner', 'state'] as const) this[k].set(o[k] as never);
    this.head = o.head;
    this.count = o.count;
  }
}

export class Memory {
  cols = 1;
  rows = 1;
  /** 0..255 a cell */
  feet = new Uint8Array(1);
  churn = new Uint8Array(1);
  dead = new Uint8Array(1);
  /** whose dead lie here (the last) */
  whose = new Uint8Array(1);
  /** whose ground, and how strongly */
  owner = new Uint8Array(1);
  dye = new Uint8Array(1);
  /** burnt ground, where many fell close together. One death alone stays under what shows. */
  scorch = new Uint8Array(1);
  /** where a nova or a barrage hit: 255 in the middle, straight down to 0 at the edge of the mark. The shader makes a rim and a floor of it. */
  crater = new Uint8Array(1);
  readonly husks = new Husks();
  /** bumped whenever the maps change */
  version = 0;
  private last = 0;
  /** where the slow fade has got to, and how often each map has been round */
  private at = 0;
  private round = 0;
  /** per nest: its owner when last seen, and the tick it took hold */
  private held: { owner: number; since: number }[] = [];

  private size(w: World): void {
    this.cols = Math.ceil(w.width / CELL) + 1;
    this.rows = Math.ceil(w.height / CELL) + 1;
    const n = this.cols * this.rows;
    for (const k of ['feet', 'churn', 'dead', 'whose', 'owner', 'dye', 'scorch', 'crater'] as const) this[k] = new Uint8Array(n);
    this.husks.count = this.husks.head = 0;
    this.husks.state.fill(0);
    this.held = [];
    this.at = this.round = 0;
    this.last = w.tick;
  }

  /** A new match. */
  start(w: World): void {
    this.size(w);
    this.version++;
  }

  clone(): Memory {
    const m = new Memory();
    m.set(this);
    return m;
  }

  /** Become a copy of `o`. */
  set(o: Memory): void {
    Object.assign(this, { cols: o.cols, rows: o.rows, last: o.last, at: o.at, round: o.round, version: this.version + 1, held: o.held.map((h) => ({ ...h })) });
    for (const k of ['feet', 'churn', 'dead', 'whose', 'owner', 'dye', 'scorch', 'crater'] as const) this[k] = o[k].slice();
    this.husks.copy(o.husks);
  }

  /** Spread `v` over the four cells round a point, so marks move smoothly. */
  private splat(m: Uint8Array, x: number, y: number, v: number): void {
    const gx = x / CELL, gy = y / CELL, cx = Math.floor(gx), cy = Math.floor(gy);
    if (cx < 0 || cy < 0 || cx >= this.cols - 1 || cy >= this.rows - 1) return;
    const fx = gx - cx, fy = gy - cy, k = cy * this.cols + cx;
    m[k] = Math.min(255, m[k] + v * (1 - fx) * (1 - fy));
    m[k + 1] = Math.min(255, m[k + 1] + v * fx * (1 - fy));
    m[k + this.cols] = Math.min(255, m[k + this.cols] + v * (1 - fx) * fy);
    m[k + this.cols + 1] = Math.min(255, m[k + this.cols + 1] + v * fx * fy);
  }

  /** Someone of `f` claims the cell a little: their own deepens, a rival's washes out first. */
  private paint(k: number, f: number, v: number, cap: number): void {
    if (this.owner[k] === f || !this.dye[k]) {
      this.owner[k] = f;
      if (this.dye[k] < cap) this.dye[k] = Math.min(cap, this.dye[k] + v);
    } else if (this.dye[k] > v * 2) this.dye[k] -= v * 2;
    else {
      this.owner[k] = f;
      this.dye[k] = v;
    }
  }

  /** This step's deaths and events, before they are cleared. */
  note(w: World): void {
    for (let k = 0; k < w.deaths.length; k += 4) {
      const x = w.deaths[k], y = w.deaths[k + 1], f = w.deaths[k + 2];
      this.splat(this.dead, x, y, 70);
      this.splat(this.churn, x, y, 40);
      // (wide, so a battlefield is one patch and not a rash of dots)
      for (let q = 0; q < 5; q++) this.splat(this.scorch, x + (q % 2) * (q - 2) * 7, y + ((q + 1) % 2) * (q - 2) * 3.5, 6);
      const c = Math.round(y / CELL) * this.cols + Math.round(x / CELL);
      for (const q of [c, c + 1, c - 1, c + this.cols, c - this.cols]) if (q >= 0 && q < this.whose.length) this.whose[q] = f;
      if (!w.deaths[k + 3]) this.husks.add(x + (Math.random() - 0.5) * 2, y + (Math.random() - 0.5) * 2, f, w.tick);
    }
    for (const e of w.fx) if (e.type === 'nova' || e.type === 'barrageHit' || e.type === 'neutralize') {
      this.disc(this.churn, e.x, e.y, e.r, e.type === 'neutralize' ? 90 : 150);
      if (e.type !== 'neutralize') this.pit(e.x, e.y, e.r * 0.5);
    }
  }

  /** One laid to rest at a nest: a midden's worth of grey. */
  bury(x: number, y: number): void {
    this.splat(this.dead, x, y, 160);
  }

  /** A blast's mark, a little out of round, no two the same way. */
  private pit(x: number, y: number, r: number): void {
    const c = Math.ceil((r * 1.15) / CELL), cx = Math.round(x / CELL), cy = Math.round(y / CELL), turn = x * 0.37 + y * 0.61;
    for (let j = -c; j <= c; j++) for (let i = -c; i <= c; i++) {
      const gx = cx + i, gy = cy + j;
      if (gx < 0 || gy < 0 || gx >= this.cols || gy >= this.rows) continue;
      const dx = gx * CELL - x, dy = gy * CELL - y, a = Math.atan2(dy, dx);
      const d = Math.hypot(dx, dy) / (r * (1 + 0.07 * Math.sin(a * 3 + turn) + 0.05 * Math.sin(a * 5 - turn * 2)));
      const k = gy * this.cols + gx;
      if (d < 1) this.crater[k] = Math.max(this.crater[k], 255 * (1 - d));
    }
  }

  private disc(m: Uint8Array, x: number, y: number, r: number, v: number, rough = 0.4): void {
    const c = Math.ceil(r / CELL), cx = Math.round(x / CELL), cy = Math.round(y / CELL);
    for (let j = -c; j <= c; j++) for (let i = -c; i <= c; i++) {
      const d = Math.hypot(i, j) / c, gx = cx + i, gy = cy + j;
      if (d > 1 || gx < 0 || gy < 0 || gx >= this.cols || gy >= this.rows) continue;
      const k = gy * this.cols + gx;
      m[k] = Math.max(m[k], v * (1 - d * d) * (1 - rough * Math.random()));
    }
  }

  /** Look at the dots, each a few times a second of match time. */
  step(w: World): void {
    const ticks = Math.min(20, w.tick - this.last);
    if (ticks < 1) return;
    this.last = w.tick;
    this.version++;
    const { cols, rows } = this;
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i]) continue;
      // how often this dot's turn came round in these ticks
      const k4 = Math.floor((w.tick + i) / EVERY) - Math.floor((w.tick - ticks + i) / EVERY);
      if (!k4) continue;
      const x = w.x[i], y = w.y[i], f = w.wild[i] ? NEUTRAL : w.owner[i];
      const v2 = w.vx[i] * w.vx[i] + w.vy[i] * w.vy[i], big = w.kind[i] === Kind.Tank ? 1.6 : 1;
      if (w.engaged[i]) this.splat(this.churn, x, y, 9 * k4);
      else if (v2 > 16) this.splat(this.feet, x, y, 9 * k4 * big);
      if (f === NEUTRAL) continue;
      const cx = Math.round(x / CELL), cy = Math.round(y / CELL);
      for (let j = -2; j <= 2; j++) for (let q = -2; q <= 2; q++) {
        const d2 = j * j + q * q, gx = cx + q, gy = cy + j;
        if (d2 > 5 || gx < 0 || gy < 0 || gx >= cols || gy >= rows) continue;
        this.paint(gy * cols + gx, f, (d2 < 2 ? 9 : 4) * k4, 150);
      }
    }
    this.nests(w, ticks);
    this.fade(ticks);
  }

  /** A nest dyes a pool round itself: it grows as the nest settles in, and with its level. */
  private nests(w: World, ticks: number): void {
    for (const n of w.nests) {
      const h = (this.held[n.id] ??= { owner: n.owner, since: -1e6 });
      if (h.owner !== n.owner) {
        h.owner = n.owner;
        h.since = w.tick;
      }
      if (n.owner < 0 || n.owner === NEUTRAL) continue;
      // each in turn, so a big map costs no more a step
      if ((w.tick + n.id * EVERY) % 20 >= ticks) continue;
      const grow = Math.min(1, (w.tick - h.since) / (8 * TICK_HZ));
      const R = (52 + 16 * n.level) * (0.3 + 0.7 * grow), c = Math.ceil((R * 1.25) / CELL), cx = Math.round(n.x / CELL), cy = Math.round(n.y / CELL);
      for (let j = -c; j <= c; j++) for (let i = -c; i <= c; i++) {
        const gx = cx + i, gy = cy + j;
        if (gx < 0 || gy < 0 || gx >= this.cols || gy >= this.rows) continue;
        const a = Math.atan2(j, i), d = (Math.hypot(i, j) * CELL) / (R * (1 + 0.13 * Math.sin(a * 3 + n.id * 1.7) + 0.09 * Math.sin(a * 5 - n.id) + 0.05 * Math.sin(a * 11 + n.id * 0.3)));
        if (d < 1) this.paint(gy * this.cols + gx, n.owner, 12, 215 - 95 * d);
      }
    }
  }

  /** Everything fades by one step in 255 at a time, a slice of the map a step. */
  private fade(ticks: number): void {
    const n = this.feet.length, PASS = 0.42 * TICK_HZ;
    let left = Math.ceil((n * ticks) / PASS);
    while (left-- > 0) {
      const k = this.at;
      if (this.dye[k]) this.dye[k]--;
      if (this.feet[k] && this.round % 3 !== 0) this.feet[k]--;
      if (this.churn[k] && this.round % 3 === 0) this.churn[k]--;
      if (this.scorch[k] && this.round % 2 === 0) this.scorch[k]--;
      if (this.crater[k] && this.round % 2 === 0) this.crater[k]--;
      if (this.dead[k] && this.round % 8 === 0) this.dead[k]--;
      if (++this.at >= n) {
        this.at = 0;
        this.round++;
      }
    }
  }
}
