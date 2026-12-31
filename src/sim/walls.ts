// Drawn walls (#534), from the #456 "lines" prototype. A stroke becomes a row
// of segments between posts, and one selected Shield goes to stand in the
// middle of each segment. A segment stands as soon as its Shield is in place,
// at WALLS.raise of its hit points; the Shield then builds it up, paying
// energy (WALLS.build, WALLS.energy). A standing segment blocks enemies;
// allies walk through.
//
// The segment is what enemies fight. Its Shield is part of it: it is rooted,
// can't be struck and doesn't fight. When the segment's hit points run out it
// breaks and its Shield dies with it. A Shield that takes the empty place
// (WALLS.refill: a spare of the order first, then any idle Shield of the
// owner's nearby) raises it again. A segment whose Shield leaves falls at once,
// so the same Shields never hold two walls.
//
// Guards: the `guard` order (a move order given on your own wall) posts units
// in two rows behind that wall, Spears in front (more units line up behind
// them, unposted). In place they hold instead of chasing, and any kind reaches
// WALLS.guard.reach. Any other order takes them off; so does the wall's end.
//
// Joins: a stroke's end within WALLS.snap of your own wall, rock or the map's
// edge is pinned there, so walls chain into each other and into terrain. A
// stroke that ends near its start is a ring.
//
// A move that mixes holders with other dots leaves the holders in place (box
// drags catch them); a move of holders alone lifts them.
//
// Breaking: enemies stopped at a wall walk round an open end within
// WALLS.detour; farther from one, or at a closed ring, they hit the segment
// (WALLS.vs: Spears hit hardest). Blink lands short of an enemy wall. Nova,
// Barrage and Scorch hit the segments in their radius (WALLS.power).
//
// Shelter (the entrenched economy): a nest enclosed by its owner's standing
// walls spawns faster (WALLS.shelter). Joined walls, rock and the map's edge
// all count toward the one enclosure.
//
// All of it runs only with Rules.walls on; with it off nothing here is reached
// and no state is created, so such matches hash as before.
import { rangeOf, sizeOf } from './rules';
import { firstWall, isFoe, SEG, wallRoutesStale, wallSteer, wallWalkDist } from './wallRoute';
import { fileWalls, wallsAtStep, wallsInBox } from './wallGrid';
import { DT, ENERGY, Kind, NEUTRAL, POWER, TICK_HZ, UNIT_STATS, WALLS } from './constants';
import { clamp, datan2, dcos, dsin } from './mathx';
import { inArmy, pushFx, type Nest, type World } from './world';
import { fightOf, moveOf, paceOf, registerWalls } from './playtest';

/** A wall post, where segments meet: free (`anchor` 0), or pinned to rock or the map's edge (1) or to another wall of yours (2). */
export interface WallPost {
  x: number;
  y: number;
  anchor: number;
}

export interface Wall {
  id: number;
  p: number;
  posts: WallPost[];
  /** a ring: a last segment joins the last post to the first */
  closed: boolean;
  /**
   * per segment (k joins post k to k+1, wrapping on a ring): hit points,
   * whether it stands (1: it blocks) or not (0: not yet up, or broken), and
   * the uid of the Shield assigned to stand in its middle (0: none)
   */
  hp: number[];
  up: number[];
  uid: number[];
  /** per segment: the tick it was last struck (0: never); it isn't built up again until WALLS.calm after */
  hit: number[];
  /** per segment: 1 when it lies in rock, which stands in for it: no Shield, nothing to break */
  rock: number[];
  /** per segment: where its Shield stands, [x, y, ...]: its middle, or the middle of the part clear of rock */
  stand: number[];
  /** uids of the order's spare Shields: one near an empty segment takes it (WALLS.refill) */
  spare: number[];
}

/** A planned wall: its posts and how many Shields it takes, one a segment. */
export interface WallPlan {
  posts: { x: number; y: number; anchor: number }[];
  closed: boolean;
  /** Shields it takes: one for each segment that isn't in rock */
  need: number;
  /** per segment: 1 when rock stands in for it, and where its Shield stands (see Wall) */
  rock: number[];
  stand: number[];
  /** the stroke was longer than the Shields could hold, so it was cut round its middle (joins dropped) */
  cut: boolean;
  /** energy to build it from nothing */
  cost: number;
}

/**
 * Live segments, rebuilt each step by updateWalls (derived, so snapshots skip
 * them): per segment SEG numbers: ax, ay, bx, by, owner, wall index, segment,
 * then the ends of its run of standing segments: rax, ray, raOpen, rbx, rby, rbOpen.
 */
export { SEG };

const hyp = (x: number, y: number): number => Math.sqrt(x * x + y * y);
/** a unit farther than this past its arrive radius from its order point is on its way, not stationed */
const PASS = 60;

/** Number of segments of a wall. */
export const segCount = (L: { posts: unknown[]; closed: boolean }): number => (L.closed ? L.posts.length : L.posts.length - 1);

/** Is the wall rule on in this match? */
export const wallsOn = (w: World): boolean => !!w.rules.walls;

/** The nearest point on p's own walls' segments within `r` of (x, y), or null. */
function nearOwnWall(w: World, p: number, x: number, y: number, r: number): [number, number] | null {
  let best: [number, number] | null = null, bd = r * r;
  for (const L of w.walls ?? []) {
    if (L.p !== p) continue;
    const m = segCount(L);
    for (let k = 0; k < m; k++) {
      const a = L.posts[k], b = L.posts[(k + 1) % L.posts.length];
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? clamp(((x - a.x) * dx + (y - a.y) * dy) / l2, 0, 1) : 0;
      const qx = a.x + dx * t, qy = a.y + dy * t;
      const d = (qx - x) ** 2 + (qy - y) ** 2;
      if (d < bd) (bd = d), (best = [qx, qy]);
    }
  }
  return best;
}

/** A point just inside rock or past the map's edge within `r` of (x, y), or null. */
function nearRock(w: World, x: number, y: number, r: number): [number, number] | null {
  // The map's edge first: units never pass x < 2 or x > width - 2.
  const ex = x < r ? -1 : x > w.width - r ? w.width + 1 : NaN;
  const ey = y < r ? -1 : y > w.height - r ? w.height + 1 : NaN;
  if (ex === ex || ey === ey) {
    const dxe = ex === ex ? Math.abs(ex - x) : Infinity, dye = ey === ey ? Math.abs(ey - y) : Infinity;
    return dxe <= dye ? [ex, y] : [x, ey];
  }
  const tr = w.terrain;
  if (!tr.hasWalls) return null;
  let d = tr.clearance(x, y);
  if (d >= r) return null;
  // Walk down the distance gradient until just inside.
  for (let k = 0; k < 6 && d > -2; k++) {
    const h = 2;
    const gx = tr.clearance(x + h, y) - tr.clearance(x - h, y), gy = tr.clearance(x, y + h) - tr.clearance(x, y - h);
    const l = hyp(gx, gy);
    if (l < 1e-9) break;
    x -= (gx / l) * (d + 3);
    y -= (gy / l) * (d + 3);
    d = tr.clearance(x, y);
  }
  return d <= 0 ? [x, y] : null;
}

