// Warp (#407): a gate a player opens between two nests their team holds.
// It works both ways: either ring is an entry, and the other is its exit.
// Pathing never learns about gates: a move order routes through one when it
// is given (`routeMove`), and `updateGates` carries the dots that reach an
// entry over to the other end, a few a tick. Fixed map gates (#408) are
// Gates too: placed with the map out in open ground, always open, with no
// caster. Each end is taken like a weak nest and stays with whoever took it
// last. A team enters from an end it holds; the other end can be anyone's.
import { DT, MAP_GATE, NEUTRAL, NUM_FACTIONS, PACTS, TICK_HZ, UNIT_STATS, WARP } from './constants';
import { clamp, dcos, dsin } from './mathx';
import { groupArrive } from './commands';
import { captureRate } from './nests';
import { sizeOf } from './rules';
import { queryRadius } from './spatial';
import { inArmy, pushFx, UNIT_FEEDING, type Nest, type World } from './world';

export interface Gate {
  /** from World.gateSeq: unique in the match, and the order gates are handled in */
  id: number;
  /** the caster, and the team whose orders route through it */
  p: number;
  team: number;
  /** end a (where the caster aimed first), and the nest it anchors to */
  ax: number;
  ay: number;
  na: number;
  /** end b, and the nest it anchors to */
  bx: number;
  by: number;
  nb: number;
  /** cast, opening and closing ticks */
  t0: number;
  opens: number;
  closes: number;
  /** dots of `team` it may still carry, both ways together (enemies ride free) */
  left: number;
  /** throughput, both ways together: WARP.rate added a tick, TICK_HZ spent per dot */
  acc: number;
  /** dots carried so far, any side: spreads the exits */
  passed: number;
  /**
   * A map's gate (#408): no caster (p and team -1), never closes, no
   * capacity. na and nb are the nests its ends face, where arrivals gather.
   */
  fixed?: boolean;
  /** a fixed gate's ends, [a, b]: who holds each (-1: nobody), whose dots are taking it, and how far (0..1) */
  hold?: [number, number];
  taker?: [number, number];
  ctl?: [number, number];
}

/** A gate's ring radius: a map gate's is bigger (#408). */
export const ringOf = (w: World, g: Gate): number => (g.fixed ? MAP_GATE.ring * sizeOf(w, 'warp') : WARP.ring * sizeOf(w, 'gate'));

/** A fixed gate never closes (#408): its `closes`, an int so the hash takes it as it is. */
const NEVER = 0x7fffffff;

/** A map's fixed gate (#408), open from the start, both ends held by nobody. `nest`: the nest each end faces. */
export function fixedGate(w: World, a: WarpEnd, b: WarpEnd): Gate {
  const g: Gate = { id: w.gateSeq++, p: -1, team: -1, ax: a.x, ay: a.y, na: a.nest, bx: b.x, by: b.y, nb: b.nest, t0: 0, opens: 0, closes: NEVER, left: 0, acc: 0, passed: 0, fixed: true, hold: [-1, -1], taker: [-1, -1], ctl: [0, 0] };
  w.gates.push(g);
  return g;
}

/** Who holds the end of fixed gate g that `way` enters by (-1: nobody). */
export const holderOf = (g: Gate, way: Way): number => g.hold![way > 0 ? 0 : 1];

/**
 * Can `team` go into g at the end `way` enters by? A cast gate: its own team
 * while it can still carry. A fixed gate (#408): a team holding that end.
 */
export function canEnter(w: World, g: Gate, team: number, way: Way): boolean {
  if (!g.fixed) return g.team === team && g.left > 0;
  const h = holderOf(g, way);
  return h >= 0 && w.teamOf[h] === team;
}

/** A gate end: the nest it anchors to and where it stands. */
export interface WarpEnd {
  nest: number;
  x: number;
  y: number;
}

/** A nest p's team holds that a gate can anchor to: not neutral or unowned, and not under Lockdown. */
export function anchorable(w: World, p: number, n: Nest): boolean {
  return n.owner >= 0 && n.owner !== NEUTRAL && w.teamOf[n.owner] === w.teamOf[p] && n.lockedUntil <= w.tick;
}

