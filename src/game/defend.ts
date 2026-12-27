/**
 * Quick defend (#523): from an alert, send your nearest idle dots to the nest
 * under attack. It builds an ordinary `move` order, the same one a player
 * gives by hand, so it changes the world only through the command log.
 *
 * And the weak spot assist (a setting, off by default): an enemy nest your
 * idle dots could take now, and the same kind of order to strike it.
 */
import { moveOf } from '../sim/playtest';
import type { Command } from '../sim/commands';
import { NEUTRAL, UNIT_STATS } from '../sim/constants';
import { canEnter } from '../sim/gates';
import { UNIT_FEEDING, type World } from '../sim/world';
import { queryRadius } from '../sim/spatial';

/** A move order: what quick defend and a strike send. */
export type MoveCommand = Extract<Command, { t: 'move' }>;

export const DEFEND = {
  /** dots this far (world px) from a group's center join it */
  cluster: 200,
  /** send at least this many dots, and this many per attacker, counting dots already on the nest */
  min: 10,
  per: 1.5,
  /** dots that would take longer than this (s) to get there, by foot or through a warp gate, don't come: they'd be too late (playtest, #523) */
  secs: 10,
  /** another of your nests keeps this many of its dots: only the rest can come (playtest, #523) */
  keep: 8,
  /** dots this far (world px) beyond a nest's radius stand on it */
  on: 40,
} as const;

/** Is unit i idle: alive, not fighting, feeding or queued at a gate, and at its order point? As the bots see it (ai/bot/assess.ts). */
export function isIdle(w: World, i: number): boolean {
  // a Shield holding a wall (#534) stays on it
  if (!w.alive[i] || w.state[i] === UNIT_FEEDING || w.engaged[i] || w.via[i] || w.wallHold[i]) return false;
  const dx = w.ox[i] - w.x[i], dy = w.oy[i] - w.y[i];
  return dx * dx + dy * dy <= (w.arrive[i] * 1.8 + 6) ** 2;
}

/** p's idle dots that could be sent somewhere, in groups, and what each of p's nests can spare. */
export interface Pool {
  groups: { slots: number[]; x: number; y: number }[];
  /** per nest id of p's: dots it can give before it's down to DEFEND.keep */
  spare: Map<number, number>;
  /** per idle dot: the nest of p's it stands on, or -1 */
  home: Map<number, number>;
  /** p's dots on nest `skip` */
  there: number;
}

/**
 * p's idle dots, grouped. Dots on nest `skip` (the target) count in `there`
 * and aren't in the pool. Dots on another of p's nests can go down to
 * DEFEND.keep of it (playtest, #523), and on one under attack (in `busy`)
 * none can go.
 */
export function pool(w: World, p: number, skip = -1, busy: readonly number[] = []): Pool {
  const t = skip >= 0 ? w.nests[skip] : null;
  const mine = w.nests.filter((m) => m.owner === p && m.id !== skip);
  const out: Pool = { groups: [], spare: new Map(), home: new Map(), there: 0 };
  const sums: { sx: number; sy: number }[] = [];
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== p) continue;
    const x = w.x[i], y = w.y[i];
    if (t && (x - t.x) ** 2 + (y - t.y) ** 2 <= (t.r + 30) ** 2) {
      out.there++;
      continue;
    }
    let h = -1;
    for (const m of mine) if ((x - m.x) ** 2 + (y - m.y) ** 2 <= (m.r + DEFEND.on) ** 2) { h = m.id; break; }
    if (h >= 0) out.spare.set(h, (out.spare.get(h) ?? -DEFEND.keep) + 1);
    if (!isIdle(w, i) || (h >= 0 && busy.includes(h))) continue;
    out.home.set(i, h);
    let k = out.groups.findIndex((g, j) => (sums[j].sx / g.slots.length - x) ** 2 + (sums[j].sy / g.slots.length - y) ** 2 < DEFEND.cluster ** 2);
    if (k < 0) {
      k = out.groups.push({ slots: [], x: 0, y: 0 }) - 1;
      sums.push({ sx: 0, sy: 0 });
    }
    out.groups[k].slots.push(i);
    sums[k].sx += x;
    sums[k].sy += y;
  }
  out.groups.forEach((g, j) => ((g.x = sums[j].sx / g.slots.length), (g.y = sums[j].sy / g.slots.length)));
  return out;
}