/** px between posts, and how near a join is, in this match (#456) */
export const postSpace = (w: World): number => WALLS.space * sizeOf(w, 'wall');
const snapOf = (w: World): number => WALLS.snap * sizeOf(w, 'wall');

/** Where a stroke's end at (x, y) joins: your wall (anchor 2), rock or the edge (1), or nothing (null). */
export function joinAt(w: World, p: number, x: number, y: number): { x: number; y: number; anchor: number } | null {
  const own = nearOwnWall(w, p, x, y, snapOf(w));
  if (own) return { x: own[0], y: own[1], anchor: 2 };
  const rock = nearRock(w, x, y, snapOf(w));
  return rock ? { x: rock[0], y: rock[1], anchor: 1 } : null;
}

/** The point at arc length t along polyline P [x, y, ...]. */
function at(P: number[], t: number): [number, number] {
  for (let k = 2; k < P.length; k += 2) {
    const sl = hyp(P[k] - P[k - 2], P[k + 1] - P[k - 1]);
    if (t <= sl || k === P.length - 2) {
      const f = sl > 0 ? clamp(t / sl, 0, 1) : 0;
      return [P[k - 2] + (P[k] - P[k - 2]) * f, P[k - 1] + (P[k + 1] - P[k - 1]) * f];
    }
    t -= sl;
  }
  return [P[0], P[1]];
}

function length(P: number[]): number {
  let len = 0;
  for (let k = 2; k < P.length; k += 2) len += hyp(P[k] - P[k - 2], P[k + 1] - P[k - 1]);
  return len;
}

/** Does stroke P [x, y, ...] close on itself (a ring)? */
export function strokeCloses(w: World, P: number[]): boolean {
  const len = length(P);
  return P.length >= 6 && len > postSpace(w) * 3 && hyp(P[0] - P[P.length - 2], P[1] - P[P.length - 1]) < Math.max(snapOf(w) * 1.5, len * 0.15);
}

/**
 * Rock stands in for the wall where the stroke crosses it (#534): a post in
 * rock is a join (its anchor is set here), a segment with both ends in rock
 * needs no Shield, and a segment that runs into rock is held from the middle
 * of its clear part. Per segment: rock (1: no Shield) and where its Shield
 * stands; `need` is the Shields it takes.
 */
function holdOf(w: World, posts: WallPlan['posts'], closed: boolean): { rock: number[]; stand: number[]; need: number } {
  const tr = w.terrain;
  const room = UNIT_STATS[Kind.Tank].size * 0.5 + 1.5;
  const clear = (x: number, y: number): boolean => !tr.hasWalls || tr.clearance(x, y) >= room;
  const inRock = posts.map((q) => !clear(q.x, q.y));
  posts.forEach((q, k) => {
    if (inRock[k] && !q.anchor) q.anchor = 1;
  });
  const segs = closed ? posts.length : posts.length - 1;
  const rock: number[] = [], stand: number[] = [];
  let need = 0;
  for (let k = 0; k < segs; k++) {
    const j = (k + 1) % posts.length, a = posts[k], b = posts[j];
    let x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, ok = clear(x, y);
    if (inRock[k] !== inRock[j]) {
      // from the clear end, the farthest point still clear; stand halfway to it
      const f = inRock[k] ? b : a, t = inRock[k] ? a : b;
      let far = 0;
      for (let i = 1; i <= 8; i++) {
        if (!clear(f.x + ((t.x - f.x) * i) / 8, f.y + ((t.y - f.y) * i) / 8)) break;
        far = i / 8;
      }
      x = f.x + (t.x - f.x) * far * 0.5;
      y = f.y + (t.y - f.y) * far * 0.5;
      ok = clear(x, y);
    }
    rock.push(ok ? 0 : 1);
    stand.push(x, y);
    if (ok) need++;
  }
  return { rock, stand, need };
}

/** How far from nest n's middle p's walls keep: farther from an enemy's nest, so it can't be jailed (#534). */
const keepOut = (w: World, p: number, n: Nest): number => n.r + sizeOf(w, 'clear') * (n.owner >= 0 && n.owner < NEUTRAL && isFoe(w, p, n.owner) ? WALLS.clearFoe : WALLS.clear);

/** Energy per hp a Shield builds or repairs in this match: what planWall quotes is what updateWalls charges. */
const hpPrice = (w: World): number => WALLS.energy * (paceOf(w)?.wall() ?? 1);

/**
 * Plan p's wall along stroke `pts` with up to `shields` Shields. The UI's
 * preview and the sim both use this, so what is drawn is what is built.
 * Null when there aren't enough Shields or the stroke is too short.
 */
export function planWall(w: World, p: number, pts: number[], shields: number): WallPlan | null {
  const avail = shields;
  if (avail < WALLS.min || pts.length < 4) return null;
  let P: number[] = [pts[0], pts[1]];
  // a point every 8 px at most, so no chord between two far points cuts a nest's corner
  for (let k = 2; k < pts.length; k += 2) {
    const ax = pts[k - 2], ay = pts[k - 1], n = Math.ceil(hyp(pts[k] - ax, pts[k + 1] - ay) / 8);
    for (let j = 1; j <= n; j++) P.push(ax + ((pts[k] - ax) * j) / n, ay + ((pts[k + 1] - ay) * j) / n);
  }
  // Keep off the nests (#534): a stretch of the stroke inside a nest's keep-out goes round its
  // edge instead, the shorter way from where it came in to where it left. A stroke that starts
  // or ends inside is pushed straight out.
  for (const n of w.nests) {
    const r = keepOut(w, p, n);
    const inside = (k: number): boolean => hyp(P[k] - n.x, P[k + 1] - n.y) < r;
    const Q: number[] = [];
    for (let k = 0; k < P.length; k += 2) {
      if (!inside(k)) {
        Q.push(P[k], P[k + 1]);
        continue;
      }
      let e = k;
      while (e + 2 < P.length && inside(e + 2)) e += 2;
      if (k > 0 && e + 2 < P.length) {
        const a0 = datan2(P[k - 1] - n.y, P[k - 2] - n.x);
        let da = datan2(P[e + 3] - n.y, P[e + 2] - n.x) - a0;
        if (da > Math.PI) da -= 2 * Math.PI;
        if (da <= -Math.PI) da += 2 * Math.PI;
        const steps = Math.max(1, Math.ceil((Math.abs(da) * r) / 8));
        for (let j = 0; j <= steps; j++) Q.push(n.x + r * dcos(a0 + (da * j) / steps), n.y + r * dsin(a0 + (da * j) / steps));
      } else {
        for (let q = k; q <= e; q += 2) {
          const dx = P[q] - n.x, dy = P[q + 1] - n.y, d = hyp(dx, dy);
          Q.push(n.x + (d > 0 ? dx / d : 1) * r, n.y + (d > 0 ? dy / d : 0) * r);
        }
      }
      k = e;
    }
    P = Q;
  }
  const space = postSpace(w);
  let len = length(P);
  if (len < space * 0.5) return null;
  const posts: WallPlan['posts'] = [];
  let cut = false;
  let closed = strokeCloses(w, P);
  if (closed) {
    P.push(P[0], P[1]);
    len = length(P);
    let n = Math.max(3, Math.round(len / space));
    if (n > avail) (n = avail), (cut = true);
    if (n < 3) return null;
    const raw: [number, number][] = [];
    for (let k = 0; k < n; k++) raw.push(at(P, (len * k) / n));
    let cx = 0, cy = 0;
    for (const [x, y] of raw) (cx += x), (cy += y);
    (cx /= n), (cy /= n);
    // A loop longer than its Shields can hold shrinks round its middle.
    const sc = Math.min(1, (n * space) / len);
    for (const [x, y] of raw) posts.push({ x: clamp(cx + (x - cx) * sc, 4, w.width - 4), y: clamp(cy + (y - cy) * sc, 4, w.height - 4), anchor: 0 });
    // Shrunk onto a nest: too few Shields for a ring that keeps clear of it. They hold an arc of it instead.
    if (sc < 1 && w.nests.some((n) => posts.some((q) => hyp(q.x - n.x, q.y - n.y) < keepOut(w, p, n) - 1))) {
      posts.length = 0;
      closed = false;
    }
  }
  if (!closed) {
    const a = joinAt(w, p, P[0], P[1]);
    const z = P.length - 2;
    const b = joinAt(w, p, P[z], P[z + 1]);
    if (a) (P[0] = a.x), (P[1] = a.y);
    if (b) (P[z] = b.x), (P[z + 1] = b.y);
    len = length(P);
    const m = Math.max(1, Math.ceil(len / space - 1e-9));
    for (let k = 0; k <= m; k++) {
      const [x, y] = at(P, (len * k) / m);
      posts.push({ x, y, anchor: k === 0 && a ? a.anchor : k === m && b ? b.anchor : 0 });
    }
    // Segments in rock take no Shield, so they don't count against the Shields there are.
    if (m > avail && holdOf(w, posts, false).need > avail) {
      // Too long for the Shields: cut round its middle, joins dropped.
      cut = true;
      posts.length = 0;
      const want = avail * space, t0 = (len - want) / 2;
      for (let k = 0; k <= avail; k++) {
        const [x, y] = at(P, t0 + (want * k) / avail);
        posts.push({ x, y, anchor: 0 });
      }
    }
  }
  const { rock, stand, need } = holdOf(w, posts, closed);
  if (!need) return null;
  return { posts, closed, need, cut, rock, stand, cost: need * WALLS.hp * (1 - WALLS.raise) * hpPrice(w) };
}