/**
 * Where a gate end aimed at (x, y) lands, as Blink's aim snaps: the nest
 * nearest the point that p's team can anchor to (ties to the lower id), then
 * the point itself clamped to within WARP.hop of it (less with small zones) and pushed out of rock.
 * Null if p's team holds no such nest.
 *
 * The end never sits on its nest (#452): a ring over a nest can't be clicked,
 * since a click there picks the nest. It stays at least the nest's radius
 * plus the ring's from the nest's centre. A point on the nest itself (a click
 * on it, or the centre of dots selected round it) puts the end just beside
 * the nest, on the side facing (fx, fy), the gate's other end, when that's given.
 */
export function warpEnd(w: World, p: number, x: number, y: number, fx = x, fy = y): WarpEnd | null {
  let best: Nest | null = null, bd = Infinity;
  for (const n of w.nests) {
    if (!anchorable(w, p, n)) continue;
    const d = (n.x - x) ** 2 + (n.y - y) ** 2;
    if (d < bd) (bd = d), (best = n);
  }
  if (!best) return null;
  let dx = x - best.x, dy = y - best.y;
  let d = Math.sqrt(bd);
  if (d <= best.r) {
    const ex = fx - best.x, ey = fy - best.y, e = Math.sqrt(ex * ex + ey * ey);
    // just beside it: the dots round the nest walk the least
    if (e > best.r) (dx = ex / e), (dy = ey / e), (d = 1);
  }
  if (d < 1e-6) (dx = 1), (dy = 0), (d = 1);
  const hop = WARP.hop * sizeOf(w, 'warp');
  const min = Math.min(hop, best.r + WARP.ring * sizeOf(w, 'gate') + 4);
  const k = clamp(d, min, hop) / d;
  dx *= k;
  dy *= k;
  const [gx, gy] = w.terrain.freePoint(clamp(best.x + dx, 4, w.width - 4), clamp(best.y + dy, 4, w.height - 4));
  return { nest: best.id, x: gx, y: gy };
}

/** p's gate, winding up or open, or null. */
export const gateOf = (w: World, p: number): Gate | null => w.gates.find((g) => g.p === p) ?? null;

/** Ticks until p may open a gate: 0 now, -1 while p's gate is up. */
export function warpWait(w: World, p: number): number {
  if (gateOf(w, p)) return -1;
  return Math.max(0, w.warpReady[p] - w.tick);
}

/** Can p pay for a gate: its energy, or under Blood price its dots (as `pay` in commands.ts, keeping one)? */
export function warpAfford(w: World, p: number): boolean {
  const f = w.factions[p];
  return f.mods.bloodPrice ? w.unitCount[p] - Math.ceil(WARP.cost / PACTS.bloodPerUnit) >= 1 : f.energy >= WARP.cost;
}

/** Has gate g opened (it isn't still winding up)? */
export const gateOpen = (w: World, g: Gate): boolean => w.tick >= g.opens;

/**
 * Both ends of a gate p aims from (x, y) to (tx, ty), or why it can't open:
 * 'locked' off this match, 'needless' while p's gate is up or cooling down,
 * 'target' with no nest to anchor to, one nest for both ends, or ends closer
 * than WARP.apart walking. Energy is the caller's (commands.ts).
 */
export function warpPlan(w: World, p: number, x: number, y: number, tx: number, ty: number): [WarpEnd, WarpEnd] | 'locked' | 'needless' | 'target' {
  if (!w.warpOn) return 'locked';
  if (warpWait(w, p) !== 0) return 'needless';
  const a = warpEnd(w, p, x, y, tx, ty), b = warpEnd(w, p, tx, ty, x, y);
  if (!a || !b || a.nest === b.nest) return 'target';
  if (w.terrain.pathDist(a.x, a.y, b.x, b.y, w.tick) < WARP.apart) return 'target';
  return [a, b];
}

/** Open p's gate (paid for already): it winds up, then opens. */
export function openGate(w: World, p: number, a: WarpEnd, b: WarpEnd): Gate {
  const g: Gate = {
    id: w.gateSeq++,
    p,
    team: w.teamOf[p],
    ax: a.x,
    ay: a.y,
    na: a.nest,
    bx: b.x,
    by: b.y,
    nb: b.nest,
    t0: w.tick,
    opens: w.tick + WARP.windup,
    closes: w.tick + WARP.windup + WARP.open,
    left: WARP.capacity,
    acc: 0,
    passed: 0,
  };
  w.gates.push(g);
  pushFx(w, 'warp', g.bx, g.by, p, ringOf(w, g), g.id, -1, g.ax, g.ay);
  return g;
}

/**
 * A way through a gate: +1 in at end a and out at b, -1 in at b and out at a.
 * A dot's `via` is the gate id times its way.
 */