/**
 * How long (s) quick defend's dots may take to get there now: the walk that
 * takes DEFEND.secs at the usual speed. So 17 s at the slower pace (#456),
 * where dots walk at 60%, and back to 10 s as its ending brings them up to speed.
 */
export const defendSecs = (w: World): number => Math.round(DEFEND.secs / moveOf(w));

/** Faster than any dot (world px/s): groups farther than `secs` of it in a straight line aren't routed, which saves path lookups. */
const FASTEST = Math.max(...UNIT_STATS.map((s) => s.speed)) * 1.5;

/**
 * Up to `need` of the pool's dots that get to (tx, ty) within `secs`,
 * walking or through a warp gate: the nearest group first and its dots
 * nearest the target first, so it takes what's asked and not a whole far
 * group. Unit slots, by group then distance; ties go to the lower uid, so the
 * pick is the same on every machine. Doesn't change the pool.
 */
export function pick(w: World, p: number, pl: Pool, tx: number, ty: number, need: number, secs: number): number[] {
  const out: number[] = [];
  if (need <= 0) return out;
  // a warp gate can bring a far group in time: then every group is routed
  const team = w.teamOf[p];
  const gate = w.gates.some((g) => canEnter(w, g, team, 1) || canEnter(w, g, team, -1));
  const reach = gate ? Infinity : (FASTEST * secs) ** 2;
  const near = pl.groups
    .map((g, k) => ({ g, k, d: (g.x - tx) ** 2 + (g.y - ty) ** 2 > reach ? Infinity : route(w, p, g.x, g.y, tx, ty) }))
    .filter((c) => c.d < Infinity)
    .sort((a, b) => a.d - b.d || a.k - b.k);
  const spare = new Map(pl.spare);
  const dist = (i: number) => (w.x[i] - tx) ** 2 + (w.y[i] - ty) ** 2;
  for (const { g, d } of near) {
    const slots = g.slots.slice().sort((a, b) => dist(a) - dist(b) || w.uid[a] - w.uid[b]);
    for (const s of slots) {
      if (out.length >= need) return out;
      if (d / pace(w, s) > secs) continue;
      const h = pl.home.get(s) ?? -1;
      if (h >= 0) {
        const left = spare.get(h) ?? 0;
        if (left <= 0) continue;
        spare.set(h, left - 1);
      }
      out.push(s);
    }
  }
  return out;
}

/** The move order sending unit slots `slots` of p's to nest n. */
function moveTo(w: World, p: number, slots: number[], nest: number): MoveCommand {
  const n = w.nests[nest];
  return { t: 'move', p, units: slots.map((s) => w.uid[s]).sort((a, b) => a - b), x: n.x, y: n.y, nest };
}

/**
 * The order that sends p's nearest idle dots to nest `nest`: DEFEND.per per
 * attacker, at least DEFEND.min, less the dots already on it. Null when it
 * needs none or none can come. Only dots that get there within defendSecs
 * come (see `pool` and `pick`).
 */
export function defendOrder(w: World, p: number, nest: number, attackers: number, busy: readonly number[] = []): MoveCommand | null {
  const n = w.nests[nest];
  if (!n || n.owner !== p) return null;
  const pl = pool(w, p, nest, busy);
  const units = pick(w, p, pl, n.x, n.y, Math.max(DEFEND.min, Math.ceil(attackers * DEFEND.per)) - pl.there, defendSecs(w));
  return units.length ? moveTo(w, p, units, nest) : null;
}