/** p's Shields among `slots` free to hold a new wall. */
export function wallShields(w: World, slots: readonly number[]): number[] {
  const out: number[] = [];
  for (const s of slots) if (w.kind[s] === Kind.Tank && inArmy(w, s)) out.push(s);
  // A box drag (#534) that caught an old wall's holders and fresh Shields: the
  // fresh ones build, and the old wall keeps its holders. Holders alone move.
  const free = out.filter((s) => !w.wallHold[s]);
  return free.length && free.length < out.length ? free : out;
}

/** Where segment k's Shield stands. */
export function standAt(L: { stand: number[] }, k: number): [number, number] {
  return [L.stand[k * 2], L.stand[k * 2 + 1]];
}

/** Send slot s to stand at (x, y). */
function man(w: World, s: number, x: number, y: number): void {
  w.ox[s] = x;
  w.oy[s] = y;
  w.arrive[s] = 0;
  w.settled[s] = 0;
  w.march[s] = w.thenAr[s] = 0;
  w.via[s] = 0;
}

/**
 * The `wall` command: the nearest of p's selected Shields go to stand in the
 * segments of the wall planned along `pts`, one each. The rest of the
 * selection keeps its orders, and stands by as the wall's spares.
 */
export function wallOrder(w: World, p: number, slots: number[], pts: number[]): 'locked' | 'units' | 'target' | null {
  if (!wallsOn(w)) return 'locked';
  const shields = wallShields(w, slots);
  if (shields.length < WALLS.min) return 'units';
  const plan = planWall(w, p, pts, shields.length);
  if (!plan) return 'target';
  // Greedy nearest match, segment by segment, ties by slot: few holders cross.
  const free = shields.slice().sort((a, b) => a - b);
  const posts: WallPost[] = plan.posts.map((q) => ({ x: q.x, y: q.y, anchor: q.anchor }));
  const m = segCount({ posts, closed: plan.closed });
  const uid: number[] = [];
  for (let k = 0; k < m; k++) {
    if (plan.rock[k]) {
      uid.push(0);
      continue;
    }
    const [x, y] = standAt(plan, k);
    let bi = 0, bd = Infinity;
    for (let j = 0; j < free.length; j++) {
      const d = (w.x[free[j]] - x) ** 2 + (w.y[free[j]] - y) ** 2;
      if (d < bd) (bd = d), (bi = j);
    }
    const s = free.splice(bi, 1)[0];
    uid.push(w.uid[s]);
    man(w, s, x, y);
    w.wallHold[s] = 0;
  }
  // A Shield has one place. Taken off a segment it holds, it brings that segment's hit points and
  // last strike along, and the old segment goes: redrawing a wall with its own holders stacked a
  // fresh copy on it each time, every one held by the same Shields (#534).
  const hp = new Array<number>(m).fill(0), hit = new Array<number>(m).fill(0);
  for (let k = 0; k < m; k++) {
    if (!uid[k]) continue;
    for (const L of w.walls ?? []) {
      const j = L.uid.indexOf(uid[k]);
      if (j < 0) continue;
      L.uid[j] = 0;
      if (L.up[j] !== 1) continue;
      hp[k] = L.hp[j];
      hit[k] = L.hit[j];
      L.hp[j] = L.up[j] = 0;
    }
  }
  const id = (w.wallSeq = (w.wallSeq ?? 0) + 1);
  // The Shields left over stand by: one near a segment whose Shield dies takes its place.
  const spare = free.filter((s) => !w.wallHold[s]).map((s) => w.uid[s]);
  (w.walls ??= []).push({ id, p, posts, closed: plan.closed, hp, up: new Array<number>(m).fill(0), uid, hit, rock: plan.rock, stand: plan.stand, spare });
  let mx = 0, my = 0;
  for (const q of posts) (mx += q.x), (my += q.y);
  pushFx(w, 'wall', mx / posts.length, my / posts.length, p, posts.length, id);
  return null;
}

/** Ticks between looks for idle Shields to man empty segments. */
const REFILL_EVERY = 10;

/** Is Shield s idle: at its order point, not fighting, feeding or queued at a gate? */
function idleShield(w: World, s: number): boolean {
  if (w.kind[s] !== Kind.Tank || !inArmy(w, s) || w.engaged[s] || w.via[s]) return false;
  const dx = w.ox[s] - w.x[s], dy = w.oy[s] - w.y[s];
  return dx * dx + dy * dy <= (w.arrive[s] * 1.8 + 6) ** 2;
}

/**
 * Empty segments of L take a Shield within WALLS.refill, so a wall that loses
 * Shields fills in by itself: the nearest spare of its order first, then,
 * every REFILL_EVERY ticks, the nearest idle Shield of its owner. `taken`
 * holds the uids that already have a place on any wall. Returns how many
 * segments were manned.
 */
