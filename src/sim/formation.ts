/**
 * Formation moves (#505). A plain move order sends every dot to one point,
 * each at its own speed, so a mixed group strings out with Raiders first and
 * Shields last. With FORMATION.on, a move order to a group of more than one
 * type gives each type its own place along the facing (the group's centre to
 * the order point):
 *
 *   - Shields in a row ahead of the order point,
 *   - Swarmers on the point, spread across the width (middle and flanks),
 *   - Spears in a row behind,
 *   - Raiders on the two wings.
 *
 * A row splits into lanes across the width; each lane is a small group with
 * its own order point, and packs there as any group does (#481). The group
 * then marches on a schedule at its slowest member's speed (`World.march`,
 * used in movement.ts): units ahead of it wait and units behind catch up, so
 * the rows form early and arrive together. In a fight each unit keeps its own
 * speed.
 *
 * An order onto a nest marches in formation to a staging point short of it,
 * then each unit takes the plain order onto the nest for the final settle.
 * Near walls, chokepoints and other nests the order keeps the plain packing.
 * So does an order that sends any dot through a gate (commands.ts), and one
 * with `loose` set (the player's choice).
 *
 * Timed flanks: an order to a point near where other dots of the same player
 * are already marching takes their schedule, so a group split off for a
 * flank arrives with the main body, not ahead of it (`syncEnd`, `paceMove`).
 */
import { DT, FORMATION, Kind, PLAYER_KINDS, TICK_HZ, UNIT_STATS } from './constants';
import { groupArrive } from './commands';
import type { Nest, World } from './world';

/** px/s of extra (or less) speed per px a unit is behind (or ahead of) the march schedule */
const CATCH = 1;

interface Lane {
  units: number[];
  x: number;
  y: number;
  ar: number;
}

/** the share of the group (by way to go) the march schedule starts behind */
const SCHEDULE_FROM = 0.9;

/** After its schedule ends, a unit bound for a nest takes the nest order this many ticks later even if it never reached its lane. */
const RELEASE_GRACE = 3 * TICK_HZ;

/** Most lanes a row splits into. */
const MAX_LANES = 3;

const pace = (w: World, s: number) => UNIT_STATS[w.kind[s]].speed * w.factions[w.owner[s]].mods.kind[w.kind[s]].speed;

/** The slowest pace among `slots` (Infinity if none can move). */
function slowest(w: World, slots: number[]): number {
  let slow = Infinity;
  for (const s of slots) {
    const v = pace(w, s);
    if (v > 0) slow = Math.min(slow, v);
  }
  return slow;
}

/** The 90th-percentile of `ways`: a re-sent order with one straggler far back would otherwise stop the whole front. */
function scheduleFrom(ways: number[]): number {
  ways.sort((a, b) => a - b);
  return ways[Math.floor((ways.length - 1) * SCHEDULE_FROM)];
}

/**
 * Timed flanks: the latest tick at which p's other dots (not in `slots`),
 * marching in formation to an order point within FORMATION.sync of (x, y),
 * are due to arrive; 0 if none are.
 */
export function syncEnd(w: World, p: number, slots: number[], x: number, y: number): number {
  const r = FORMATION.sync;
  if (!FORMATION.on || r <= 0) return 0;
  const mine = new Set(slots);
  let end = 0;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== p || w.march[i] <= 0 || w.marchEnd[i] <= w.tick || mine.has(i)) continue;
    if (w.ox[i] !== w.laneX[i] || w.oy[i] !== w.laneY[i]) continue;
    // only a formation sets the time; a group paced to it follows, so a re-sent order never waits on itself
    if (!w.faceX[i] && !w.faceY[i]) continue;
    if ((w.formX[i] - x) ** 2 + (w.formY[i] - y) ** 2 > r * r) continue;
    end = Math.max(end, w.marchEnd[i]);
  }
  return end;
}

/**
 * A plain order (one type, or no room for a formation) that joins a timed
 * flank: `slots`, just sent to (x, y) with arrival radius ar, pace themselves
 * to arrive when p's other dots marching there do. Does nothing when there
 * are none, or formations are off.
 */
export function paceMove(w: World, p: number, slots: number[], x: number, y: number, ar: number): void {
  const end = syncEnd(w, p, slots, x, y);
  if (!end) return;
  const slow = slowest(w, slots);
  const ways = slots.map((s) => Math.max(0, Math.sqrt((x - w.x[s]) ** 2 + (y - w.y[s]) ** 2) - ar));
  const far = scheduleFrom(ways);
  if (slow === Infinity || far <= 0) return;
  // the pace that covers the way by the end; no faster than the slowest of them can go
  const mv = Math.min(slow, far / ((end - w.tick) * DT));
  for (const s of slots) {
    w.laneX[s] = w.formX[s] = x;
    w.laneY[s] = w.formY[s] = y;
    w.faceX[s] = w.faceY[s] = 0;
    w.march[s] = mv;
    w.marchEnd[s] = end;
    w.thenAr[s] = 0;
  }
}