export type Way = 1 | -1;

/** Where a dot going `way` through g goes in, and where it comes out. */
export const entryOf = (g: Gate, way: Way): [number, number] => (way > 0 ? [g.ax, g.ay] : [g.bx, g.by]);
export const exitOf = (g: Gate, way: Way): [number, number] => (way > 0 ? [g.bx, g.by] : [g.ax, g.ay]);

/** The gate with a ring holding (x, y), any side's, and the way an order there goes through it; or null. */
export function gateEnd(w: World, x: number, y: number): [Gate, Way] | null {
  for (const g of w.gates) {
    const r2 = ringOf(w, g) ** 2;
    if ((g.ax - x) ** 2 + (g.ay - y) ** 2 <= r2) return [g, 1];
    if ((g.bx - x) ** 2 + (g.by - y) ** 2 <= r2) return [g, -1];
  }
  return null;
}

/** The gate with a ring holding (x, y), any side's, or null. */
export const gateAt = (w: World, x: number, y: number): Gate | null => gateEnd(w, x, y)?.[0] ?? null;

/** Dots of g's team already walking into g, either way: they hold places in its capacity. */
function headed(w: World, g: Gate): number {
  let k = 0;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && Math.abs(w.via[i]) === g.id && w.teamOf[w.owner[i]] === g.team) k++;
  return k;
}

/**
 * viaArrive for an order onto a ring: once through, gather beside the exit
 * (#452). The dots store minus their group's arrival radius.
 */
const HOLD = -1;

const queue: number[] = [];

/**
 * Send `slots` into g going `way`, then on to (tx, ty) with arrival radius ar
 * (HOLD: gather beside the exit): at most `room` of them, those nearest the
 * entry first.
 */
function enter(w: World, g: Gate, way: Way, slots: number[], room: number, tx: number, ty: number, ar: number): void {
  if (room <= 0) return;
  if (ar === HOLD) ar = -groupArrive(Math.min(room, slots.length), w);
  const [ex, ey] = entryOf(g, way);
  const d2 = (s: number) => (w.x[s] - ex) ** 2 + (w.y[s] - ey) ** 2;
  if (room < slots.length) slots.sort((a, b) => d2(a) - d2(b) || a - b);
  for (const s of slots) {
    if (room-- <= 0) break;
    w.via[s] = g.id * way;
    w.viaX[s] = tx;
    w.viaY[s] = ty;
    w.viaArrive[s] = ar;
    w.ox[s] = ex;
    w.oy[s] = ey;
    // a small arrival radius, so a crowd keeps pressing into the ring
    w.arrive[s] = 4;
  }
}

/**
 * Casting with dots selected (#452): `slots` (p's own) go into g at its first
 * end, as an order onto that ring would send them, and gather beside the exit.
 */
export function sendInto(w: World, g: Gate, slots: number[]): void {
  if (slots.length) enter(w, g, 1, slots, g.left - headed(w, g), g.bx, g.by, HOLD);
}

/**
 * Route a move order (#407, decided option A2). The order was just set on
 * `slots` (all p's): target (x, y), arrival radius `ar`. An order onto either
 * ring of a gate goes through it to the other end, whoever gives it; enemies
 * ride free. Those dots hold where they come out, so they don't crowd the far
 * ring, and an order to "here" for them never reads as that ring.
 * Otherwise each dot takes the team gate and way that make its own walk
 * shortest (pathDist to the entry plus exit to target, against walking
 * straight; a tie walks), so dots already near the target don't go round, and
 * dots that just came out never route back. Only as many as a gate can still
 * carry go, those nearest its entry first; the rest walk.
 * `onNest`: the order targets a nest, never a ring.
 */