function refill(w: World, L: Wall, taken: Set<number>): number {
  if (!L.uid.some((u, k) => !u && !L.rock[k])) return 0;
  // spares that are gone, or stand in a wall somewhere, are spares no longer
  L.spare = L.spare.filter((u) => {
    const s = w.uidToSlot.get(u);
    return s !== undefined && w.alive[s] && w.owner[s] === L.p && w.kind[s] === Kind.Tank && !taken.has(u);
  });
  // candidates: spares (walking or not), then idle Shields on the slower beat
  const cand: number[] = [];
  for (const u of L.spare) {
    const s = w.uidToSlot.get(u)!;
    if (inArmy(w, s)) cand.push(s);
  }
  const spares = cand.length;
  if ((w.tick + L.id) % REFILL_EVERY === 0) {
    for (let s = 0; s < w.n; s++) {
      if (!w.alive[s] || w.owner[s] !== L.p || taken.has(w.uid[s]) || !idleShield(w, s) || L.spare.includes(w.uid[s])) continue;
      cand.push(s);
    }
  }
  if (!cand.length) return 0;
  let manned = 0;
  const r2 = WALLS.refill * WALLS.refill;
  for (let k = 0; k < L.uid.length; k++) {
    if (L.uid[k] || L.rock[k]) continue;
    const [x, y] = standAt(L, k);
    // a spare before any other Shield, then the nearest; ties by the list's order (slot order within each part)
    let bi = -1, bd = r2, bs = false;
    for (let j = 0; j < cand.length; j++) {
      const s = cand[j];
      if (s < 0) continue;
      const d = (w.x[s] - x) ** 2 + (w.y[s] - y) ** 2;
      if (d > r2) continue;
      const sp = j < spares;
      if (bi < 0 || (sp && !bs) || (sp === bs && d < bd)) (bi = j), (bd = d), (bs = sp);
    }
    if (bi < 0) continue;
    const s = cand[bi];
    cand[bi] = -1;
    L.uid[k] = w.uid[s];
    man(w, s, x, y);
    taken.add(w.uid[s]);
    const at = L.spare.indexOf(w.uid[s]);
    if (at >= 0) L.spare.splice(at, 1);
    manned++;
  }
  return manned;
}

/** Where uid u's entry starts in the worn list, or -1. */
function wornAt(o: number[], u: number): number {
  for (let k = 0; k < o.length; k += 3) if (o[k] === u) return k;
  return -1;
}

/** Shield u left a standing segment with `hp` left, last struck at tick `hit`. */
function wear(w: World, u: number, hp: number, hit: number): void {
  const o = (w.worn ??= []), at = wornAt(o, u);
  if (at >= 0) o.splice(at, 3);
  o.push(u, hp, hit);
}

/** Is the Shield with uid `u` standing in its place in a wall this step? */
function held(w: World, u: number): boolean {
  if (!u) return false;
  const s = w.uidToSlot.get(u);
  return s !== undefined && w.wallHold[s] !== 0;
}

/**
 * Each step, before combat: drop Shields that left or died, mark those in
 * place, fill empty segments, raise and build segments, drop those whose Shield left, rebuild the
 * live segments, and count sheltered nests.
 */
export function updateWalls(w: World): void {
  const hold = w.wallHeld, segs = w.wallSegs;
  for (const s of hold) w.wallHold[s] = 0;
  hold.length = 0;
  segs.length = 0;
  w.wallShots.length = 0;
  const walls = w.walls;
  if (!walls) return;
  if (w.guards) w.wallGuard.fill(0, 0, w.n);
  // the dead carry no wear
  const worn = w.worn;
  if (worn) for (let k = worn.length - 3; k >= 0; k -= 3) if (w.uidToSlot.get(worn[k]) === undefined) worn.splice(k, 3);
  /** Shields still assigned, per wall */
  const lives: number[] = [];
  /** uids with a place on some wall, so no wall takes another's Shield */
  const taken = new Set<number>();
  for (const L of walls) for (const u of L.uid) if (u) taken.add(u);
  // A player with no nest left is out of the fight for ground, and its walls
  // fall at once: its last Shields held a ring nobody could gain by breaking,
  // and they kept it from being eliminated (#534). The Shields go free.
  const out: number[] = [];
  for (let p = 0; p < w.factions.length; p++) out.push(w.factions[p].active && !w.factions[p].eliminated ? 1 : 0);
  const owns = out.map(() => 0);
  for (const n of w.nests) if (n.owner >= 0 && n.owner < owns.length) owns[n.owner] = 1;
  for (let p = 0; p < out.length; p++) out[p] = out[p] && owns[p] ? 0 : 1;
  for (const L of walls) {
    const gone = out[L.p] === 1;
    let live = 0;
    for (let k = 0; k < L.uid.length; k++) {
      if (!L.uid[k]) continue;
      const s = w.uidToSlot.get(L.uid[k]);
      const [x, y] = standAt(L, k);
      if (gone || s === undefined || !w.alive[s] || w.owner[s] !== L.p || !inArmy(w, s) || w.ox[s] !== x || w.oy[s] !== y) {
        // A Shield that walks off a standing segment takes its wear along (below).
        if (!gone && s !== undefined && w.alive[s] && L.up[k] === 1) wear(w, L.uid[k], L.hp[k], L.hit[k]);
        L.uid[k] = 0;
        continue;
      }
      live++;
      // near enough: a crowd can keep a Shield a few px off its spot, and it roots where it is
      if ((w.x[s] - x) ** 2 + (w.y[s] - y) ** 2 < 100) {
        w.wallHold[s] = 1;
        hold.push(s);
      }
    }
    if (!gone) live += refill(w, L, taken);
    lives.push(live);
  }
  let keep = 0;
  const price = hpPrice(w);
  for (let wi = 0; wi < lives.length; wi++) {
    const L = walls[wi];
    const f = w.factions[L.p];
    const gone = out[L.p] === 1;
    const n = L.posts.length, max = WALLS.hp;
    let standing = 0;
    for (let k = 0; k < L.hp.length; k++) {
      if (L.rock[k]) continue;
      const a = L.posts[k], b = L.posts[(k + 1) % n];
      const manned = !gone && held(w, L.uid[k]);
      if (manned && !L.up[k]) {
        // Its Shield is in place: it stands, at WALLS.raise of its hit points
        // and for no energy. The wall you see is a wall that blocks (#534).
        // (one whose Shield came from another segment keeps what that had left: wallOrder)
        L.up[k] = 1;
        if (L.hp[k] <= 0) {
          L.hp[k] = max * WALLS.raise;
          // No free repair by lifting a worn wall and drawing it again (#534): a Shield that left a
          // segment below the free start raises its next one from what that had, last strike and all.
          const o = w.worn, at = o ? wornAt(o, L.uid[k]) : -1;
          if (at >= 0) {
            L.hp[k] = Math.max(1, Math.min(L.hp[k], o![at + 1]));
            L.hit[k] = o![at + 2];
            o!.splice(at, 3);
          }
        }
        pushFx(w, 'wallUp', (a.x + b.x) / 2, (a.y + b.y) / 2, L.p, k, L.id);
      } else if (manned && L.hp[k] > 0 && L.hp[k] < max && (!L.hit[k] || w.tick - L.hit[k] >= WALLS.calm * TICK_HZ)) {
        // then the Shield builds it up, paying energy: not under fire, or repair
        // out-heals any attack short of a blob and a siege never ends (#534)
        let add = Math.min(max - L.hp[k], WALLS.build * DT);
        if (price > 0) {
          add = Math.min(add, f.energy / price);
          f.energy -= add * price;
        }
        L.hp[k] += add;
      } else if (!manned && L.hp[k] > 0 && (L.up[k] === 1 || !L.uid[k])) {
        // Its Shield left: it falls at once. A wall that stood on for a while let the same
        // Shields hold two walls, the old one and the one they went to raise (#534).
        L.hp[k] = L.up[k] = 0;
      }
      if (L.up[k] === 1 && L.hp[k] <= 0) breakSeg(w, L, k, -1);
      if (L.hp[k] > 0) standing++;
    }
    if (!lives[wi] && !standing) continue;
    walls[keep++] = L;
  }
  walls.length = keep;
  // The Shield of a standing segment is part of the wall (wallHold 2): it
  // can't be struck, and doesn't fight, until the segment goes.
  for (const L of walls) {
    for (let k = 0; k < L.hp.length; k++) {
      if (!stands(L, k) || !L.uid[k]) continue;
      const s = w.uidToSlot.get(L.uid[k]);
      if (s !== undefined && w.wallHold[s]) w.wallHold[s] = 2;
    }
  }
  walls.forEach((L, wi) => pushSegs(w, L, wi));
  fileWalls(w);
  updateGuards(w);
  wallRoutesStale(w);
  if (WALLS.shelter.gain > 0 || WALLS.shelter.energy > 0) shelter(w);
}