/**
 * Give `slots` (one player's army, at least one unit) a formation order to
 * (x, y), or onto nest `target` (at x, y) with final arrival radius `finalAr`.
 * Returns false, changing nothing, when the plain packing should be used
 * instead: formations off, one type only, too short a move, a lane that would
 * land in a wall, past a chokepoint, off the map or on another nest, or a
 * nest order whose group has started its final settle.
 */
export function formationMove(w: World, slots: number[], x: number, y: number, target: Nest | null = null, finalAr = 0): boolean {
  if (!FORMATION.on || slots.length < 2) return false;
  const byKind: number[][] = [];
  for (let k = 0; k < PLAYER_KINDS; k++) byKind.push([]);
  let kinds = 0;
  for (const s of slots) {
    const k = w.kind[s];
    if (k >= PLAYER_KINDS) return false;
    if (!byKind[k].length) kinds++;
    byKind[k].push(s);
  }
  if (kinds < 2) return false;

  let cx = 0, cy = 0;
  for (const s of slots) {
    cx += w.x[s];
    cy += w.y[s];
  }
  cx /= slots.length;
  cy /= slots.length;

  // A nest order re-sent once the group has begun its final settle onto the nest: they all go in.
  if (target) {
    for (const s of slots) if (w.formX[s] === x && w.formY[s] === y && w.ox[s] === x && w.oy[s] === y && w.laneX[s] !== 0 && w.laneX[s] !== x) return false;
  }
  // Facing. A repeated order (bots re-send theirs) keeps the facing it had, so a group that
  // has arrived doesn't turn, or fall back to the packing, as its centre reaches the point.
  let fx = 0, fy = 0, kept = false;
  for (const s of slots) {
    if (w.formX[s] === x && w.formY[s] === y && w.laneX[s] === w.ox[s] && w.laneY[s] === w.oy[s] && (w.faceX[s] || w.faceY[s])) {
      fx = w.faceX[s];
      fy = w.faceY[s];
      kept = true;
      break;
    }
  }
  /** how far short of a nest the formation stops before its final settle */
  const short = target ? target.r + FORMATION.stage : 0;
  if (!kept) {
    const dx = x - cx, dy = y - cy;
    const L = Math.sqrt(dx * dx + dy * dy);
    if (L - short < FORMATION.minTravel) return false;
    fx = dx / L;
    fy = dy / L;
  }
  // where the lanes go: the order point, or the staging point short of the nest
  const ax = x - fx * short, ay = y - fy * short;
  // across the facing
  const sx = -fy, sy = fx;
  const half = groupArrive(slots.length) * FORMATION.width;

  const across = (s: number) => (w.x[s] - cx) * sx + (w.y[s] - cy) * sy;
  /** Split units into k lanes by where they stand across the facing (ties by slot), so few cross over. */
  const split = (units: number[], k: number): number[][] => {
    const key = new Map<number, number>();
    for (const s of units) key.set(s, across(s));
    units.sort((a, b) => key.get(a)! - key.get(b)! || a - b);
    const out: number[][] = [];
    for (let j = 0; j < k; j++) out.push(units.slice(Math.floor((j * units.length) / k), Math.floor(((j + 1) * units.length) / k)));
    return out;
  };
  const laneCount = (m: number) => Math.min(MAX_LANES, Math.max(1, Math.ceil(m / FORMATION.perLane)));
  /** a row's spread: the arrival radius of its biggest lane (0 for an empty row) */
  const spread = (m: number) => (m ? groupArrive(Math.ceil(m / laneCount(m))) : 0);

  const rM = spread(byKind[Kind.Dot].length);
  const rows: [number, number][] = [
    [Kind.Dot, 0],
    [Kind.Tank, FORMATION.shieldAhead + (rM + spread(byKind[Kind.Tank].length)) / 2],
    [Kind.Lancer, -(FORMATION.spearBehind + (rM + spread(byKind[Kind.Lancer].length)) / 2)],
  ];
  const lanes: Lane[] = [];
  const lane = (units: number[], fwd: number, side: number) => {
    if (units.length) lanes.push({ units, x: ax + fx * fwd + sx * side, y: ay + fy * fwd + sy * side, ar: groupArrive(units.length) });
  };
  for (const [k, fwd] of rows) {
    const m = byKind[k].length;
    if (!m) continue;
    const n = laneCount(m);
    const parts = split(byKind[k], n);
    for (let j = 0; j < n; j++) lane(parts[j], fwd, (half * (2 * j - (n - 1))) / n);
  }
  const raiders = byKind[Kind.Swift];
  if (raiders.length) {
    const out = half + FORMATION.wing + groupArrive(Math.ceil(raiders.length / 2));
    if (raiders.length === 1) lane(raiders, 0, across(raiders[0]) < 0 ? -out : out);
    else {
      const [l, r] = split(raiders, 2);
      lane(l, 0, -out);
      lane(r, 0, out);
    }
  }

  // Fall back to the plain packing where a lane wouldn't fit.
  const tr = w.terrain;
  for (const L of lanes) {
    if (L.x < 4 || L.y < 4 || L.x > w.width - 4 || L.y > w.height - 4) return false;
    for (const n of w.nests) if (n !== target && (n.x - L.x) ** 2 + (n.y - L.y) ** 2 < (n.r + L.ar) ** 2) return false;
    if (tr.hasWalls && (tr.clearance(L.x, L.y) < L.ar * FORMATION.clear || !tr.los(ax, ay, L.x, L.y))) return false;
  }
  if (target && tr.hasWalls && !tr.los(ax, ay, x, y)) return false;

  // The march (#505): a schedule for the distance left to each lane, shrinking at the slowest
  // member's speed from the farthest unit's way. A unit ahead of it waits and one behind it catches
  // up, so the rows form in the first few seconds and the group then travels as one.
  const way = (s: number, L: Lane) => Math.max(0, Math.sqrt((L.x - w.x[s]) ** 2 + (L.y - w.y[s]) ** 2) - L.ar);
  const ways: number[] = [];
  for (const L of lanes) for (const s of L.units) ways.push(way(s, L));
  const slow = slowest(w, slots);
  if (slow === Infinity) return false;
  // The schedule ends when the slowest covers the (90th-percentile) way, or later if other dots of
  // this player are marching to the same place: a timed flank arrives together.
  const end = Math.max(w.tick + Math.ceil((scheduleFrom(ways) / slow) * TICK_HZ), syncEnd(w, w.owner[slots[0]], slots, x, y));
  for (const L of lanes) {
    for (const s of L.units) {
      // A repeated order leaves a settled pack settled (#481).
      if (w.ox[s] !== L.x || w.oy[s] !== L.y) w.settled[s] = 0;
      w.ox[s] = w.laneX[s] = L.x;
      w.oy[s] = w.laneY[s] = L.y;
      w.arrive[s] = L.ar;
      w.formX[s] = x;
      w.formY[s] = y;
      w.faceX[s] = fx;
      w.faceY[s] = fy;
      w.march[s] = slow;
      w.marchEnd[s] = end;
      w.thenAr[s] = target ? finalAr : 0;
    }
  }
  return true;
}

