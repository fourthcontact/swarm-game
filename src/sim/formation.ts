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
 * Near walls, chokepoints, nests and gates the order keeps the plain packing,
 * and so does an order with `loose` set (the player's per-order choice).
 */
import { DT, FORMATION, Kind, PLAYER_KINDS, TICK_HZ, UNIT_STATS } from './constants';
import { groupArrive } from './commands';
import type { World } from './world';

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

/** Most lanes a row splits into. */
const MAX_LANES = 3;

/**
 * Give `slots` (one player's army, at least one unit) a formation order to
 * (x, y). Returns false, changing nothing, when the plain packing should be
 * used instead: formations off, one type only, too short a move, or a lane
 * that would land in a wall, past a chokepoint, off the map or on a nest.
 */
export function formationMove(w: World, slots: number[], x: number, y: number): boolean {
  if (!FORMATION.on || slots.length < 2 || w.gates.length) return false;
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

  // Facing. A repeated order (bots re-send theirs) keeps the facing it had, so a group that
  // has arrived doesn't turn, or fall back to the packing, as its centre reaches the point.
  let fx = 0, fy = 0, kept = false;
  for (const s of slots) {
    if (w.formX[s] === x && w.formY[s] === y && w.laneX[s] === w.ox[s] && w.laneY[s] === w.oy[s]) {
      fx = w.faceX[s];
      fy = w.faceY[s];
      kept = true;
      break;
    }
  }
  if (!kept) {
    const dx = x - cx, dy = y - cy;
    const L = Math.sqrt(dx * dx + dy * dy);
    if (L < FORMATION.minTravel) return false;
    fx = dx / L;
    fy = dy / L;
  }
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
    if (units.length) lanes.push({ units, x: x + fx * fwd + sx * side, y: y + fy * fwd + sy * side, ar: groupArrive(units.length) });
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
    for (const n of w.nests) if ((n.x - L.x) ** 2 + (n.y - L.y) ** 2 < (n.r + L.ar) ** 2) return false;
    if (tr.hasWalls && (tr.clearance(L.x, L.y) < L.ar * FORMATION.clear || !tr.los(x, y, L.x, L.y))) return false;
  }

  // The march (#505): a schedule for the distance left to each lane, shrinking at the slowest
  // member's speed from the farthest unit's way. A unit ahead of it waits and one behind it catches
  // up, so the rows form in the first few seconds and the group then travels as one.
  const pace = (s: number) => UNIT_STATS[w.kind[s]].speed * w.factions[w.owner[s]].mods.kind[w.kind[s]].speed;
  const way = (s: number, L: Lane) => Math.max(0, Math.sqrt((L.x - w.x[s]) ** 2 + (L.y - w.y[s]) ** 2) - L.ar);
  // The schedule starts from the 90th-percentile way, not the farthest: a re-sent order (bots re-send
  // theirs) with one straggler far back would otherwise stop the whole front while it catches up.
  const ways: number[] = [];
  let slow = Infinity;
  for (const L of lanes) {
    for (const s of L.units) {
      ways.push(way(s, L));
      const v = pace(s);
      if (v > 0) slow = Math.min(slow, v);
    }
  }
  ways.sort((a, b) => a - b);
  const far = ways[Math.floor((ways.length - 1) * SCHEDULE_FROM)];
  const end = slow < Infinity && far > 0 ? w.tick + Math.ceil((far / slow) * TICK_HZ) : 0;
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
      w.march[s] = end ? slow : 0;
      w.marchEnd[s] = end;
    }
  }
  return true;
}

/**
 * A marching unit's travel speed, given its full speed `spd` now (surge and
 * ground included) and its distance `d` to its lane against arrival radius
 * `ar`: the group's pace, plus or minus how far it is off the schedule, never
 * past `spd`. With a target in sight it fights at its own speed. Clears the march once the order has changed or the unit has
 * reached its lane's spread, where it packs at its own speed.
 */
export function marchSpeed(w: World, i: number, spd: number, d: number, ar: number, settleIn: number): number {
  const mv = w.march[i];
  if (mv <= 0) return spd;
  if (w.ox[i] !== w.laneX[i] || w.oy[i] !== w.laneY[i] || d <= Math.max(ar, settleIn)) {
    w.march[i] = 0;
    return spd;
  }
  // In a fight (a target in sight), its own speed.
  const t = w.tgt[i];
  if (t >= 0 && w.alive[t] && w.uid[t] === w.tgtUid[i]) return spd;
  const left = mv * Math.max(0, w.marchEnd[i] - w.tick) * DT;
  return Math.min(spd, Math.max(0, mv + (d - ar - left) * CATCH));
}