/**
 * Segment k of L is broken (by faction `by`, or -1 when it wore away), and
 * its Shield dies with it. A new Shield in its place raises it again.
 */
function breakSeg(w: World, L: Wall, k: number, by: number): void {
  const [x, y] = standAt(L, k);
  L.up[k] = 0;
  L.hp[k] = 0;
  pushFx(w, 'wallBreak', x, y, L.p, k, L.id);
  const s = L.uid[k] ? w.uidToSlot.get(L.uid[k]) : undefined;
  // only a Shield in place: one still walking there takes the segment over
  if (s === undefined || !w.wallHold[s]) return;
  L.uid[k] = 0;
  w.wallHold[s] = 1;
  w.dmg[s] += 1e9;
  if (by >= 0) w.lastHit[s] = by;
}

/** A segment of L stands (blocks): raised and not yet broken. */
const stands = (L: Wall, k: number): boolean => L.up[k] === 1 && L.hp[k] > 0;

/** Push L's standing segments, each with the ends of its run and whether those ends can be walked round. */
function pushSegs(w: World, L: Wall, wi: number): void {
  const segs = w.wallSegs, n = L.posts.length, m = L.hp.length;
  let all = true;
  for (let k = 0; k < m; k++) if (!stands(L, k) && !L.rock[k]) all = false;
  for (let k = 0; k < m; k++) {
    if (!stands(L, k)) continue;
    // Walk back and forward along standing segments to the run's ends.
    let s = k, e = k;
    if (!(L.closed && all)) {
      while ((L.closed || s > 0) && stands(L, (s - 1 + m) % m) && (s - 1 + m) % m !== k) s = (s - 1 + m) % m;
      while ((L.closed || e < m - 1) && stands(L, (e + 1) % m) && (e + 1) % m !== k) e = (e + 1) % m;
    }
    const a = L.posts[k], b = L.posts[(k + 1) % n];
    const ra = L.posts[s], rb = L.posts[(e + 1) % n];
    const ring = L.closed && all;
    segs.push(a.x, a.y, b.x, b.y, L.p, wi, k, ra.x, ra.y, !ring && !ra.anchor ? 1 : 0, rb.x, rb.y, !ring && !rb.anchor ? 1 : 0);
  }
}

/** Cell size of the enclosure grid, px: half a post spacing, so a segment always crosses some cell edge. */
const CELL = 15;

/** Do segments p1-p2 and p3-p4 touch or cross? Inclusive, so a step through a join counts as blocked. */
function crosses(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number): boolean {
  const d1 = (x4 - x3) * (y1 - y3) - (y4 - y3) * (x1 - x3), d2 = (x4 - x3) * (y2 - y3) - (y4 - y3) * (x2 - x3);
  const d3 = (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1), d4 = (x2 - x1) * (y4 - y1) - (y2 - y1) * (x4 - x1);
  if (d1 * d2 < 0 && d3 * d4 < 0) return true;
  const on = (ax: number, ay: number, bx: number, by: number, px: number, py: number): boolean =>
    px >= Math.min(ax, bx) && px <= Math.max(ax, bx) && py >= Math.min(ay, by) && py <= Math.max(ay, by);
  return (d1 === 0 && on(x3, y3, x4, y4, x1, y1)) || (d2 === 0 && on(x3, y3, x4, y4, x2, y2)) || (d3 === 0 && on(x1, y1, x2, y2, x3, y3)) || (d4 === 0 && on(x1, y1, x2, y2, x4, y4));
}

/**
 * Enclosures, derived from the standing segments alone: per owner, which nests
 * (by id) its walls enclose. Kept per world and owner with the segments it was
 * built from, so it is rebuilt only when one of that owner's segments rises or
 * falls: with eight players walling, some segment changes in one tick of eight,
 * and each change used to redo all eight (#456). A restored world rebuilds the
 * same answer.
 */
const ENCLOSED = new WeakMap<World, Map<number, { sig: string; nests: Uint8Array }>>();

/**
 * Which nests p's standing walls enclose: a flood from each nest over a grid,
 * stopped by p's segments, rock and the map's edge. A nest is enclosed when
 * the flood stays within WALLS.shelter.area and met a wall of p's. So joined
 * strokes, and walls joined to rock or the edge, make one enclosure.
 */
