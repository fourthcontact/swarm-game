// Warp (#407): a gate a player opens between two nests their team holds.
// Pathing never learns about gates: a move order routes through one when it
// is given (`routeMove`), and `updateGates` carries the dots that reach the
// entry over to the exit, a few a tick. Fixed map gates (#408) can reuse Gate.
import { NEUTRAL, PACTS, TICK_HZ, UNIT_STATS, WARP } from './constants';
import { clamp, dcos, dsin } from './mathx';
import { pushFx, UNIT_FEEDING, type Nest, type World } from './world';

export interface Gate {
  /** from World.gateSeq: unique in the match, and the order gates are handled in */
  id: number;
  /** the caster, and the team whose orders route through it */
  p: number;
  team: number;
  /** entry, and the nest it anchors to */
  ax: number;
  ay: number;
  na: number;
  /** exit, and the nest it anchors to */
  bx: number;
  by: number;
  nb: number;
  /** cast, opening and closing ticks */
  t0: number;
  opens: number;
  closes: number;
  /** dots of `team` it may still carry (enemies ride free) */
  left: number;
  /** throughput: WARP.rate added a tick, TICK_HZ spent per dot */
  acc: number;
  /** dots carried so far, any side: spreads the exits */
  passed: number;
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
 * the point itself clamped to within WARP.hop of it and pushed out of rock.
 * Null if p's team holds no such nest.
 */
export function warpEnd(w: World, p: number, x: number, y: number): WarpEnd | null {
  let best: Nest | null = null, bd = Infinity;
  for (const n of w.nests) {
    if (!anchorable(w, p, n)) continue;
    const d = (n.x - x) ** 2 + (n.y - y) ** 2;
    if (d < bd) (bd = d), (best = n);
  }
  if (!best) return null;
  let dx = x - best.x, dy = y - best.y;
  const d = Math.sqrt(bd);
  if (d > WARP.hop) (dx *= WARP.hop / d), (dy *= WARP.hop / d);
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
  const a = warpEnd(w, p, x, y), b = warpEnd(w, p, tx, ty);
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
  pushFx(w, 'warp', g.bx, g.by, p, WARP.ring, g.id, -1, g.ax, g.ay);
  return g;
}

/** The gate whose entry ring holds (x, y), any side's, or null. */
export function gateAt(w: World, x: number, y: number): Gate | null {
  for (const g of w.gates) if ((g.ax - x) ** 2 + (g.ay - y) ** 2 <= WARP.ring * WARP.ring) return g;
  return null;
}

/** Dots of g's team already walking into g: they hold places in its capacity. */
function headed(w: World, g: Gate): number {
  let k = 0;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.via[i] === g.id && w.teamOf[w.owner[i]] === g.team) k++;
  return k;
}

const queue: number[] = [];

/** Send `slots` into g, then on to (tx, ty) with arrival radius ar: at most `room` of them, those nearest the entry first. */
function enter(w: World, g: Gate, slots: number[], room: number, tx: number, ty: number, ar: number): void {
  if (room <= 0) return;
  const d2 = (s: number) => (w.x[s] - g.ax) ** 2 + (w.y[s] - g.ay) ** 2;
  if (room < slots.length) slots.sort((a, b) => d2(a) - d2(b) || a - b);
  for (const s of slots) {
    if (room-- <= 0) break;
    w.via[s] = g.id;
    w.viaX[s] = tx;
    w.viaY[s] = ty;
    w.viaArrive[s] = ar;
    w.ox[s] = g.ax;
    w.oy[s] = g.ay;
    // a small arrival radius, so a crowd keeps pressing into the ring
    w.arrive[s] = 4;
  }
}

/**
 * Route a move order (#407, decided option A2). The order was just set on
 * `slots` (all p's): target (x, y), arrival radius `ar`. An order onto a
 * gate's entry ring goes through it, whoever gives it; enemies ride free.
 * Otherwise each dot takes the team gate that makes its own walk shortest
 * (pathDist to the entry plus exit to target, against walking straight; a tie
 * walks), so dots already near the target don't go round. Only as many as a
 * gate can still carry go, those nearest its entry first; the rest walk.
 * `onNest`: the order targets a nest, never a ring.
 */
export function routeMove(w: World, p: number, slots: number[], x: number, y: number, ar: number, onNest: boolean): void {
  for (const s of slots) w.via[s] = 0;
  if (!w.gates.length || !slots.length) return;
  const ring = onNest ? null : gateAt(w, x, y);
  // Enemies ride free; the gate's own side is held to what it can still carry.
  if (ring) return enter(w, ring, slots.slice(), ring.team === w.teamOf[p] ? ring.left - headed(w, ring) : slots.length, ring.bx, ring.by, ar);
  const tr = w.terrain;
  const mine = w.gates.filter((o) => o.team === w.teamOf[p] && o.left > 0);
  if (!mine.length) return;
  const exitTo = mine.map((o) => tr.pathDist(o.bx, o.by, x, y, w.tick));
  // each dot's best gate, as an index into `mine` (-1: walk)
  queue.length = 0;
  for (const s of slots) {
    let best = tr.pathDist(w.x[s], w.y[s], x, y, w.tick), k = -1;
    for (let j = 0; j < mine.length; j++) {
      const d = tr.pathDist(w.x[s], w.y[s], mine[j].ax, mine[j].ay, w.tick) + exitTo[j];
      if (d < best) (best = d), (k = j);
    }
    queue.push(k);
  }
  for (let j = 0; j < mine.length; j++) {
    const into = slots.filter((_, i) => queue[i] === j);
    if (into.length) enter(w, mine[j], into, mine[j].left - headed(w, mine[j]), x, y, ar);
  }
}

