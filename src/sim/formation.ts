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
 * used in movement.ts): units ahead of it slow down (never to a stop) and
 * units behind catch up, so the rows form on the way and arrive together. In a fight each unit keeps its own
 * speed.
 *
 * An order onto a nest marches in formation to a staging point short of it,
 * then each unit takes the plain order onto the nest for the final settle.
 * The formation fits itself to the room it has (walls, the map's edge, other
 * nests): the rows close up across to the width there is, the Shield and
 * Spear rows come in to the depth there is, and a lane that still doesn't fit
 * is pulled in toward the order point. Only when every lane ends up on the
 * order point does the order keep the plain packing. So does an order that
 * sends any dot through a gate (commands.ts), and one with `loose` set (the
 * player's choice).
 *
 * Timed flanks: an order to a point near where other dots of the same player
 * are already marching takes their schedule, so a group split off for a
 * flank arrives with the main body, not ahead of it (`syncEnd`, `paceMove`).
 *
 * Quick march (#526, the quickMarch rule): playtesters found formations too
 * slow. The slowest-pace march made a mixed army cross a map ~45% slower than
 * its Swarmers, and units ahead of the schedule spent over half their march
 * waiting. With the rule the group marches at the mean pace of its non-Raider
 * members, slower members are carried up to it while they march (never in a
 * fight), and units ahead keep the pace. The rows still arrive within ~2 s.
 */
import { moveOf } from './playtest';
import { sizeOf } from './rules';
import { DT, FORMATION, Kind, PLAYER_KINDS, TICK_HZ, UNIT_STATS } from './constants';
import { groupArrive } from './commands';
import type { Nest, World } from './world';

/** Formation moves in this match: Tactical rules (#520), and not switched off by `?formation=off` or a probe. */
export const formationOn = (w: World): boolean => w.rules.formation && FORMATION.on;

/** px/s of extra (or less) speed per px a unit is behind (or ahead of) the march schedule */
const CATCH = 1;


interface Lane {
  units: number[];
  /** wanted place: along the facing, and across it */
  fwd: number;
  side: number;
  ar: number;
  x: number;
  y: number;
}


/** After its schedule ends, a unit bound for a nest takes the nest order this many ticks later even if it never reached its lane. */
const RELEASE_GRACE = 3 * TICK_HZ;

/** Most lanes a row splits into. */
const MAX_LANES = 3;

/** Step (px) when measuring the room around an order point. A step no longer than the clearance at each point can't cross a wall. */
const ROOM_STEP = 4;

/** What an order settles on: a nest, or a crystal's or a drop's zone (zoneAt). */
type Goal = Pick<Nest, 'x' | 'y' | 'r'>;

/**
 * Can a lane of arrival radius r stand at (x, y)? On the map, and clear of
 * walls and of every nest's ring but the order's own target by r·FORMATION.clear
 * (at least a room step from walls) (#505).
 */
function fits(w: World, x: number, y: number, r: number, target: Goal | null): boolean {
  if (x < 4 || y < 4 || x > w.width - 4 || y > w.height - 4) return false;
  const gap = r * FORMATION.clear;
  for (const n of w.nests) if (n !== target && (n.x - x) ** 2 + (n.y - y) ** 2 < (n.r + gap) ** 2) return false;
  return !w.terrain.hasWalls || w.terrain.clearance(x, y) >= Math.max(gap, ROOM_STEP);
}

/**
 * How far from (ax, ay) along the unit vector (dx, dy) a lane of radius r
 * can stand, up to `want`: the walk stops at the first step that doesn't fit
 * (a wall, the map's edge, another nest).
 */
function room(w: World, ax: number, ay: number, dx: number, dy: number, want: number, r: number, target: Goal | null): number {
  let got = 0;
  const steps = Math.ceil(want / ROOM_STEP);
  for (let k = 1; k <= steps; k++) {
    const t = Math.min(want, k * ROOM_STEP);
    if (!fits(w, ax + dx * t, ay + dy * t, r, target)) break;
    got = t;
  }
  return got;
}

const pace = (w: World, s: number) => moveOf(w) * UNIT_STATS[w.kind[s]].speed * w.factions[w.owner[s]].mods.kind[w.kind[s]].speed;

/** The slowest pace among `slots` (Infinity if none can move). */
function slowest(w: World, slots: number[]): number {
  let slow = Infinity;
  for (const s of slots) {
    const v = pace(w, s);
    if (v > 0) slow = Math.min(slow, v);
  }
  return slow;
}

/** The mean pace of the non-Raider members of `slots` (Raiders ride the wings); the slowest if there are none (#526). */
function meanPace(w: World, slots: number[]): number {
  let sum = 0, k = 0;
  for (const s of slots) {
    if (w.kind[s] === Kind.Swift) continue;
    const v = pace(w, s);
    if (v > 0) (sum += v), k++;
  }
  return k ? sum / k : slowest(w, slots);
}

/** The `FORMATION.from` share of `ways` (by default the middle): the schedule follows the bulk of the group, not its far side. */
function scheduleFrom(ways: number[]): number {
  ways.sort((a, b) => a - b);
  return ways[Math.floor((ways.length - 1) * FORMATION.from)];
}

/**
 * Split `slots` into clusters of units within `near` of one another (chains of
 * neighbours count), in slot order. near <= 0: one cluster. A wide selection
 * then marches as separate blocks, each on its own schedule, rather than every
 * piece slowing to arrive with pieces far away (#505).
 */
export function clusters(w: World, slots: number[], near: number): number[][] {
  if (near <= 0 || slots.length < 2) return [slots];
  const n = slots.length;
  const root = slots.map((_, k) => k);
  const find = (k: number): number => {
    while (root[k] !== k) k = root[k] = root[root[k]];
    return k;
  };
  // sweep along x: only pairs within `near` on x can be neighbours
  const byX = slots.map((_, k) => k).sort((a, b) => w.x[slots[a]] - w.x[slots[b]] || a - b);
  const r2 = near * near;
  for (let a = 0; a < n; a++) {
    const i = slots[byX[a]];
    for (let b = a + 1; b < n; b++) {
      const j = slots[byX[b]];
      if (w.x[j] - w.x[i] > near) break;
      if ((w.x[j] - w.x[i]) ** 2 + (w.y[j] - w.y[i]) ** 2 > r2) continue;
      const ra = find(byX[a]), rb = find(byX[b]);
      if (ra !== rb) root[Math.max(ra, rb)] = Math.min(ra, rb);
    }
  }
  const groups = new Map<number, number[]>();
  for (let k = 0; k < n; k++) {
    const r = find(k);
    const g = groups.get(r);
    if (g) g.push(slots[k]);
    else groups.set(r, [slots[k]]);
  }
  return [...groups.values()];
}

/**
 * Timed flanks: the latest tick at which p's other dots (not in `slots`),
 * marching in formation to an order point within FORMATION.sync of (x, y),
 * are due to arrive; 0 if none are.
 */
export function syncEnd(w: World, p: number, slots: number[], x: number, y: number): number {
  const r = FORMATION.sync;
  if (!formationOn(w) || r <= 0) return 0;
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
  const sync = syncEnd(w, p, slots, x, y);
  if (!sync) return;
  // FORMATION.lag: the flank comes in this many seconds after the main body (before it, if negative)
  const end = sync + Math.round(FORMATION.lag * TICK_HZ);
  if (end <= w.tick) return;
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
 * instead: formations off, one type only, too short a move, no room for any
 * lane off the order point, a nest whose staging point is blocked, or a nest
 * order whose group has started its final settle.
 */
export function formationMove(w: World, slots: number[], x: number, y: number, target: Goal | null = null, finalAr = 0): boolean {
  if (!formationOn(w) || slots.length < 2) return false;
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
  // Quick march (#526): the group marches at its members' mean pace, not its slowest's.
  const mean = w.rules.quickMarch;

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
  // tighter dots, tighter rows (#456)
  const tight = sizeOf(w, 'spacing');
  /** how far short of a nest the formation stops before its final settle */
  const short = target ? target.r + FORMATION.stage * tight : 0;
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
  const half = groupArrive(slots.length, w) * FORMATION.width;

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
  const spread = (m: number) => (m ? groupArrive(Math.ceil(m / laneCount(m)), w) : 0);

  const rM = spread(byKind[Kind.Dot].length);
  const rows: [number, number][] = [
    [Kind.Dot, 0],
    [Kind.Tank, FORMATION.shieldAhead * tight + (rM + spread(byKind[Kind.Tank].length)) / 2],
    [Kind.Lancer, -(FORMATION.spearBehind * tight + (rM + spread(byKind[Kind.Lancer].length)) / 2)],
  ];
  const lanes: Lane[] = [];
  const lane = (units: number[], fwd: number, side: number) => {
    if (units.length) lanes.push({ units, fwd, side, ar: groupArrive(units.length, w), x: ax, y: ay });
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
    const out = half + FORMATION.wing * tight + groupArrive(Math.ceil(raiders.length / 2), w);
    if (raiders.length === 1) lane(raiders, 0, across(raiders[0]) < 0 ? -out : out);
    else {
      const [l, r] = split(raiders, 2);
      lane(l, 0, -out);
      lane(r, 0, out);
    }
  }

  // Fit the formation to the room there is (#505). The staging point short of a nest must itself
  // fit and see the nest; an order point is the player's, so it always does.
  const tr = w.terrain;
  if (target && (!fits(w, ax, ay, 0, target) || (tr.hasWalls && !tr.los(ax, ay, x, y)))) return false;
  let rMin = Infinity;
  for (const L of lanes) rMin = Math.min(rMin, L.ar);
  // Across: each side closes up to the width it has, measured for the smallest lane.
  for (const dir of [-1, 1]) {
    let want = 0;
    for (const L of lanes) if (L.side * dir > 0) want = Math.max(want, Math.abs(L.side));
    if (want <= 0) continue;
    const f = room(w, ax, ay, sx * dir, sy * dir, want, rMin, target) / want;
    for (const L of lanes) if (L.side * dir > 0) L.side *= f;
  }
  // Along: with too little depth ahead (a wall just past the point), the whole formation steps
  // back, as far as there is depth behind; then the Shield row comes back, and the Spear row up,
  // to the depth there is. Measured for each row's biggest lane.
  let wantF = 0, wantB = 0, rF = 0, rB = 0;
  for (const L of lanes) {
    if (L.fwd > 0) (wantF = Math.max(wantF, L.fwd)), (rF = Math.max(rF, L.ar));
    if (L.fwd < 0) (wantB = Math.max(wantB, -L.fwd)), (rB = Math.max(rB, L.ar));
  }
  const roomF = wantF > 0 ? room(w, ax, ay, fx, fy, wantF, rF, target) : 0;
  if (roomF < wantF) {
    const roomB = room(w, ax, ay, -fx, -fy, wantB + wantF - roomF, Math.max(rB, rMin), target);
    const back = Math.min(wantF - roomF, Math.max(0, roomB - wantB));
    for (const L of lanes) L.fwd -= back;
  }
  for (const dir of [-1, 1]) {
    let want = 0;
    for (const L of lanes) if (L.fwd * dir > 0) want = Math.max(want, Math.abs(L.fwd));
    if (want <= 0) continue;
    const got = room(w, ax, ay, fx * dir, fy * dir, want, dir > 0 ? rF : Math.max(rB, rMin), target);
    // a row past the room it has comes in to it; one within it stays
    for (const L of lanes) if (L.fwd * dir > got) L.fwd = got * dir;
  }
  // Each lane: its place if it fits and the anchor sees it; else the first place on the way in to
  // the anchor that does; else the anchor itself.
  let apart = false;
  for (const L of lanes) {
    const px = fx * L.fwd + sx * L.side, py = fy * L.fwd + sy * L.side;
    const d = Math.sqrt(px * px + py * py);
    const steps = Math.ceil(d / ROOM_STEP);
    for (let k = 0; k < steps; k++) {
      const t = 1 - k / steps;
      const lx = ax + fx * L.fwd * t + sx * L.side * t, ly = ay + fy * L.fwd * t + sy * L.side * t;
      if (fits(w, lx, ly, L.ar, target) && (!tr.hasWalls || tr.los(ax, ay, lx, ly))) {
        L.x = lx;
        L.y = ly;
        apart = true;
        break;
      }
    }
  }
  if (!apart) return false;

  // The march (#505): a schedule for the distance left to each lane, shrinking at the slowest
  // member's speed from the farthest unit's way. A unit ahead of it slows (never below `floor` of the
  // pace) and one behind it catches up, so the rows form as the group goes and it travels as one.
  // Each cluster of nearby units (FORMATION.near) has its own schedule: a wide selection marches as
  // separate blocks that join the formation as they come in, not as pieces that all wait for the farthest.
  if (slowest(w, slots) === Infinity) return false;
  const laneOf = new Map<number, Lane>();
  for (const L of lanes) for (const s of L.units) laneOf.set(s, L);
  const way = (s: number) => {
    const L = laneOf.get(s)!;
    return Math.max(0, Math.sqrt((L.x - w.x[s]) ** 2 + (L.y - w.y[s]) ** 2) - L.ar);
  };
  const pace = new Map<number, number>(), due = new Map<number, number>();
  const flank = syncEnd(w, w.owner[slots[0]], slots, x, y);
  for (const group of clusters(w, slots, FORMATION.near)) {
    let slow = mean ? meanPace(w, group) : slowest(w, group);
    if (slow === Infinity) slow = mean ? meanPace(w, slots) : slowest(w, slots);
    // The schedule ends when the slowest covers the way of the cluster's middle (`from`), or later if
    // other dots of this player are marching to the same place: a timed flank arrives together.
    // A re-sent order to the same point (a player clicking again, bots every 2 s) keeps the schedule
    // it has, so the group doesn't slow to sort itself out again at every click.
    let prev = 0;
    for (const s of group) if (w.march[s] > 0 && w.formX[s] === x && w.formY[s] === y) prev = Math.max(prev, w.marchEnd[s]);
    const fresh = prev > w.tick ? prev : w.tick + Math.ceil((scheduleFrom(group.map(way)) / slow) * TICK_HZ);
    const end = Math.max(fresh, flank);
    for (const s of group) {
      pace.set(s, slow);
      due.set(s, end);
    }
  }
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
      w.march[s] = pace.get(s)!;
      w.marchEnd[s] = due.get(s)!;
      w.thenAr[s] = target ? finalAr : 0;
    }
  }
  return true;
}

/**
 * A marching unit's travel speed, given its full speed `spd` now (surge and
 * ground included) and its distance `d` to its lane against arrival radius
 * `ar`: the group's pace, plus or minus how far it is off the schedule, never
 * past `spd` and never below `floor` of the pace. With a target in sight it
 * fights at its own speed. Clears the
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
  // Carried (#526): a member slower than the march pace keeps up with it while it marches.
  if (w.rules.quickMarch) {
    const own = pace(w, i);
    if (own > 0 && mv > own) spd = (mv * spd) / own;
  }
  const left = mv * Math.max(0, w.marchEnd[i] - w.tick) * DT;
  const off = d - ar - left;
  // Behind the schedule: it catches up at once, up to its own speed.
  if (off >= 0) return Math.min(spd, mv + off * CATCH);
  // Ahead of it: it falls back onto the schedule over FORMATION.form seconds (0: over the whole way
  // left), so the rows sort out without the front coming to a crawl.
  // With quick march (#526) it doesn't wait for the rest (quickFloor 1): the rows form at the end.
  const span = FORMATION.form > 0 ? FORMATION.form : Math.max(DT, (w.marchEnd[i] - w.tick) * DT);
  const floor = w.rules.quickMarch ? FORMATION.quickFloor : FORMATION.floor;
  return Math.min(spd, Math.max(mv * floor, mv + off / span));
}