function enclosedBy(w: World, p: number): Uint8Array {
  const out = new Uint8Array(w.nests.length);
  const cols = Math.ceil(w.width / CELL), rows = Math.ceil(w.height / CELL);
  // Cell edges a standing segment of p's crosses: bit 1 to the right, bit 2 down.
  const edge = new Uint8Array(cols * rows);
  let any = false;
  for (const L of w.walls!) {
    if (L.p !== p) continue;
    const n = L.posts.length;
    for (let k = 0; k < L.hp.length; k++) {
      if (!stands(L, k)) continue;
      any = true;
      const a = L.posts[k], b = L.posts[(k + 1) % n];
      let ax = a.x, ay = a.y, bx = b.x, by = b.y;
      // An end pinned to rock or the edge sits only just inside it: reach a
      // cell and a half further, so no step slips between the wall and the rock.
      const l = hyp(bx - ax, by - ay) || 1, ex = ((bx - ax) / l) * CELL * 1.5, ey = ((by - ay) / l) * CELL * 1.5;
      if (a.anchor === 1) (ax -= ex), (ay -= ey);
      if (b.anchor === 1) (bx += ex), (by += ey);
      const c0 = Math.max(0, Math.floor(Math.min(ax, bx) / CELL) - 1), c1 = Math.min(cols - 1, Math.floor(Math.max(ax, bx) / CELL) + 1);
      const r0 = Math.max(0, Math.floor(Math.min(ay, by) / CELL) - 1), r1 = Math.min(rows - 1, Math.floor(Math.max(ay, by) / CELL) + 1);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const x = (c + 0.5) * CELL, y = (r + 0.5) * CELL;
          if (crosses(x, y, x + CELL, y, ax, ay, bx, by)) edge[r * cols + c] |= 1;
          if (crosses(x, y, x, y + CELL, ax, ay, bx, by)) edge[r * cols + c] |= 2;
        }
      }
    }
  }
  if (!any) return out;
  const tr = w.terrain;
  // an env override replaces WALLS.shelter whole, so `area` may be missing
  const max = Math.floor((WALLS.shelter.area || 500000) / (CELL * CELL));
  // 0 unseen, 1 open (part of a region past the area), 2 enclosed, 3 in this flood
  const mark = new Uint8Array(cols * rows);
  const queue: number[] = [];
  for (const nest of w.nests) {
    const start = clamp(Math.floor(nest.y / CELL), 0, rows - 1) * cols + clamp(Math.floor(nest.x / CELL), 0, cols - 1);
    if (mark[start] === 1 || mark[start] === 2) {
      out[nest.id] = mark[start] === 2 ? 1 : 0;
      continue;
    }
    queue.length = 0;
    queue.push(start);
    mark[start] = 3;
    let open = false, walled = false;
    for (let q = 0; q < queue.length && !open; q++) {
      const cell = queue[q], c = cell % cols, r = (cell - c) / cols;
      for (let d = 0; d < 4; d++) {
        const nc = d === 0 ? c + 1 : d === 1 ? c - 1 : c, nr = d === 2 ? r + 1 : d === 3 ? r - 1 : r;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const to = nr * cols + nc;
        if (d === 0 ? edge[cell] & 1 : d === 1 ? edge[to] & 1 : d === 2 ? edge[cell] & 2 : edge[to] & 2) {
          walled = true;
          continue;
        }
        if (mark[to] === 3) continue;
        if (mark[to] === 1) {
          open = true;
          break;
        }
        if (tr.hasWalls && tr.solid((nc + 0.5) * CELL, (nr + 0.5) * CELL)) continue;
        mark[to] = 3;
        queue.push(to);
      }
      if (queue.length > max) open = true;
    }
    const res = !open && walled ? 2 : 1;
    for (const cell of queue) mark[cell] = res;
    out[nest.id] = res === 2 ? 1 : 0;
  }
  return out;
}

/** Ticks each nest has been sheltered, by nest id; a breach starts it over. */
function shelter(w: World): void {
  const sh = (w.shelter ??= new Array<number>(w.nests.length).fill(0));
  // Which segments of each owner stand: its enclosures follow from these alone.
  const sigs: string[] = [];
  for (const L of w.walls!) {
    let sig = `${sigs[L.p] ?? ''}${L.id}:`;
    for (let k = 0; k < L.hp.length; k++) sig += stands(L, k) ? '1' : '0';
    sigs[L.p] = `${sig};`;
  }
  let by = ENCLOSED.get(w);
  if (!by) ENCLOSED.set(w, (by = new Map()));
  for (const nest of w.nests) {
    let ok = false;
    if (nest.owner >= 0 && nest.owner < NEUTRAL) {
      const sig = sigs[nest.owner] ?? '';
      let e = by.get(nest.owner);
      if (e?.sig !== sig) by.set(nest.owner, (e = { sig, nests: enclosedBy(w, nest.owner) }));
      ok = e.nests[nest.id] === 1;
    }
    sh[nest.id] = ok ? sh[nest.id] + 1 : 0;
    if (ok && WALLS.shelter.energy > 0) {
      const f = w.factions[nest.owner];
      f.energy = Math.min(ENERGY.max, f.energy + WALLS.shelter.energy * shelterRamp(w, nest) * DT);
    }
  }
}

/** How far nest n's shelter has built up, 0 to 1. */
export function shelterRamp(w: World, n: Nest): number {
  const t = w.shelter?.[n.id] ?? 0;
  return t <= 0 ? 0 : Math.min(1, t / Math.max(1, WALLS.shelter.ramp * TICK_HZ));
}

/** Spawn multiplier from shelter (1 without it). */
export function shelterMult(w: World, n: Nest): number {
  return w.shelter ? 1 + WALLS.shelter.gain * shelterRamp(w, n) : 1;
}


/**
 * Movement: keep unit i (moving from x0,y0 to x1,y1) on its side of every
 * hostile segment. The corrected point goes in out[0..1]; out[2] is 1 when a
 * segment stopped it. A blocked unit that isn't fighting walks toward an
 * open end of the wall within WALLS.detour; farther from one it is marked
 * (wallHit) to break through.
 */
export function wallBlock(w: World, i: number, x0: number, y0: number, x1: number, y1: number, out: number[]): void {
  out[0] = x1;
  out[1] = y1;
  out[2] = 0;
  const segs = w.wallSegs;
  const me = w.owner[i];
  const st = UNIT_STATS[w.kind[i]];
  const th = WALLS.thick * sizeOf(w, 'wall') + st.size * 0.5;
  let hit = 0;
  // Only the segments near it (#456), until one moves it: from there on, every later one.
  const near = wallsAtStep(w, x0, y0, x1, y1), end = segs.length;
  for (let q = 0, k = near ? near[0] ?? end : 0; k < end; k = near && !out[2] ? near[++q] ?? end : k + SEG) {
    if (!isFoe(w, me, segs[k + 4])) continue;
    const ax = segs[k], ay = segs[k + 1], bx = segs[k + 2], by = segs[k + 3];
    const lo = Math.min(ax, bx) - th - 2, hi = Math.max(ax, bx) + th + 2;
    if ((x0 < lo && out[0] < lo) || (x0 > hi && out[0] > hi)) continue;
    const loy = Math.min(ay, by) - th - 2, hiy = Math.max(ay, by) + th + 2;
    if ((y0 < loy && out[1] < loy) || (y0 > hiy && out[1] > hiy)) continue;
    const ux0 = bx - ax, uy0 = by - ay;
    const L = hyp(ux0, uy0);
    if (L < 1e-6) continue;
    const ux = ux0 / L, uy = uy0 / L, nx = -uy, ny = ux;
    const s0 = (x0 - ax) * nx + (y0 - ay) * ny;
    const px = out[0] - ax, py = out[1] - ay;
    const s1 = px * nx + py * ny, t1 = px * ux + py * uy;
    if (t1 < -th || t1 > L + th) continue;
    if (Math.abs(s1) >= th && s0 * s1 > 0) continue;
    const side = s0 > 0 || (s0 === 0 && s1 >= 0) ? 1 : -1;
    let t = t1;
    // The nearer open end of this run, along the segment's line.
    let best = Infinity, dir = 0;
    for (let e = 0; e < 2; e++) {
      if (!segs[k + 9 + e * 3]) continue;
      const te = (segs[k + 7 + e * 3] - ax) * ux + (segs[k + 8 + e * 3] - ay) * uy;
      const d = Math.abs(te - t1);
      // Which way the end lies from the segment's middle, not from the unit: a unit just past
      // the end, on the segment's cap, keeps going round it. Measured from the unit it turned
      // back at the corner and stuck there, in the mouth of a gap (#534).
      if (d < best) (best = d), (dir = te > L / 2 ? 1 : -1);
    }
    // A unit that is fighting stays put; one that isn't walks round a near end.
    if (best > WALLS.detour) hit = 1;
    else if (!w.engaged[i]) t += dir * st.speed * moveOf(w) * DT;
    out[0] = ax + ux * t + nx * side * th;
    out[1] = ay + uy * t + ny * side * th;
    out[2] = 1;
  }
  w.wallHit[i] = hit;
}

