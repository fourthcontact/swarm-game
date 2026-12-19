import { Kind, NEUTRAL, NestType, OUTRIDERS } from './constants';
import { queryRadius } from './spatial';
import { orderX, orderY, UNIT_FEEDING, UNIT_RETREAT, type Nest, type World } from './world';

/**
 * Outriders (#513, #511): a Raider in a mixed group that is fighting leaves
 * the line for the nearest undefended enemy or neutral nest in reach, and
 * drains it by standing in its ring (Raiders capture 3×). It goes back to its
 * order once the nest is its side's or a defender comes. A Raider-only order
 * fights as usual, so a player who wants Raiders in the fight sends them alone.
 *
 * Runs after combat (whose `engaged` it reads) and before movement. Each
 * Raider checks every `OUTRIDERS.every` ticks, staggered by slot; nests are
 * picked nearest first, ties by id, so it stays deterministic.
 */
export function updateOutriders(w: World): void {
  if (!w.rules.outriders || !OUTRIDERS.on) return;
  const n = w.n, every = OUTRIDERS.every;
  for (let i = 0; i < n; i++) {
    if (!w.alive[i] || w.kind[i] !== Kind.Swift) continue;
    const out = w.outNest[i];
    if (out) {
      keepOrLeave(w, i, w.nests[out - 1]);
      continue;
    }
    if ((i + w.tick) % every !== 0) continue;
    if (w.owner[i] === NEUTRAL || w.wild[i] || w.ghost[i] || w.via[i] || w.state[i] === UNIT_FEEDING || w.state[i] === UNIT_RETREAT) continue;
    if (!fightingMixed(w, i)) continue;
    const id = pickNest(w, i);
    if (id >= 0) peel(w, i, w.nests[id]);
  }
}

const scratch: number[] = [];

/** Is outrider i inside its nest's ring plus `guard`, where it fights? */
export function onOutNest(w: World, i: number): boolean {
  const nest = w.nests[w.outNest[i] - 1];
  const r = nest.r + OUTRIDERS.guard;
  return (nest.x - w.x[i]) ** 2 + (nest.y - w.y[i]) ** 2 <= r * r;
}

/** Is i's group (same owner and order point, within `group` of it) mixed, and is it fighting? */
function fightingMixed(w: World, i: number): boolean {
  const me = w.owner[i], gx = orderX(w, i), gy = orderY(w, i);
  const t = w.tgt[i];
  let fighting = w.engaged[i] === 1 || (t >= 0 && w.alive[t] === 1 && w.uid[t] === w.tgtUid[i]);
  let mixed = false;
  queryRadius(w, w.x[i], w.y[i], OUTRIDERS.group, scratch);
  for (const j of scratch) {
    if (j === i || w.owner[j] !== me || w.ghost[j] || orderX(w, j) !== gx || orderY(w, j) !== gy) continue;
    if (w.kind[j] !== Kind.Swift && w.kind[j] <= Kind.Swift) mixed = true;
    if (w.engaged[j]) fighting = true;
    if (mixed && fighting) return true;
  }
  return false;
}

/** No unit hostile to `team` stands within the nest's ring plus `guard`. */
function undefended(w: World, nest: Nest, team: number): boolean {
  queryRadius(w, nest.x, nest.y, nest.r + OUTRIDERS.guard, scratch);
  for (const j of scratch) if (w.teamOf[w.owner[j]] !== team && !w.ghost[j]) return false;
  return true;
}

/** The nearest nest in reach that isn't i's side's, isn't a Bastion (it shoots back), and is undefended; -1 if none. */
function pickNest(w: World, i: number): number {
  const team = w.teamOf[w.owner[i]];
  const x = w.x[i], y = w.y[i];
  const reach2 = OUTRIDERS.reach * OUTRIDERS.reach;
  const sealed = w.keySealUntil > w.tick;
  let best = -1, bd = Infinity;
  for (const nest of w.nests) {
    if (nest.owner >= 0 && nest.owner !== NEUTRAL && w.teamOf[nest.owner] === team) continue;
    if (nest.type === NestType.Bastion || (sealed && w.keys.includes(nest.id))) continue;
    const d2 = (nest.x - x) ** 2 + (nest.y - y) ** 2;
    // Strictly nearer: equal distances keep the lower id.
    if (d2 > reach2 || d2 >= bd) continue;
    if (w.terrain.hasWalls && !w.terrain.los(x, y, nest.x, nest.y)) continue;
    if (!undefended(w, nest, team)) continue;
    bd = d2;
    best = nest.id;
  }
  return best;
}

/** Send i onto `nest`, keeping its order (the order point itself, not a formation lane) to go back to. */
function peel(w: World, i: number, nest: Nest): void {
  w.outX[i] = orderX(w, i);
  w.outY[i] = orderY(w, i);
  w.outAr[i] = w.thenAr[i] > 0 ? w.thenAr[i] : w.arrive[i];
  w.march[i] = w.thenAr[i] = 0;
  w.ox[i] = nest.x;
  w.oy[i] = nest.y;
  w.arrive[i] = nest.r * 0.6;
  w.settled[i] = 0;
  w.outNest[i] = nest.id + 1;
}

/** An outrider stays on its nest until the nest is its side's or a defender comes; a new order frees it. */
function keepOrLeave(w: World, i: number, nest: Nest): void {
  if (w.ox[i] !== nest.x || w.oy[i] !== nest.y) {
    // Ordered since. The same order re-sent (bots and players repeat theirs) keeps
    // it out, with the new arrival radius kept for its return; any other order stands.
    if (orderX(w, i) !== w.outX[i] || orderY(w, i) !== w.outY[i]) {
      w.outNest[i] = 0;
      return;
    }
    peel(w, i, nest);
  }
  const team = w.teamOf[w.owner[i]];
  const taken = nest.owner >= 0 && nest.owner !== NEUTRAL && w.teamOf[nest.owner] === team;
  if (!taken && ((i + w.tick) % OUTRIDERS.every !== 0 || undefended(w, nest, team))) return;
  w.ox[i] = w.outX[i];
  w.oy[i] = w.outY[i];
  w.arrive[i] = w.outAr[i];
  w.settled[i] = 0;
  w.outNest[i] = 0;
}
