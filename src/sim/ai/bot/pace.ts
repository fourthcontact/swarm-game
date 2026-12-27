// Bots at the slower pace (the `pace` rule, numbers in sim/pace.ts): who may be
// attacked yet, and where an attack gathers in the open before it goes in.
import { groupArrive } from '../../commands';
import { NEUTRAL, TICK_HZ, UNIT_STATS } from '../../constants';
import { TAU, dcos, dsin } from '../../mathx';
import { PACE, paceSim, restTicks } from '../../pace';
import { moveOf, registerPace } from '../../playtest';
import { T_RIFT } from '../../terrain';
import type { Nest, World } from '../../world';
import type { ThinkCtx } from './context';
import type { Bot } from './index';
import { isPlayer, playerMask } from './gentle';
import { answerConcede, askedOf, concede } from './resign';
import { warpFor } from './warp';

const isRival = (n: Nest): boolean => n.owner >= 0 && n.owner !== NEUTRAL;

/** The tick bot `f`'s opening ends: each bot has its own, by the match's seed. */
export function openingEnd(w: World, f: number): number {
  const o = PACE.bot.opening;
  const at = (Math.imul(w.seed ^ Math.imul(f + 1, 0x9e3779b1), 0x5bd1e995) >>> 0) / 4294967296;
  return w.opening + Math.round((o.secs + o.spread * at) * TICK_HZ);
}

/**
 * Whether the pace keeps this bot off nest `n` for now: a rival's, in the
 * opening or while it rests. A side holding enough nests to win is always fair
 * game: its countdown is shorter than a rest.
 */
export function holdsOff(b: Bot, w: World, n: Nest): boolean {
  if (!isRival(n) || w.domTicks[w.teamOf[n.owner]] > 0) return false;
  if (w.tick < openingEnd(w, b.faction)) return true;
  return w.tick < b.restUntil && !ahead(b, w, n.owner);
}

/** Rests are for rivals level with the bot or behind it. Resting from the one ahead let it run away with the match on Large maps. */
function ahead(b: Bot, w: World, f: number): boolean {
  let mine = 0, theirs = 0;
  for (const n of w.nests) {
    if (n.owner === b.faction) mine++;
    else if (n.owner === f) theirs++;
  }
  return theirs > mine * PACE.bot.lead;
}

/** An attack on `n` was launched: one on a rival starts the bot's rest. */
export function startRest(b: Bot, w: World, n: Nest): void {
  if (isRival(n)) b.restUntil = w.tick + restTicks(w);
}

/**
 * What one of the bot's free dots is worth in a fight, on average: a Shield 3, a
 * Swarmer 1. Counted as one each, 15 Shields stayed home from a nest held by 4,
 * and with half the dots to spare a Forge start often never left (#456). Never
 * under 1, so Raiders go as they did.
 */
export function worth(w: World, t: ThinkCtx): number {
  let sum = 0, k = 0;
  for (const s of t.idle) if (!t.used.has(s)) (sum += UNIT_STATS[w.kind[s]].weight), k++;
  return k ? Math.max(1, sum / k) : 1;
}

/** Where `group` gathers in the open before attacking `n`, on its way there; null to go straight in. */
export function gatherSpot(w: World, group: number[], n: Nest): [number, number] | null {
  const g = PACE.bot.gather;
  if (!isRival(n) || g.min <= 0 || group.length < g.min) return null;
  let cx = 0, cy = 0;
  for (const s of group) {
    cx += w.x[s];
    cy += w.y[s];
  }
  cx /= group.length;
  cy /= group.length;
  const d = Math.sqrt((cx - n.x) ** 2 + (cy - n.y) ** 2), out = n.r + g.out;
  // Already about that close: there's no walk left to show.
  if (d <= out + 40) return null;
  const x = n.x + ((cx - n.x) / d) * out, y = n.y + ((cy - n.y) / d) * out;
  // Only on open ground in sight of the nest; among rock, choke play stages the attack instead.
  if (w.terrain.hasWalls && (w.terrain.clearance(x, y) < 30 || !w.terrain.los(x, y, n.x, n.y))) return null;
  return dry(w, x, y, groupArrive(group.length)) ? [x, y] : null;
}

/** No rift within `r` px of (x, y): dots standing in one burn up in a few seconds (as mapgen/events.ts keeps swarms off them). */
function dry(w: World, x: number, y: number, r: number): boolean {
  const t = w.terrain;
  if (!t.hasFields) return true;
  if (t.flagsAt(x, y) & T_RIFT) return false;
  for (const q of [r / 2, r]) for (let k = 0; k < 8; k++) if (t.flagsAt(x + dcos((k * TAU) / 8) * q, y + dsin((k * TAU) / 8) * q) & T_RIFT) return false;
  return true;
}

/** Send `group` to its gathering spot, where its target can see it coming; staging.ts sends it in. */
function gather(b: Bot, w: World, t: ThinkCtx, group: number[], n: Nest): boolean {
  // A gentle bot (#117) has one short turn to reach a player: stopping on the way, it was called back every time.
  if (b.d.gentle && isPlayer(playerMask(w), n.owner)) return false;
  const spot = gatherSpot(w, group, n);
  if (!spot) return false;
  if (w.warpOn) warpFor(b, w, t, 'attack', group, n.x, n.y);
  const uids = group.map((s) => w.uid[s]), g = PACE.bot.gather;
  b.issue(w, { t: 'move', p: b.faction, units: uids, x: spot[0], y: spot[1], nest: -1 });
  b.staged.push({ uids, size: uids.length, target: n.id, x: spot[0], y: spot[1], until: w.tick + Math.round((g.most * TICK_HZ) / moveOf(w)), hold: g.secs * TICK_HZ });
  return true;
}

registerPace({ ...paceSim, openingEnd, holdsOff, startRest, worth, gather, concede, answerConcede, askedOf });