export function routeMove(w: World, p: number, slots: number[], x: number, y: number, ar: number, onNest: boolean): void {
  for (const s of slots) w.via[s] = 0;
  if (!w.gates.length || !slots.length) return;
  const team = w.teamOf[p];
  const ring = onNest ? null : gateEnd(w, x, y);
  if (ring) {
    const [g, way] = ring;
    // A fixed gate (#408) takes as many as come, once their team holds the end: till then they wait in it, taking it.
    if (g.fixed) return enter(w, g, way, slots.slice(), slots.length, x, y, HOLD);
    // Enemies ride free; the gate's own side is held to what it can still carry.
    const room = g.team === team ? g.left - headed(w, g) : slots.length;
    return enter(w, g, way, slots.slice(), room, x, y, HOLD);
  }
  const tr = w.terrain;
  // the gates this team can take, either way
  const mine = w.gates.filter((o) => canEnter(w, o, team, 1) || canEnter(w, o, team, -1));
  if (!mine.length) return;
  // from each end to the target: [a, b] per gate
  const endTo = mine.map((o) => [tr.pathDist(o.ax, o.ay, x, y, w.tick), tr.pathDist(o.bx, o.by, x, y, w.tick)]);
  // each dot's best gate and way, as 2 * (index into `mine`) + (0: a to b, 1: b to a); -1 walks
  queue.length = 0;
  for (const s of slots) {
    let best = tr.pathDist(w.x[s], w.y[s], x, y, w.tick), k = -1;
    for (let j = 0; j < mine.length; j++) {
      const o = mine[j];
      // a cast gate goes both ways for its team; a fixed one only from an end the team holds
      if (canEnter(w, o, team, 1)) {
        const ab = tr.pathDist(w.x[s], w.y[s], o.ax, o.ay, w.tick) + endTo[j][1];
        if (ab < best) (best = ab), (k = 2 * j);
      }
      if (canEnter(w, o, team, -1)) {
        const ba = tr.pathDist(w.x[s], w.y[s], o.bx, o.by, w.tick) + endTo[j][0];
        if (ba < best) (best = ba), (k = 2 * j + 1);
      }
    }
    queue.push(k);
  }
  // Both ways draw on one capacity; a to b is filled first.
  for (let k = 0; k < 2 * mine.length; k++) {
    const into = slots.filter((_, i) => queue[i] === k);
    const g = mine[k >> 1];
    if (into.length) enter(w, g, k & 1 ? -1 : 1, into, g.fixed ? into.length : g.left - headed(w, g), x, y, ar);
  }
}

/** Should g close now: time up, nothing left to carry, its caster out, or an anchor nest lost to the team or locked down? */
function spent(w: World, g: Gate): boolean {
  if (g.fixed) return false;
  if (w.tick >= g.closes || g.left <= 0 || w.factions[g.p].eliminated) return true;
  for (const id of [g.na, g.nb]) {
    const n = w.nests[id];
    if (n.owner < 0 || n.owner === NEUTRAL || w.teamOf[n.owner] !== g.team || n.lockedUntil > w.tick) return true;
  }
  return false;
}

/**
 * Close g: dots still walking into it go on with their order on foot, and its
 * caster's cooldown starts. A dot ordered onto a ring waits at that ring.
 */
function closeGate(w: World, g: Gate): void {
  for (let i = 0; i < w.n; i++) if (Math.abs(w.via[i]) === g.id) release(w, i);
  w.warpReady[g.p] = w.tick + WARP.cooldown;
  pushFx(w, 'warpClose', g.bx, g.by, g.p, ringOf(w, g), g.id, -1, g.ax, g.ay);
}

/** Dot i stops heading into its gate: on with its order on foot, or, ordered onto a ring, waiting there. */
function release(w: World, i: number): void {
  if (w.viaArrive[i] < 0) {
    // (ox, oy) is already the entry it was walking to
    w.arrive[i] = -w.viaArrive[i];
  } else {
    w.ox[i] = w.viaX[i];
    w.oy[i] = w.viaY[i];
    w.arrive[i] = w.viaArrive[i];
  }
  w.via[i] = 0;
}

/**
 * A fixed gate's end shuts to a team the moment the team loses it (#408):
 * dots still walking to it go on with their order on foot. Dots ordered onto
 * the end itself stay, to take it back and go through. Only the dots headed
 * into a fixed gate are checked.
 */
function shutFixed(w: World): void {
  let any = false;
  for (const g of w.gates) if (g.fixed) any = true;
  if (!any) return;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || !w.via[i] || w.viaArrive[i] < 0) continue;
    const id = Math.abs(w.via[i]);
    const g = w.gates.find((o) => o.id === id);
    if (g?.fixed && !canEnter(w, g, w.teamOf[w.owner[i]], w.via[i] > 0 ? 1 : -1)) release(w, i);
  }
}

const GOLDEN = 2.399963229728653;

/** f's place among its team's factions, in faction order: 0 for the first. */
function seatOf(w: World, f: number): number {
  let k = 0;
  for (let o = 0; o < f; o++) if (w.factions[o].active && w.teamOf[o] === w.teamOf[f]) k++;
  return k;
}

