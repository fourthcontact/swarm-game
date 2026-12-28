/**
 * Your groups (Tactical, #456): which of your dots stand or march together,
 * read from the world on the client. A group is a crowd, not an object the
 * player manages: walk two together and they are one, send some off and they
 * are two. Nothing here changes the world or is hashed.
 *
 * Only crowded dots tie a group together, so a thin line of new dots walking
 * to a rally point doesn't join home to the front. Dots at home on a nest of
 * yours (told to be there, and there) are that nest's group, so an army
 * passing through doesn't pick up its guard.
 */
import { TICK_HZ } from '../../sim/constants';
import { inArmy, type Nest, type World } from '../../sim/world';

export const GROUP = {
  /** a dot with `crowd` others of yours this near (world px) is in a crowd */
  dense: 40,
  crowd: 4,
  /** crowded dots this near one another are one group (FORMATION.near, a little less) */
  join: 80,
  /** and those of one group stay one until this far apart, so its label doesn't flicker as clumps touch */
  stay: 120,
  /**
   * dots this far beyond a nest's radius, and told to be within `aim` of its
   * middle (new dots are, and those sent onto it), are at home on it. An army
   * parked beside the nest was sent somewhere else, so it stays in one piece.
   */
  home: 40,
  aim: 8,
  /** and a big crowd on a nest spreads farther: this (world px) times the square root of its dots */
  spread: 5.5,
  /** a group shows from `show` dots and goes below `hide`, once either has held for `wait` seconds */
  show: 10,
  hide: 6,
  wait: 1,
  /** clumps smaller than this aren't followed at all */
  track: 4,
} as const;

/** Dots that stand closer (the `?scale` trials' spacing) take less room on a nest and round a group's thickest part. */
export const closer = (w: World): number => Math.max(0.6, w.rules.spacing ?? 1);

/**
 * How near dots are one group (world px): `dense`, `join` and `stay` as in GROUP, and `march`, which is `stay` for
 * those of a group sent to the same place. Where dots stand closer the first three are short, so two groups side by
 * side keep a label each, but an army strung out on its way is still one.
 */
export const REACH = {
  usual: { dense: GROUP.dense, join: GROUP.join, stay: GROUP.stay, march: GROUP.stay },
  close: { dense: 20, join: 30, stay: 40, march: 72 },
};
type Reach = { dense: number; join: number; stay: number; march: number };
const reachOf = (w: World): Reach => ((w.rules.spacing ?? 1) < 1 ? REACH.close : REACH.usual);

/** The grid's cell (world px): dots sharing one are always within GROUP.join. */
const CELL = 20;
/** Keeps a cell's two coordinates apart in one number. */
const ROW = 4096;
const REACH_DENSE = Math.ceil(GROUP.dense / CELL);
const REACH_STAY = Math.ceil(GROUP.stay / CELL);

export interface Group {
  /** kept from look to look while most of the group stays the same */
  id: number;
  uids: number[];
  /** dots of each kind */
  counts: number[];
  /** the nest of yours it is at home on, or -1 */
  nest: number;
  /** its label shows: see GROUP.show */
  shown: boolean;
  /** tick since when `shown` has disagreed with its size, or -1 */
  flip: number;
}

/** Finds a player's groups and keeps their ids steady. */
export class GroupTracker {
  /** every clump at the last look, biggest first, shown or not */
  groups: Group[] = [];
  private was = new Map<number, number>();
  private nextId = 1;

  update(w: World, me: number): Group[] {
    const cells = new Map<number, number[]>(), near = closer(w), far = reachOf(w);
    const mine = w.nests.filter((n) => n.owner === me);
    const home = new Map<number, number[]>();
    // where each of your dots is told to stand: a nest of yours, or not
    // (with the `?scale` trials' sizes a machine's dots each get a place of their own in the nest: anywhere in it counts)
    const told = (i: number) => mine.find((n) => within(n, w.ox[i], w.oy[i], w.rules.sizes ? n.r : GROUP.aim));
    const onto = new Map<number, number>();
    for (let i = 0; i < w.n; i++) {
      const n = w.owner[i] === me && w.alive[i] ? told(i) : undefined;
      if (n) onto.set(n.id, (onto.get(n.id) ?? 0) + 1);
    }
    for (let i = 0; i < w.n; i++) {
      // a Shield holding a wall (#534) stays on it when the rest are sent, so it isn't in the group
      if (w.owner[i] !== me || !inArmy(w, i) || w.wallHold[i]) continue;
      const at = told(i);
      if (at && within(at, w.x[i], w.y[i], Math.max(at.r + GROUP.home * near, GROUP.spread * near * Math.sqrt(onto.get(at.id)!)))) {
        const h = home.get(at.id);
        if (h) h.push(i);
        else home.set(at.id, [i]);
        continue;
      }
      const k = Math.floor(w.x[i] / CELL) * ROW + Math.floor(w.y[i] / CELL);
      const c = cells.get(k);
      if (c) c.push(i);
      else cells.set(k, [i]);
    }
    const root = new Map<number, number>();
    const find = (i: number): number => {
      let r = i;
      while (root.get(r) !== r) r = root.get(r)!;
      root.set(i, r);
      return r;
    };
    const union = (a: number, b: number): void => {
      const ra = find(a), rb = find(b);
      if (ra !== rb) root.set(Math.max(ra, rb), Math.min(ra, rb));
    };
    // the crowded dots of each cell; the rest are strays
    const cores = new Map<number, number[]>();
    const strays: number[] = [];
    for (const [k, c] of cells) {
      const full = c.length > GROUP.crowd;
      const list = full ? c : c.filter((i) => crowded(w, cells, k, i, far.dense) || (strays.push(i), false));
      if (!list.length) continue;
      cores.set(k, list);
      for (const i of list) root.set(i, i);
      for (const i of list) union(list[0], i);
    }
    const old = (i: number) => this.was.get(w.uid[i]) ?? 0;
    for (const [k, c] of cores) {
      for (let dx = 0; dx <= REACH_STAY; dx++) {
        for (let dy = dx ? -REACH_STAY : 1; dy <= REACH_STAY; dy++) {
          const o = cores.get(k + dx * ROW + dy);
          if (!o || find(c[0]) === find(o[0])) continue;
          if (c.some((a) => o.some((b) => near2(w, a, b) <= (!old(a) || old(a) !== old(b) ? far.join : sameWay(w, a, b, far.join) ? far.march : far.stay) ** 2))) union(c[0], o[0]);
        }
      }
    }
    const found = new Map<number, number[]>();
    const put = (r: number, i: number) => {
      const g = found.get(r);
      if (g) g.push(i);
      else found.set(r, [i]);
    };
    for (const c of cores.values()) for (const i of c) put(find(i), i);
    // a stray goes with the nearest crowd in reach, and ties nothing together
    for (const i of strays) {
      const near = nearest(w, cores, i, far.join);
      if (near >= 0) put(find(near), i);
    }
    this.groups = this.name(w, [...[...home].map(([nest, dots]) => ({ nest, dots })), ...[...found.values()].map((dots) => ({ nest: -1, dots }))]);
    this.was.clear();
    for (const g of this.groups) for (const u of g.uids) this.was.set(u, g.id);
    return this.groups;
  }

