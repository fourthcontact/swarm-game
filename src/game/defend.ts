/**
 * Quick defend (#523): from an alert, send your nearest idle dots to the nest
 * under attack. It builds an ordinary `move` order, the same one a player
 * gives by hand, so it changes the world only through the command log.
 *
 * And the enemy's weak spots, sparingly: a lightly held enemy nest close to
 * your army. Read on the client; it only draws a faint mark.
 */
import type { Command } from '../sim/commands';
import { NEUTRAL } from '../sim/constants';
import { UNIT_FEEDING, type World } from '../sim/world';
import { queryRadius } from '../sim/spatial';

/** A move order: what quick defend sends. */
export type MoveCommand = Extract<Command, { t: 'move' }>;

export const DEFEND = {
  /** dots this far (world px) from a group's center join it */
  cluster: 200,
  /** send at least this many dots, and this many per attacker */
  min: 10,
  per: 1.5,
  /** idle dots farther than this walk (world px) don't come */
  far: 1600,
} as const;

/** Is unit i idle: alive, not fighting, feeding or queued at a gate, and at its order point? As the bots see it (ai/bot/assess.ts). */
export function isIdle(w: World, i: number): boolean {
  if (!w.alive[i] || w.state[i] === UNIT_FEEDING || w.engaged[i] || w.via[i]) return false;
  const dx = w.ox[i] - w.x[i], dy = w.oy[i] - w.y[i];
  return dx * dx + dy * dy <= (w.arrive[i] * 1.8 + 6) ** 2;
}

/**
 * The order that sends p's nearest idle groups to nest `nest`, enough for
 * `attackers` (at least DEFEND.min dots, if there are that many), or null
 * when none can come. Dots standing on another of p's nests that is under
 * attack (in `busy`) stay put. Ties go to the lower uid, so the pick is the
 * same on every machine.
 */
export function defendOrder(w: World, p: number, nest: number, attackers: number, busy: readonly number[] = []): MoveCommand | null {
  const n = w.nests[nest];
  if (!n || n.owner !== p) return null;
  const guard = busy.filter((b) => b !== nest).map((b) => w.nests[b]);
  const groups: { slots: number[]; sx: number; sy: number }[] = [];
  for (let i = 0; i < w.n; i++) {
    if (w.owner[i] !== p || !isIdle(w, i)) continue;
    const x = w.x[i], y = w.y[i];
    // already there
    if ((x - n.x) ** 2 + (y - n.y) ** 2 <= (n.r + 30) ** 2) continue;
    if (guard.some((g) => (x - g.x) ** 2 + (y - g.y) ** 2 <= (g.r + 40) ** 2)) continue;
    let g = groups.find((c) => (c.sx / c.slots.length - x) ** 2 + (c.sy / c.slots.length - y) ** 2 < DEFEND.cluster ** 2);
    if (!g) groups.push((g = { slots: [], sx: 0, sy: 0 }));
    g.slots.push(i);
    g.sx += x;
    g.sy += y;
  }
  const near = groups
    .map((g, k) => ({ g, k, d: w.terrain.pathDist(g.sx / g.slots.length, g.sy / g.slots.length, n.x, n.y, w.tick) }))
    .filter((c) => c.d <= DEFEND.far)
    .sort((a, b) => a.d - b.d || a.k - b.k);
  const need = Math.max(DEFEND.min, Math.ceil(attackers * DEFEND.per));
  const units: number[] = [];
  for (const { g } of near) {
    if (units.length >= need) break;
    for (const s of g.slots) units.push(w.uid[s]);
  }
  if (!units.length) return null;
  units.sort((a, b) => a - b);
  return { t: 'move', p, units, x: n.x, y: n.y, nest: n.id };
}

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
