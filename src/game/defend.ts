/**
 * Quick defend (#523): from an alert, send your nearest idle dots to the nest
 * under attack. It builds an ordinary `move` order, the same one a player
 * gives by hand, so it changes the world only through the command log.
 *
 * And the enemy's weak spots, sparingly: a lightly held enemy nest close to
 * your army. Read on the client; it only draws a faint mark.
 */
import type { Command } from '../sim/commands';
import { NEUTRAL, UNIT_STATS } from '../sim/constants';
import { canEnter } from '../sim/gates';
import { UNIT_FEEDING, type World } from '../sim/world';
import { queryRadius } from '../sim/spatial';

/** A move order: what quick defend sends. */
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
  if (!w.alive[i] || w.state[i] === UNIT_FEEDING || w.engaged[i] || w.via[i]) return false;
  const dx = w.ox[i] - w.x[i], dy = w.oy[i] - w.y[i];
  return dx * dx + dy * dy <= (w.arrive[i] * 1.8 + 6) ** 2;
}

/**
 * The order that sends p's nearest idle dots to nest `nest`: DEFEND.per per
 * attacker, at least DEFEND.min, less the dots already on it. Null when it
 * needs none or none can come. Only dots that get there within DEFEND.secs
 * come, walking or through a warp gate. It doesn't strip p's other nests (playtest,
 * #523): each keeps DEFEND.keep dots, and one under attack (in `busy`) keeps
 * all. Dots go one by one, the nearest group first and its dots nearest the
 * nest first, so it sends what's asked and not a whole far group. Ties go to
 * the lower uid, so the pick is the same on every machine.
 */
export function defendOrder(w: World, p: number, nest: number, attackers: number, busy: readonly number[] = []): MoveCommand | null {
  const n = w.nests[nest];
  if (!n || n.owner !== p) return null;
  const mine = w.nests.filter((m) => m.owner === p && m.id !== nest);
  const home = (x: number, y: number): number => {
    for (const m of mine) if ((x - m.x) ** 2 + (y - m.y) ** 2 <= (m.r + DEFEND.on) ** 2) return m.id;
    return -1;
  };
  let there = 0;
  const spare = new Map<number, number>();
  const groups: { slots: number[]; sx: number; sy: number }[] = [];
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== p) continue;
    const x = w.x[i], y = w.y[i];
    if ((x - n.x) ** 2 + (y - n.y) ** 2 <= (n.r + 30) ** 2) {
      there++;
      continue;
    }
    const h = home(x, y);
    if (h >= 0) spare.set(h, (spare.get(h) ?? -DEFEND.keep) + 1);
    if (!isIdle(w, i) || (h >= 0 && busy.includes(h))) continue;
    let g = groups.find((c) => (c.sx / c.slots.length - x) ** 2 + (c.sy / c.slots.length - y) ** 2 < DEFEND.cluster ** 2);
    if (!g) groups.push((g = { slots: [], sx: 0, sy: 0 }));
    g.slots.push(i);
    g.sx += x;
    g.sy += y;
  }
  const need = Math.max(DEFEND.min, Math.ceil(attackers * DEFEND.per)) - there;
  if (need <= 0) return null;
  const near = groups
    .map((g, k) => ({ g, k, d: route(w, p, g.sx / g.slots.length, g.sy / g.slots.length, n.x, n.y) }))
    .sort((a, b) => a.d - b.d || a.k - b.k);
  const dist = (i: number) => (w.x[i] - n.x) ** 2 + (w.y[i] - n.y) ** 2;
  const units: number[] = [];
  for (const { g, d } of near) {
    g.slots.sort((a, b) => dist(a) - dist(b) || w.uid[a] - w.uid[b]);
    for (const s of g.slots) {
      if (units.length >= need) break;
      if (d / pace(w, s) > DEFEND.secs) continue;
      const h = home(w.x[s], w.y[s]);
      if (h >= 0) {
        const left = spare.get(h) ?? 0;
        if (left <= 0) continue;
        spare.set(h, left - 1);
      }
      units.push(w.uid[s]);
    }
  }
  if (!units.length) return null;
  units.sort((a, b) => a - b);
  return { t: 'move', p, units, x: n.x, y: n.y, nest: n.id };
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
const pace = (w: World, i: number) => UNIT_STATS[w.kind[i]].speed * w.factions[w.owner[i]].mods.kind[w.kind[i]].speed;

export const WEAK = {
  /** an enemy nest this close (world px) to the center of your biggest group */
  reach: 520,
  /** your group must be at least this big, and this many times the nest's defenders */
  army: 20,
  ratio: 3,
  /** defenders count within the nest's radius plus this */
  guard: 90,
} as const;

/**
 * A nest of one of `p`'s foes (not a wild one) that p's biggest group could take: within
 * WEAK.reach of it, with WEAK.ratio times fewer defenders. The fewest
 * defenders win, then the nearest, then the lower id. -1: none.
 */
export function weakSpot(w: World, p: number, scratch: number[] = []): number {
  const groups: { k: number; sx: number; sy: number }[] = [];
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== p) continue;
    const x = w.x[i], y = w.y[i];
    let g = groups.find((c) => (c.sx / c.k - x) ** 2 + (c.sy / c.k - y) ** 2 < DEFEND.cluster ** 2);
    if (!g) groups.push((g = { k: 0, sx: 0, sy: 0 }));
    g.k++;
    g.sx += x;
    g.sy += y;
  }
  let big = null as (typeof groups)[number] | null;
  for (const g of groups) if (!big || g.k > big.k) big = g;
  if (!big || big.k < WEAK.army) return -1;
  const cx = big.sx / big.k, cy = big.sy / big.k;
  let best = -1, bestDef = Infinity, bestD = Infinity;
  for (const n of w.nests) {
    // a player's nest: wild ones are always there for the taking
    if (n.owner < 0 || n.owner === NEUTRAL || !w.hostile(n.owner, p)) continue;
    const d = (n.x - cx) ** 2 + (n.y - cy) ** 2;
    if (d > WEAK.reach ** 2) continue;
    queryRadius(w, n.x, n.y, n.r + WEAK.guard, scratch);
    let def = 0;
    for (const j of scratch) if (!w.hostile(w.owner[j], n.owner)) def++;
    if (def * WEAK.ratio > big.k) continue;
    if (def < bestDef || (def === bestDef && (d < bestD || (d === bestD && n.id < best)))) {
      best = n.id;
      bestDef = def;
      bestD = d;
    }
  }
  return best;
}