const near: number[] = [];
/** part-taken control fades this much a tick with nobody there, as a nest's */
const DT_FADE = DT * 0.08;
const counts = new Float64Array(NUM_FACTIONS);

/**
 * Fixed gate ends are taken like a weak nest (#408): dots of one team in the
 * zone drain another team's hold, then build their own; MAP_GATE.capture
 * times a level-1 nest's rate. Fighting there freezes it. No garrison, no
 * defence, and with nobody there a held end stays held; part-taken control
 * fades. Neutral dots never take one.
 */
function takeEnds(w: World): void {
  for (const g of w.gates) {
    if (!g.fixed) continue;
    for (let e = 0; e < 2; e++) {
      const x = e ? g.bx : g.ax, y = e ? g.by : g.ay;
      counts.fill(0);
      queryRadius(w, x, y, MAP_GATE.zone * sizeOf(w, 'warp'), near);
      for (const s of near) if (inArmy(w, s) && w.owner[s] !== NEUTRAL) counts[w.owner[s]]++;
      let team = -1, lead = -1, total = 0, fight = false;
      for (let f = 0; f < NUM_FACTIONS; f++) {
        if (!counts[f]) continue;
        if (team < 0) (team = w.teamOf[f]), (lead = f), (total = counts[f]);
        else if (w.teamOf[f] === team) {
          total += counts[f];
          if (counts[f] > counts[lead]) lead = f;
        } else fight = true;
      }
      if (fight) continue;
      const hold = g.hold![e], taker = g.taker![e];
      if (team < 0) {
        if (hold < 0) g.ctl![e] = Math.max(0, g.ctl![e] - DT_FADE);
        continue;
      }
      if (hold >= 0 && w.teamOf[hold] === team) continue;
      const rate = captureRate(total, 1) * MAP_GATE.capture * w.factions[lead].mods.captureRate;
      if (hold >= 0 || (taker >= 0 && w.teamOf[taker] !== team && g.ctl![e] > 0)) {
        // someone else's: drain it first
        g.ctl![e] -= rate;
        if (g.ctl![e] <= 0) (g.hold![e] = -1), (g.ctl![e] = 0), (g.taker![e] = lead);
        continue;
      }
      g.taker![e] = lead;
      g.ctl![e] += rate;
      if (g.ctl![e] >= 1) {
        g.ctl![e] = 1;
        g.hold![e] = lead;
        pushFx(w, 'warpTake', x, y, lead, ringOf(w, g), g.id, hold);
      }
    }
  }
}

/**
 * Carry dot i through g going `way`: out at the other end, on the order it was
 * given. Dots come out packed together on one side of the exit (#452), not
 * spread all round it, so they aren't picked off one by one: the side facing
 * their order's target, or for dots ordered onto the ring, the side facing
 * away from the exit's nest, where they gather. That spot is clear of the
 * ring, so an order to the arrivals isn't one onto the ring.
 */
function carry(w: World, g: Gate, way: Way, i: number): void {
  const [bx, by] = exitOf(g, way);
  const hold = w.viaArrive[i] < 0;
  const ar = Math.abs(w.viaArrive[i]);
  const n = w.nests[way > 0 ? g.nb : g.na];
  // A map gate's arrivals gather toward the nest its exit faces, the ground it links to (#408).
  const s = g.fixed ? -1 : 1;
  let dx = hold ? s * (bx - n.x) : w.viaX[i] - bx, dy = hold ? s * (by - n.y) : w.viaY[i] - by;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 1e-6) (dx = 1), (dy = 0);
  else (dx /= d), (dy /= d);
  // Each teammate's dots gather at a spot of their own, fanned round that side (#408).
  const seat = seatOf(w, w.owner[i]);
  if (seat) {
    const turn = MAP_GATE.fan * ((seat + 1) >> 1) * (seat & 1 ? 1 : -1);
    const c = dcos(turn), sn = dsin(turn);
    [dx, dy] = [dx * c - dy * sn, dx * sn + dy * c];
  }
  const out = ringOf(w, g) + WARP.spread * sizeOf(w, 'warp') + ar;
  const tr = w.terrain;
  const [cx, cy] = tr.freePoint(clamp(bx + dx * out, 4, w.width - 4), clamp(by + dy * out, 4, w.height - 4));
  // a tight cluster round (cx, cy)
  const a = g.passed * GOLDEN, r = 3.2 * Math.sqrt(g.passed % 36) * (w.rules.spacing ?? 1);
  let nx = clamp(cx + dcos(a) * r, 2, w.width - 2), ny = clamp(cy + dsin(a) * r, 2, w.height - 2);
  if (tr.hasWalls && tr.collide(nx, ny, UNIT_STATS[w.kind[i]].size * 0.5)) (nx = tr.ox), (ny = tr.oy);
  // px/py too, so the render draws no streak across the map
  w.x[i] = w.px[i] = nx;
  w.y[i] = w.py[i] = ny;
  w.vx[i] = dx * WARP.pop;
  w.vy[i] = dy * WARP.pop;
  w.ox[i] = hold ? cx : w.viaX[i];
  w.oy[i] = hold ? cy : w.viaY[i];
  w.arrive[i] = ar;
  w.via[i] = 0;
  w.tgt[i] = -1;
  w.engaged[i] = 0;
  g.passed++;
  // render only: a beam from the exit to where the dot landed, so the eye can follow it
  pushFx(w, 'warpLand', nx, ny, w.owner[i], 0, g.id, -1, bx, by);
}