/**
 * Combat: unit i strikes an enemy wall that is in its way to (tx, ty), its
 * target or its order point: the first hostile segment the line there crosses,
 * if that is in reach. A unit a wall stopped last step (wallHit) strikes the
 * nearest segment in reach even off that line. 1 if it struck one, 0 if not;
 * 2 when a wall stands between it and its target and it is only passing
 * (see below): the caller drops the target.
 * `march`: (tx, ty) is its order point, not a target.
 */
export function hitWall(w: World, i: number, tx: number, ty: number, march = false): number {
  const segs = w.wallSegs;
  const me = w.owner[i];
  const st = UNIT_STATS[w.kind[i]];
  const reach = st.range * rangeOf(w, w.kind[i]) + st.size * 0.5 + WALLS.thick + 2;
  const x = w.x[i], y = w.y[i];
  const rx = tx - x, ry = ty - y, len = hyp(rx, ry);
  const near = len > 0 ? Math.min(1, reach / len) : 0;
  let best = -1, bu = near, px = 0, py = 0, between = false;
  // the first crossing on the way, within reach; the last in the list of two as near
  // (whether one lies past its reach only matters with a target: `between`)
  const far = march ? near : 1, way = len > 0 ? wallsInBox(w, x, y, x + rx * far, y + ry * far) : [];
  for (let q = 0; q < way.length; q++) {
    const k = way[q];
    if (!isFoe(w, me, segs[k + 4])) continue;
    const ax = segs[k], ay = segs[k + 1], sx = segs[k + 2] - ax, sy = segs[k + 3] - ay;
    const den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-9) continue;
    const u = ((ax - x) * sy - (ay - y) * sx) / den, v = ((ax - x) * ry - (ay - y) * rx) / den;
    if (u < 0 || u > 1 || v < 0 || v > 1) continue;
    between = true;
    if (u < bu || (u === bu && k > best)) (bu = u), (best = k), (px = x + rx * u), (py = y + ry * u);
  }
  // A unit on its way somewhere else doesn't pick a fight with a wall over a
  // target behind it: bots' squads and defenders heading home wore walls down
  // in passing (#534). It fights a wall its own route crosses, or one it stands by.
  if (!march && between && !w.wallHit[i]) {
    const ox = w.ox[i], oy = w.oy[i];
    if ((ox - x) ** 2 + (oy - y) ** 2 > (w.arrive[i] + PASS) ** 2 && firstWall(w, me, x, y, ox, oy) < 0) return 2;
  }
  // On the march the route decides: a wall it leads round is left alone.
  if (march && best >= 0 && firstWall(w, me, x, y, tx, ty) < 0) best = -1;
  if (best < 0 && w.wallHit[i]) {
    let bd = reach * reach;
    // the first in the list of two as near
    const by = wallsInBox(w, x - reach, y - reach, x + reach, y + reach);
    for (let q = 0; q < by.length; q++) {
      const k = by[q];
      if (!isFoe(w, me, segs[k + 4])) continue;
      const ax = segs[k], ay = segs[k + 1], dx = segs[k + 2] - ax, dy = segs[k + 3] - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1) : 0;
      const qx = ax + dx * t, qy = ay + dy * t;
      const d = (qx - x) ** 2 + (qy - y) ** 2;
      if (d < bd || (d === bd && k < best)) (bd = d), (best = k), (px = qx), (py = qy);
    }
  }
  if (best < 0) return 0;
  w.wallShots.push(i, px, py);
  const L = w.walls![segs[best + 5]], seg = segs[best + 6];
  // its damage a second, as against a unit: its kind's, its faction's mods, Surge
  const dps = st.dps * w.factions[me].mods.kind[w.kind[i]].dps * (w.surge[i] > w.tick ? POWER.surgeDmg : 1);
  const hit = dps * (WALLS.vs[w.kind[i]] ?? 1) * DT * fightOf(w);
  L.hit[seg] = w.tick;
  L.hp[seg] = Math.max(0, L.hp[seg] - hit);
  if (L.hp[seg] <= 0 && L.up[seg] === 1) breakSeg(w, L, seg, me);
  return 1;
}

/**
 * A power's blast (#534): every standing segment hostile to `by` within r of (x, y) takes
 * dmg * WALLS.power, less `fall` of it at the rim. Segments were immune to powers, and their
 * Shields soaked a Barrage's budget.
 */
export function blastWalls(w: World, by: number, x: number, y: number, r: number, dmg: number, fall: number): void {
  for (const L of w.walls ?? []) {
    if (!isFoe(w, by, L.p)) continue;
    const n = L.posts.length;
    for (let k = 0; k < L.hp.length; k++) {
      if (!stands(L, k)) continue;
      const a = L.posts[k], b = L.posts[(k + 1) % n];
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? clamp(((x - a.x) * dx + (y - a.y) * dy) / l2, 0, 1) : 0;
      const d = hyp(a.x + dx * t - x, a.y + dy * t - y);
      if (d > r) continue;
      L.hit[k] = w.tick;
      L.hp[k] = Math.max(0, L.hp[k] - dmg * WALLS.power * (1 - (fall * d) / r));
      if (L.hp[k] <= 0) breakSeg(w, L, k, by);
    }
  }
}

/**
 * The `guard` order: p's units in `slots` (not wall holders) take posts in rows behind the
 * wall of p's nearest (x, y), spread along it, Spears in front. The first two rows are guards;
 * any more units line up behind them, under an ordinary move. Behind is the inside of a
 * ring, else the side p's nearest nest is on.
 */