  /** Give each clump the id of the group most of its dots came from: the biggest share first, so a split leaves the id with the bigger part. */
  private name(w: World, clumps: { nest: number; dots: number[] }[]): Group[] {
    const claims: { k: number; id: number; n: number }[] = [];
    clumps.forEach((c, k) => {
      const from = new Map<number, number>();
      for (const i of c.dots) {
        const id = this.was.get(w.uid[i]);
        if (id) from.set(id, (from.get(id) ?? 0) + 1);
      }
      for (const [id, n] of from) claims.push({ k, id, n });
    });
    claims.sort((a, b) => b.n - a.n || a.id - b.id || a.k - b.k);
    const ids = new Map<number, number>(), taken = new Set<number>();
    for (const c of claims) {
      if (ids.has(c.k) || taken.has(c.id)) continue;
      ids.set(c.k, c.id);
      taken.add(c.id);
    }
    const last = new Map(this.groups.map((g) => [g.id, g]));
    const out: Group[] = [];
    clumps.forEach(({ nest, dots }, k) => {
      if (dots.length < GROUP.track) return;
      const counts = [0, 0, 0, 0];
      for (const i of dots) counts[w.kind[i]]++;
      const id = ids.get(k) ?? this.nextId++, old = last.get(id);
      const g: Group = { id, uids: dots.map((i) => w.uid[i]), counts, nest, shown: old?.shown ?? false, flip: old?.flip ?? -1 };
      if (g.shown ? dots.length >= GROUP.hide : dots.length < GROUP.show) g.flip = -1;
      else if (g.flip < 0) g.flip = w.tick;
      else if (w.tick - g.flip >= GROUP.wait * TICK_HZ) (g.shown = !g.shown), (g.flip = -1);
      out.push(g);
    });
    return out.sort((a, b) => b.uids.length - a.uids.length || a.id - b.id);
  }
}

const within = (n: Nest, x: number, y: number, r: number): boolean => (x - n.x) ** 2 + (y - n.y) ** 2 <= r * r;
const near2 = (w: World, a: number, b: number): number => (w.x[a] - w.x[b]) ** 2 + (w.y[a] - w.y[b]) ** 2;

/** Are a and b told to stand within `r` of one another? */
const sameWay = (w: World, a: number, b: number, r: number): boolean => (w.ox[a] - w.ox[b]) ** 2 + (w.oy[a] - w.oy[b]) ** 2 <= r * r;

/** Has unit i, in cell k, GROUP.crowd others within `dense`? */
function crowded(w: World, cells: Map<number, number[]>, k: number, i: number, dense: number): boolean {
  let n = 0;
  for (let dx = -REACH_DENSE; dx <= REACH_DENSE; dx++) {
    for (let dy = -REACH_DENSE; dy <= REACH_DENSE; dy++) {
      for (const j of cells.get(k + dx * ROW + dy) ?? []) if (j !== i && near2(w, i, j) <= dense ** 2 && ++n >= GROUP.crowd) return true;
    }
  }
  return false;
}

/** The crowded dot nearest to unit i, within `join`; -1: none. */
function nearest(w: World, cores: Map<number, number[]>, i: number, join: number): number {
  const cx = Math.floor(w.x[i] / CELL), cy = Math.floor(w.y[i] / CELL), R = Math.ceil(join / CELL);
  let best = -1, bd = join ** 2;
  for (let dx = -R; dx <= R; dx++) {
    for (let dy = -R; dy <= R; dy++) {
      for (const j of cores.get((cx + dx) * ROW + cy + dy) ?? []) {
        const d = near2(w, i, j);
        if (d < bd || (d === bd && j < best)) (best = j), (bd = d);
      }
    }
  }
  return best;
}
