import { JOBS, Kind, NEUTRAL, OUTRIDERS, UNIT_STATS } from './constants';
import { queryRadius } from './spatial';
import { orderX, orderY, UNIT_FEEDING, UNIT_RETREAT, type Nest, type World } from './world';

/**
 * Unit jobs (#529): two small jobs a type does inside a mixed group, on the
 * group's own order, as Raiders do with outriders (#513). Both point outward,
 * at enemy nests: #527's defensive jobs (hunters, bodyguard) helped the blob,
 * which has the most dots near home. Each needs a second type in the group, so
 * a one-type blob gets neither. A group sent onto its own or an ally's nest
 * is holding it, and takes no jobs.
 *
 *  - Doorstop (Shield): a mixed group fighting within JOBS.doorReach of an
 *    enemy nest's ring, with its Swarmers or Spears doing the killing, sends up
 *    to JOBS.doorMax spare Shields onto the ring. A contested nest stops
 *    spawning, so the defender's reinforcements stop. The front row's first
 *    JOBS.doorKeep Shields stay in the line. The Shields go back to the order
 *    once the fight ends or the nest changes hands, already on it to capture.
 *    Not onto the nest the group is sent to: its Shields go there anyway.
 *  - Fire on the march (Spear): a marching Spear of a mixed group sieges an
 *    enemy nest JOBS.marchReach past its range, at JOBS.marchDrain of the
 *    drain (combat.ts siege, via marchNest). It never leaves the group or slows.
 *
 * Runs after combat (whose `engaged` it reads) and before movement, like
 * outriders. A Shield on a Doorstop uses the outrider fields (outNest, outX,
 * outY, outAr), so combat lets it walk to the ring without stopping to fight.
 * Each unit checks every JOBS.every ticks, staggered by slot; picks go nearest
 * first, ties by id, so it stays deterministic.
 */

/** World.job: a Shield on a Doorstop (plus the checks since its group last fought) */
export const JOB_DOOR = 1;
/** World.job: a Spear firing on the march */
export const JOB_MARCH = 255;

export function updateJobs(w: World): void {
  if (!w.rules.jobs) return;
  const n = w.n, every = JOBS.every;
  const door = JOBS.door, march = JOBS.march && w.rules.siege;
  if (!door && !march) return;
  for (let i = 0; i < n; i++) {
    if (!w.alive[i]) continue;
    const k = w.kind[i];
    if (k === Kind.Tank && door) {
      if (w.job[i]) {
        keepDoor(w, i);
        continue;
      }
      if ((i + w.tick) % every !== 0 || !free(w, i)) continue;
      tryDoor(w, i);
    } else if (k === Kind.Lancer && march) {
      if ((i + w.tick) % every !== 0) continue;
      w.job[i] = free(w, i) && marching(w, i) && nestNear(w, i) && groupOf(w, i).mixed ? JOB_MARCH : 0;
    }
  }
}

const scratch: number[] = [];

/** A player's unit with nothing else on: not neutral, wild, a ghost, in a gate, feeding or falling back. */
function free(w: World, i: number): boolean {
  return w.owner[i] !== NEUTRAL && !w.wild[i] && !w.ghost[i] && !w.via[i] && w.state[i] !== UNIT_FEEDING && w.state[i] !== UNIT_RETREAT;
}

/** Is (x, y) inside the ring of a nest i's side holds? An order there holds it: no jobs. */
function holding(w: World, i: number, x: number, y: number): boolean {
  const team = w.teamOf[w.owner[i]];
  for (const nest of w.nests) {
    if (nest.owner < 0 || nest.owner === NEUTRAL || w.teamOf[nest.owner] !== team) continue;
    if ((nest.x - x) ** 2 + (nest.y - y) ** 2 <= nest.r * nest.r) return true;
  }
  return false;
}

/** Is `nest` held by a side hostile to i's? (Not unowned, not the garrisons'.) */
function enemyNest(w: World, i: number, nest: Nest): boolean {
  return nest.owner >= 0 && nest.owner !== NEUTRAL && w.teamOf[nest.owner] !== w.teamOf[w.owner[i]];
}