/** Should g close now: time up, nothing left to carry, its caster out, or an anchor nest lost to the team or locked down? */
function spent(w: World, g: Gate): boolean {
  if (w.tick >= g.closes || g.left <= 0 || w.factions[g.p].eliminated) return true;
  for (const id of [g.na, g.nb]) {
    const n = w.nests[id];
    if (n.owner < 0 || n.owner === NEUTRAL || w.teamOf[n.owner] !== g.team || n.lockedUntil > w.tick) return true;
  }
  return false;
}

/**
 * Close g: dots still walking into it go on with their order on foot, and its
 * caster's cooldown starts. A dot ordered onto the ring has the far exit as its
 * order: it waits at the entry instead of starting a walk across the map.
 */
function closeGate(w: World, g: Gate): void {
  for (let i = 0; i < w.n; i++) {
    if (w.via[i] !== g.id) continue;
    const ring = w.viaX[i] === g.bx && w.viaY[i] === g.by;
    w.ox[i] = ring ? g.ax : w.viaX[i];
    w.oy[i] = ring ? g.ay : w.viaY[i];
    w.arrive[i] = w.viaArrive[i];
    w.via[i] = 0;
  }
  w.warpReady[g.p] = w.tick + WARP.cooldown;
  pushFx(w, 'warpClose', g.bx, g.by, g.p, WARP.ring, g.id, -1, g.ax, g.ay);
}

const GOLDEN = 2.399963229728653;

/** Carry dot i through g: out at the exit, moving outward, on the order it was given. */
function carry(w: World, g: Gate, i: number): void {
  const a = g.passed * GOLDEN;
  const r = WARP.spread + (g.passed % 5) * 4;
  const ca = dcos(a), sa = dsin(a);
  let nx = clamp(g.bx + ca * r, 2, w.width - 2), ny = clamp(g.by + sa * r, 2, w.height - 2);
  const tr = w.terrain;
  if (tr.hasWalls && tr.collide(nx, ny, UNIT_STATS[w.kind[i]].size * 0.5)) (nx = tr.ox), (ny = tr.oy);
  // px/py too, so the render draws no streak across the map
  w.x[i] = w.px[i] = nx;
  w.y[i] = w.py[i] = ny;
  w.vx[i] = ca * WARP.pop;
  w.vy[i] = sa * WARP.pop;
  w.ox[i] = w.viaX[i];
  w.oy[i] = w.viaY[i];
  w.arrive[i] = w.viaArrive[i];
  w.via[i] = 0;
  w.tgt[i] = -1;
  w.engaged[i] = 0;
  g.passed++;
}

/**
 * After movement each tick: gates close when they should, then each open gate
 * (in id order) carries the dots in its entry ring that are headed through it,
 * in slot order, as its throughput allows. The spatial grid isn't rebuilt, so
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
  const r2 = WARP.ring * WARP.ring;
  for (const g of w.gates) {
    if (w.tick < g.opens) continue;
    if (w.tick === g.opens) pushFx(w, 'warpOpen', g.bx, g.by, g.p, WARP.ring, g.id, -1, g.ax, g.ay);
    g.acc = Math.min(g.acc + WARP.rate, TICK_HZ + WARP.rate - 1);
    let n = 0;
    for (let i = 0; i < w.n && g.acc >= TICK_HZ; i++) {
      if (!w.alive[i] || w.via[i] !== g.id || w.state[i] === UNIT_FEEDING) continue;
      if ((w.x[i] - g.ax) ** 2 + (w.y[i] - g.ay) ** 2 > r2) continue;
      const own = w.teamOf[w.owner[i]] === g.team;
      if (own && g.left <= 0) break;
      carry(w, g, i);
      if (own) g.left--;
      g.acc -= TICK_HZ;
      n++;
    }
    // Nobody waiting: no more than one dot's worth banks up.
    if (n === 0) g.acc = Math.min(g.acc, TICK_HZ);
    if (n) pushFx(w, 'warpPass', g.bx, g.by, g.p, n, g.id, -1, g.ax, g.ay);
  }
}

/** Seconds of g left open (or until it opens, while winding up), for the HUD and render. */
export function gateSecs(w: World, g: Gate): number {
  return Math.max(0, (w.tick < g.opens ? g.opens : g.closes) - w.tick) / TICK_HZ;
}