/**
 * After movement each tick: gates close when they should, then each open gate
 * (in id order) carries the dots in either ring that are headed through it
 * from that ring, in slot order, as its throughput allows. The spatial grid isn't rebuilt, so
 * it is stale for carried dots for the rest of the tick, as after a Blink.
 */
export function updateGates(w: World): void {
  if (!w.gates.length) return;
  const keep: Gate[] = [];
  for (const g of w.gates) {
    if (spent(w, g)) closeGate(w, g);
    else keep.push(g);
  }
  w.gates = keep;
  takeEnds(w);
  shutFixed(w);
  for (const g of w.gates) {
    if (w.tick < g.opens) continue;
    // A map gate takes dots only near its middle, in the black hole, not anywhere in its ring.
    const r2 = (g.fixed ? MAP_GATE.enter * sizeOf(w, 'warp') : ringOf(w, g)) ** 2;
    if (w.tick === g.opens && !g.fixed) pushFx(w, 'warpOpen', g.bx, g.by, g.p, ringOf(w, g), g.id, -1, g.ax, g.ay);
    g.acc = Math.min(g.acc + WARP.rate, TICK_HZ + WARP.rate - 1);
    // dots carried a to b, and b to a
    let ab = 0, ba = 0;
    for (let i = 0; i < w.n && g.acc >= TICK_HZ; i++) {
      if (!w.alive[i] || Math.abs(w.via[i]) !== g.id || w.state[i] === UNIT_FEEDING) continue;
      const way: Way = w.via[i] > 0 ? 1 : -1;
      const [ex, ey] = entryOf(g, way);
      if ((w.x[i] - ex) ** 2 + (w.y[i] - ey) ** 2 > r2) continue;
      if (g.fixed) {
        if (!canEnter(w, g, w.teamOf[w.owner[i]], way)) {
          // Ordered onto the end: wait in it till the team holds it, then go through.
          // Otherwise the entry was lost on the way: walk on instead (#408).
          if (w.viaArrive[i] >= 0) release(w, i);
          continue;
        }
        carry(w, g, way, i);
        g.acc -= TICK_HZ;
        if (way > 0) ab++;
        else ba++;
        continue;
      }
      const own = w.teamOf[w.owner[i]] === g.team;
      if (own && g.left <= 0) break;
      carry(w, g, way, i);
      if (own) g.left--;
      g.acc -= TICK_HZ;
      if (way > 0) ab++;
      else ba++;
    }
    // Nobody waiting: no more than one dot's worth banks up.
    if (ab + ba === 0) g.acc = Math.min(g.acc, TICK_HZ);
    // (x, y) is where they came out, (x0, y0) where they went in
    // A fixed gate's passes wear the colour of whoever holds the entry (#408).
    if (ab) pushFx(w, 'warpPass', g.bx, g.by, g.fixed ? holderOf(g, 1) : g.p, ab, g.id, -1, g.ax, g.ay);
    if (ba) pushFx(w, 'warpPass', g.ax, g.ay, g.fixed ? holderOf(g, -1) : g.p, ba, g.id, -1, g.bx, g.by);
  }
}

/** Seconds of g left open (or until it opens, while winding up), for the HUD and render. */
export function gateSecs(w: World, g: Gate): number {
  if (g.fixed) return Infinity;
  return Math.max(0, (w.tick < g.opens ? g.opens : g.closes) - w.tick) / TICK_HZ;
}