/**
 * A marching unit's travel speed, given its full speed `spd` now (surge and
 * ground included) and its distance `d` to its lane against arrival radius
 * `ar`: the group's pace, plus or minus how far it is off the schedule, never
 * past `spd`. With a target in sight it fights at its own speed. Clears the
 * march once the order has changed or the unit has reached its lane's spread,
 * where it packs at its own speed; a unit bound for a nest then takes the
 * order onto it.
 */
export function marchSpeed(w: World, i: number, spd: number, d: number, ar: number, settleIn: number): number {
  const mv = w.march[i];
  if (mv <= 0) return spd;
  if (w.ox[i] !== w.laneX[i] || w.oy[i] !== w.laneY[i]) {
    w.march[i] = w.thenAr[i] = 0;
    return spd;
  }
  if (d <= Math.max(ar, settleIn) || (w.thenAr[i] > 0 && w.tick > w.marchEnd[i] + RELEASE_GRACE)) {
    // At its lane: done marching. Bound for a nest, it now takes the order onto it (the plain packing).
    if (w.thenAr[i] > 0) {
      w.ox[i] = w.formX[i];
      w.oy[i] = w.formY[i];
      w.arrive[i] = w.thenAr[i];
      w.settled[i] = 0;
      w.thenAr[i] = 0;
    }
    w.march[i] = 0;
    return spd;
  }
  // In a fight (a target in sight), its own speed.
  const t = w.tgt[i];
  if (t >= 0 && w.alive[t] && w.uid[t] === w.tgtUid[i]) return spd;
  const left = mv * Math.max(0, w.marchEnd[i] - w.tick) * DT;
  return Math.min(spd, Math.max(0, mv + (d - ar - left) * CATCH));
}