interface Group {
  /** a groupmate of another type */
  mixed: boolean;
  /** a Swarmer or Spear of the group is fighting */
  killing: boolean;
  /** Shields of the group nearer its order point than i (its front row) */
  ahead: number;
}
const group: Group = { mixed: false, killing: false, ahead: 0 };

/**
 * i's group: its units of the same owner and order point within JOBS.group,
 * not out on a job of their own. Shared scratch: read it before the next call.
 */
function groupOf(w: World, i: number): Group {
  const me = w.owner[i], gx = orderX(w, i), gy = orderY(w, i), k = w.kind[i];
  const d = (w.x[i] - gx) ** 2 + (w.y[i] - gy) ** 2;
  group.mixed = group.killing = false;
  group.ahead = 0;
  queryRadius(w, w.x[i], w.y[i], JOBS.group, scratch);
  for (const j of scratch) {
    if (j === i || w.owner[j] !== me || w.ghost[j] || w.outNest[j] || orderX(w, j) !== gx || orderY(w, j) !== gy) continue;
    const kj = w.kind[j];
    if (kj !== k && kj <= Kind.Swift) group.mixed = true;
    if (w.engaged[j] && (kj === Kind.Dot || kj === Kind.Lancer)) group.killing = true;
    if (kj === Kind.Tank) {
      const dj = (w.x[j] - gx) ** 2 + (w.y[j] - gy) ** 2;
      if (dj < d || (dj === d && j < i)) group.ahead++;
    }
  }
  return group;
}

// ---- Doorstop ----

/** Send spare Shield i onto the nearest enemy nest within reach of the fight, if its group qualifies. */
function tryDoor(w: World, i: number): void {
  const gx = orderX(w, i), gy = orderY(w, i);
  if (holding(w, i, gx, gy)) return;
  const id = doorNest(w, i);
  if (id < 0) return;
  // A group sent onto this nest takes its Shields there anyway: sent ahead, they only leave the line.
  const target = w.nests[id];
  if ((target.x - gx) ** 2 + (target.y - gy) ** 2 <= target.r * target.r) return;
  const g = groupOf(w, i);
  if (!g.mixed || !g.killing || g.ahead < JOBS.doorKeep) return;
  if (doorCount(w, w.owner[i], target) >= JOBS.doorMax) return;
  w.outX[i] = gx;
  w.outY[i] = gy;
  w.outAr[i] = w.thenAr[i] > 0 ? w.thenAr[i] : w.arrive[i];
  w.march[i] = w.thenAr[i] = 0;
  send(w, i, target);
  w.job[i] = JOB_DOOR;
}

/** Point i at `nest`'s ring, keeping the order it goes back to. */
function send(w: World, i: number, nest: Nest): void {
  w.ox[i] = nest.x;
  w.oy[i] = nest.y;
  w.arrive[i] = nest.r * 0.6;
  w.settled[i] = 0;
  w.outNest[i] = nest.id + 1;
}

/** The nearest enemy nest whose ring is within JOBS.doorReach of i and in sight; -1 if none. */
function doorNest(w: World, i: number): number {
  const x = w.x[i], y = w.y[i];
  let best = -1, bd = Infinity;
  for (const nest of w.nests) {
    if (!enemyNest(w, i, nest)) continue;
    const reach = nest.r + JOBS.doorReach;
    const d2 = (nest.x - x) ** 2 + (nest.y - y) ** 2;
    // Strictly nearer: equal distances keep the lower id.
    if (d2 > reach * reach || d2 >= bd) continue;
    if (w.terrain.hasWalls && !w.terrain.los(x, y, nest.x, nest.y)) continue;
    bd = d2;
    best = nest.id;
  }
  return best;
}

/** Shields of player p on a Doorstop at `nest`. They walk from at most doorReach + the group's spread away. */
function doorCount(w: World, p: number, nest: Nest): number {
  queryRadius(w, nest.x, nest.y, nest.r + JOBS.doorReach + JOBS.group, scratch);
  let c = 0;
  for (const j of scratch) if (w.owner[j] === p && w.job[j] && w.kind[j] === Kind.Tank && w.outNest[j] === nest.id + 1) c++;
  return c;
}