export function guardOrder(w: World, p: number, slots: number[], x: number, y: number): 'locked' | 'units' | 'target' | null {
  if (!wallsOn(w)) return 'locked';
  const units = slots.filter((s) => inArmy(w, s) && !w.wallHold[s]);
  if (!units.length) return 'units';
  let cx = 0, cy = 0;
  for (const s of units) (cx += w.x[s]), (cy += w.y[s]);
  (cx /= units.length), (cy /= units.length);
  // the wall with the stand point nearest (x, y); ties go to the older wall
  let wall: Wall | null = null, bd = Infinity;
  for (const L of w.walls ?? []) {
    if (L.p !== p) continue;
    for (let k = 0; k < L.hp.length; k++) {
      if (L.rock[k]) continue;
      const d = (L.stand[k * 2] - x) ** 2 + (L.stand[k * 2 + 1] - y) ** 2;
      if (d < bd) (bd = d), (wall = L);
    }
  }
  if (!wall) return 'target';
  const L = wall, n = L.posts.length;
  let rx = 0, ry = 0;
  for (const q of L.posts) (rx += q.x), (ry += q.y);
  (rx /= n), (ry /= n);
  if (!L.closed) {
    let nd = Infinity, at: Nest | null = null;
    for (const nest of w.nests) {
      const d = (nest.x - rx) ** 2 + (nest.y - ry) ** 2;
      if (nest.owner === p && d < nd) (nd = d), (at = nest);
    }
    if (at) (rx = at.x), (ry = at.y);
    else (rx = cx), (ry = cy);
  }
  // the segments to stand behind: ax, ay, unit dir, inward normal, length
  const segs: number[] = [];
  let len = 0;
  for (let k = 0; k < L.hp.length; k++) {
    if (L.rock[k]) continue;
    const a = L.posts[k], b = L.posts[(k + 1) % n];
    const l = hyp(b.x - a.x, b.y - a.y);
    if (l < 1e-6) continue;
    const ux = (b.x - a.x) / l, uy = (b.y - a.y) / l;
    const side = (rx - (a.x + b.x) / 2) * -uy + (ry - (a.y + b.y) / 2) * ux >= 0 ? 1 : -1;
    segs.push(a.x, a.y, ux, uy, -uy * side, ux * side, l);
    len += l;
  }
  if (!segs.length) return 'target';
  const G = WALLS.guard, k0 = sizeOf(w, 'wall');
  const perRow = Math.max(1, Math.floor(len / (G.gap * k0)));
  // Spears in front: they reach farthest past the wall. Then the rest, by slot.
  const spear = (s: number): number => (w.kind[s] === Kind.Lancer ? 0 : 1);
  const free = units.slice().sort((a, b) => spear(a) - spear(b) || a - b);
  const list = (w.guards ??= []);
  for (let row = 0; free.length; row++) {
    const mine = free.splice(0, perRow);
    const count = mine.length, back = (G.back + row * G.row) * k0;
    for (let j = 0; j < count; j++) {
      let t = (len * (j + 0.5)) / count, k = 0;
      while (k + 7 < segs.length && t > segs[k + 6]) (t -= segs[k + 6]), (k += 7);
      const x = clamp(segs[k] + segs[k + 2] * t + segs[k + 4] * back, 4, w.width - 4);
      const y = clamp(segs[k + 1] + segs[k + 3] * t + segs[k + 5] * back, 4, w.height - 4);
      // the nearest of this row's units takes the post, so few cross
      let bi = 0, nd = Infinity;
      for (let i = 0; i < mine.length; i++) {
        const d = (w.x[mine[i]] - x) ** 2 + (w.y[mine[i]] - y) ** 2;
        if (d < nd) (nd = d), (bi = i);
      }
      const s = mine.splice(bi, 1)[0];
      man(w, s, x, y);
      for (let i = 0; i < list.length; i += GUARD) if (list[i] === w.uid[s]) list.splice(i, GUARD), (i -= GUARD);
      // Only the first two rows are guards. The rest line up behind them as ordinary units: they
      // couldn't reach past the wall from there, and stay free to chase or take another order.
      if (row < 2) list.push(w.uid[s], x, y, L.id, row);
    }
  }
  return null;
}

/** numbers per guard in World.guards: uid, post x, post y, wall id, row (0: at the wall) */
const GUARD = 5;

/** a guard this near its post is in place */
const POSTED = 14;

/** Each step: drop guards that got another order, died or lost their wall, and mark those in place (wallGuard: 1 + its row). */
function updateGuards(w: World): void {
  const g = w.guards;
  if (!g?.length) return;
  const ids = new Set<number>();
  for (const L of w.walls!) ids.add(L.id);
  let keep = 0;
  for (let k = 0; k < g.length; k += GUARD) {
    const s = w.uidToSlot.get(g[k]);
    if (s === undefined || !w.alive[s] || !inArmy(w, s) || w.wallHold[s] || w.ox[s] !== g[k + 1] || w.oy[s] !== g[k + 2] || !ids.has(g[k + 3])) continue;
    if ((w.x[s] - g[k + 1]) ** 2 + (w.y[s] - g[k + 2]) ** 2 < POSTED * POSTED) w.wallGuard[s] = 1 + g[k + 4];
    for (let j = 0; j < GUARD; j++) g[keep++] = g[k + j];
  }
  g.length = keep;
}

/** Blink with WALLS.blink 'stop': a jump from (x0,y0) to (x1,y1) ends WALLS.blinkBack short of the first hostile standing segment it crosses. */
export function blinkStop(w: World, i: number, x0: number, y0: number, x1: number, y1: number, out: number[]): void {
  out[0] = x1;
  out[1] = y1;
  if (!w.walls?.length || WALLS.blink !== 'stop') return;
  const me = w.owner[i];
  let best = 1;
  for (const L of w.walls) {
    if (!isFoe(w, me, L.p)) continue;
    const n = L.posts.length;
    for (let k = 0; k < L.hp.length; k++) {
      if (!stands(L, k)) continue;
      const a = L.posts[k], b = L.posts[(k + 1) % n];
      const rx = x1 - x0, ry = y1 - y0, sx = b.x - a.x, sy = b.y - a.y;
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-9) continue;
      const u = ((a.x - x0) * sy - (a.y - y0) * sx) / den, v = ((a.x - x0) * ry - (a.y - y0) * rx) / den;
      // a jump that skims past a wall's end within the buffer stops too
      const slack = WALLS.blinkBack / (hyp(sx, sy) || 1);
      if (u >= 0 && u <= 1 && v >= -slack && v <= 1 + slack && u < best) best = u;
    }
  }
  if (best >= 1) return;
  const d = hyp(x1 - x0, y1 - y0) || 1;
  const th = WALLS.thick * sizeOf(w, 'wall') + UNIT_STATS[w.kind[i]].size * 0.5 + 1 + WALLS.blinkBack;
  const back = Math.max(0, best - th / d);
  out[0] = x0 + (x1 - x0) * back;
  out[1] = y0 + (y1 - y0) * back;
}

/** A move's units: an order that mixes holders with other dots leaves the holders in place. */
export function keepHolders(w: World, slots: number[]): number[] {
  if (!w.walls?.length) return slots;
  let any = false, all = true;
  for (const s of slots) {
    if (w.wallHold[s]) any = true;
    else all = false;
  }
  return any && !all ? slots.filter((s) => !w.wallHold[s]) : slots;
}

/** Count of p's holders in place (probes, bots). */
export function holdersOf(w: World, p: number): number {
  let c = 0;
  for (const s of w.wallHeld) if (w.owner[s] === p) c++;
  return c;
}

/** The walls' and guards' part of the state hash (hash.ts). */
function mixWalls(w: World, mix: (v: number) => void): void {
  for (const L of w.walls!) {
    mix(L.id);
    for (const u of L.uid) mix(u);
    for (const hp of L.hp) mix(Math.round(hp * 64));
    for (const up of L.up) mix(up);
    for (const t of L.hit) mix(t);
    for (const u of L.spare) mix(u);
  }
  if (w.guards) for (const v of w.guards) mix(Math.round(v * 64));
  if (w.worn) for (const v of w.worn) mix(Math.round(v * 64));
}

registerWalls({ updateWalls, mix: mixWalls, wallOrder, guardOrder, blast: blastWalls, wallBlock, hitWall, blinkStop, keepHolders, shelterMult, steer: wallSteer, walkDist: wallWalkDist });