/** How far a dot walks from (x, y) to (tx, ty): on foot, or through a warp gate p's team can take, as the sim routes a move (sim/gates.ts routeMove). */
export function route(w: World, p: number, x: number, y: number, tx: number, ty: number): number {
  const tr = w.terrain, team = w.teamOf[p];
  let best = tr.pathDist(x, y, tx, ty, w.tick);
  for (const g of w.gates) {
    if (canEnter(w, g, team, 1)) best = Math.min(best, tr.pathDist(x, y, g.ax, g.ay, w.tick) + tr.pathDist(g.bx, g.by, tx, ty, w.tick));
    if (canEnter(w, g, team, -1)) best = Math.min(best, tr.pathDist(x, y, g.bx, g.by, w.tick) + tr.pathDist(g.ax, g.ay, tx, ty, w.tick));
  }
  return best;
}

/** A unit's top speed (world px/s), with its faction's modifier. */
const pace = (w: World, i: number) => moveOf(w) * UNIT_STATS[w.kind[i]].speed * w.factions[w.owner[i]].mods.kind[w.kind[i]].speed;

export const WEAK = {
  /** a strike is this many times the nest's defenders, and at least `min` dots */
  ratio: 2,
  min: 12,
  /** defenders count within the nest's radius plus this */
  guard: 90,
  /** and its dots get there within this (s), at either pace */
  secs: 10,
} as const;

/** A weak spot: the enemy nest, and the strike that could take it now. */
export interface Weak {
  nest: number;
  order: MoveCommand;
}

/**
 * The weak spot assist (#523, playtest): an enemy player's nest (not a wild
 * one) that p's idle dots could strike now, with WEAK.ratio times its
 * defenders (at least WEAK.min), all of them there within WEAK.secs. The
 * same rules as quick defend pick the dots, so a strike doesn't strip a nest
 * of yours, nor one under attack (`busy`). The fewest defenders win, then the
 * lower id. Null: none.
 */
export function weakSpot(w: World, p: number, busy: readonly number[] = [], scratch: number[] = []): Weak | null {
  const pl = pool(w, p, -1, busy);
  let best: Weak | null = null, bestDef = Infinity;
  for (const n of w.nests) {
    const s = strikeFrom(w, p, pl, n.id, bestDef, scratch);
    if (s) (best = { nest: n.id, order: s.order }), (bestDef = s.def);
  }
  return best;
}

/** The strike on enemy nest `nest` (see weakSpot), or null when it isn't one or p's idle dots can't make it now. */
export function strikeOrder(w: World, p: number, nest: number, busy: readonly number[] = [], scratch: number[] = []): MoveCommand | null {
  return strikeFrom(w, p, pool(w, p, -1, busy), nest, Infinity, scratch)?.order ?? null;
}

/** The strike on `nest` from pool pl, if it has fewer than `under` defenders. */
function strikeFrom(w: World, p: number, pl: Pool, nest: number, under: number, scratch: number[]): { def: number; order: MoveCommand } | null {
  const n = w.nests[nest];
  // a player's nest: wild ones are always there for the taking
  if (!n || n.owner < 0 || n.owner === NEUTRAL || !w.hostile(n.owner, p)) return null;
  let idle = 0;
  for (const g of pl.groups) idle += g.slots.length;
  if (idle < WEAK.min) return null;
  queryRadius(w, n.x, n.y, n.r + WEAK.guard, scratch);
  let def = 0;
  for (const j of scratch) if (!w.hostile(w.owner[j], n.owner)) def++;
  const need = Math.max(WEAK.min, Math.ceil(def * WEAK.ratio));
  if (def >= under || need > idle) return null;
  const units = pick(w, p, pl, n.x, n.y, need, WEAK.secs);
  return units.length < need ? null : { def, order: moveTo(w, p, units, nest) };
}
