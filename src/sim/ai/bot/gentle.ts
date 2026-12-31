// Gentle bots (#117, split out in #344): who counts as a player, whose turn it
// is to attack players, and calling groups back outside a bot's turn.
import { NEUTRAL } from '../../constants';
import { moveOf } from '../../playtest';
import { orderX, orderY, type Nest, type World } from '../../world';
import { RECALL_NEAR, type Gentle } from './config';
import type { Bot } from './index';

/**
 * Players as a bitmask: human seats that no bot is driving (a dropped player's
 * seat bot is fair game). Built once per think, not per nest (#315).
 */
export function playerMask(w: World): number {
  let driven = 0, mask = 0;
  for (const b of w.bots) driven |= 1 << b.faction;
  for (let f = 0; f < NEUTRAL; f++) if (w.factions[f].human && !(driven & (1 << f))) mask |= 1 << f;
  return mask;
}
export const isPlayer = (players: number, f: number): boolean => f >= 0 && f < NEUTRAL && (players & (1 << f)) !== 0;

/** Where a `turnOwner` replay got to, per world: `at` after cycle `k`, for inputs `key`. */
interface TurnReplay {
  key: string;
  k: number;
  at: number;
}
const turnReplays = new WeakMap<World, TurnReplay>();

/**
 * Whose turn cycle `k` is among the gentle bots that face a player (#117):
 * round-robin in faction order, each turn going to the next bot after the
 * last one that was still in the match when its cycle began. Replayed from
 * cycle 0, so an elimination doesn't skip a bot or repeat one.
 *
 * The replay depends only on `g`, the rotation and its bots' elimination
 * ticks, so it resumes from the last call's cycle while those are unchanged,
 * instead of costing more each cycle of a long match (#315). Exported for tests.
 */
export function turnOwner(w: World, g: Gentle, k: number, players: number): number {
  const all = w.bots.filter((b) => b.gentleFacing(w, players)).map((b) => b.faction);
  if (!all.length) return -1;
  let key = `${g.grace},${g.turn},${g.rest}`;
  for (const f of all) key += `|${f}:${w.factions[f].eliminated ? w.factions[f].eliminatedTick : -1}`;
  const cycle = g.turn + g.rest;
  const memo = turnReplays.get(w);
  let c = 0, at = -1;
  if (memo && memo.key === key && memo.k <= k) (c = memo.k + 1), (at = memo.at);
  for (; c <= k; c++) {
    const start = g.grace + c * cycle;
    let next = -1;
    for (let j = 1; j <= all.length; j++) {
      const f = all[(at + j + all.length) % all.length];
      const fa = w.factions[f];
      if (!fa.eliminated || fa.eliminatedTick > start) {
        next = (at + j + all.length) % all.length;
        break;
      }
    }
    if (next < 0) return -1;
    at = next;
  }
  turnReplays.set(w, { key, k, at });
  return all[at];
}

/**
 * May this bot attack players' nests now? Always, unless it's gentle (#117):
 * then not before the grace period, and after it only in turns. Gentle bots
 * with a player to fight share one rotation, so however many there are, one
 * at a time goes after players, for `turn` ticks in every `turn + rest`.
 * Derived from the tick and elimination ticks, so snapshots carry nothing new.
 */
export function playersOpen(b: Bot, w: World, players = playerMask(w)): boolean {
  const g = b.d.gentle;
  if (!g) return true;
  const t = w.tick - g.grace;
  if (t < 0) return false;
  const cycle = g.turn + g.rest;
  // Longer when dots walk slower, or its attacks are called back on the way; still one bot's turn a cycle.
  if (t % cycle >= g.turn / moveOf(w)) return false;
  return turnOwner(w, g, Math.floor(t / cycle), players) === b.faction;
}

/** Has this bot a player (a human seat no bot is driving) as an enemy? */
export function facesPlayer(b: Bot, w: World, players: number): boolean {
  for (let f = 0; f < NEUTRAL; f++) if (w.factions[f].active && isPlayer(players, f) && w.hostile(f, b.faction)) return true;
  return false;
}

/**
 * Outside its turn, a gentle bot calls back groups still marching on a
 * player's nest, so its attacks don't land on top of the next bot's (#117).
 * Dots already at the nest (fighting there) finish the fight.
 */
export function recallFromPlayers(b: Bot, w: World, mine: Nest[], players: number): void {
  if (!mine.length) return;
  const me = b.faction;
  const targets = w.nests.filter((n) => isPlayer(players, n.owner) && w.hostile(n.owner, me));
  if (!targets.length) return;
  // One pass over the units, not one per player nest (#315). Groups stay in nest order.
  const groups: number[][] = targets.map(() => []);
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== me || w.engaged[i]) continue;
    for (let k = 0; k < targets.length; k++) {
      const n = targets[k];
      if ((orderX(w, i) - n.x) ** 2 + (orderY(w, i) - n.y) ** 2 > n.r * n.r) continue;
      if ((w.x[i] - n.x) ** 2 + (w.y[i] - n.y) ** 2 <= (n.r + RECALL_NEAR) ** 2) continue;
      groups[k].push(i);
    }
  }
  for (const g of groups) {
    if (!g.length) continue;
    let cx = 0, cy = 0;
    for (const i of g) (cx += w.x[i]), (cy += w.y[i]);
    cx /= g.length;
    cy /= g.length;
    let home = mine[0], best = Infinity;
    for (const n of mine) {
      const d = (n.x - cx) ** 2 + (n.y - cy) ** 2;
      if (d < best) (best = d), (home = n);
    }
    b.issue(w, { t: 'move', p: me, units: g.map((i) => w.uid[i]), x: home.x, y: home.y, nest: home.id });
  }
}