/** A Shield stays on its Doorstop while its group fights and the nest is the enemy's; a new order frees it. */
function keepDoor(w: World, i: number): void {
  const nest = w.nests[w.outNest[i] - 1];
  if (w.ox[i] !== nest.x || w.oy[i] !== nest.y) {
    // Ordered since. The same order re-sent (bots and players repeat theirs) keeps it
    // on the ring, with the new arrival radius kept for its return; any other order stands.
    if (orderX(w, i) !== w.outX[i] || orderY(w, i) !== w.outY[i]) {
      w.outNest[i] = w.job[i] = 0;
      return;
    }
    w.outAr[i] = w.thenAr[i] > 0 ? w.thenAr[i] : w.arrive[i];
    w.march[i] = w.thenAr[i] = 0;
    send(w, i, nest);
  }
  if (!enemyNest(w, i, nest)) return rejoin(w, i);
  if ((i + w.tick) % JOBS.every !== 0) return;
  if (groupFights(w, i, nest)) w.job[i] = JOB_DOOR;
  else if (++w.job[i] > JOB_DOOR + JOBS.doorCalm) rejoin(w, i);
}

/** Does a unit of i's group (its order, not on a job) fight anywhere it could have come from? */
function groupFights(w: World, i: number, nest: Nest): boolean {
  const me = w.owner[i], gx = w.outX[i], gy = w.outY[i];
  queryRadius(w, nest.x, nest.y, nest.r + JOBS.doorReach + JOBS.group, scratch);
  for (const j of scratch) {
    if (w.owner[j] !== me || !w.engaged[j] || w.outNest[j] || w.ghost[j]) continue;
    if (orderX(w, j) === gx && orderY(w, j) === gy) return true;
  }
  return false;
}

/** Back to the order it left. */
function rejoin(w: World, i: number): void {
  w.ox[i] = w.outX[i];
  w.oy[i] = w.outY[i];
  w.arrive[i] = w.outAr[i];
  w.settled[i] = 0;
  w.outNest[i] = w.job[i] = 0;
}

// ---- Fire on the march ----

/** Still on its way: farther from its order point than its arrival radius. */
function marching(w: World, i: number): boolean {
  if (holding(w, i, orderX(w, i), orderY(w, i))) return false;
  const r = w.arrive[i] + OUTRIDERS.guard;
  return (w.ox[i] - w.x[i]) ** 2 + (w.oy[i] - w.y[i]) ** 2 > r * r;
}

/** An enemy nest whose ring is within Spear i's march reach: so most Spears skip the group scan. */
function nestNear(w: World, i: number): boolean {
  return marchNest(w, i, true) >= 0;
}

/**
 * The enemy-held nest Spear i fires on the march (#529): the nearest whose
 * ring is within its range plus JOBS.marchReach and in sight, ties by id; -1 if
 * none. Only for a Spear with the job (`any` skips that, for the job's own
 * check). Combat calls it only when siegeNest found nothing in plain range, and
 * the renderer draws the same shot.
 */
export function marchNest(w: World, i: number, any = false): number {
  if (!any && w.job[i] !== JOB_MARCH) return -1;
  const range = UNIT_STATS[Kind.Lancer].range * w.factions[w.owner[i]].mods.kind[Kind.Lancer].range + JOBS.marchReach;
  const x = w.x[i], y = w.y[i];
  const sealed = w.keySealUntil > w.tick;
  let best = -1, bd = Infinity;
  for (const nest of w.nests) {
    if (!enemyNest(w, i, nest)) continue;
    const reach = range + nest.r;
    const d2 = (nest.x - x) ** 2 + (nest.y - y) ** 2;
    if (d2 > reach * reach || d2 >= bd) continue;
    if (sealed && w.keys.includes(nest.id)) continue;
    if (w.terrain.hasWalls && !w.terrain.los(x, y, nest.x, nest.y)) continue;
    bd = d2;
    best = nest.id;
  }
  return best;
}
