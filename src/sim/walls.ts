// Drawn walls (#534), from the #456 "lines" prototype. Shields drawn along a
// stroke stand on its posts. A segment stands as soon as both its ends are set
// (a holder in place, or a join), at WALLS.raise of its hit points; its holders
// then build it up, paying energy (WALLS.build, WALLS.energy). A standing
// segment blocks enemies; allies walk through. It has its own
// hit points, so a wall is stronger than the same Shields standing alone: a
// dead holder doesn't open a gap until the segment itself is broken, and a
// segment with no holder at either end decays.
//
// Joins: a stroke's end within WALLS.snap of your own wall, rock or the map's
// edge is pinned there and needs no Shield, so walls chain into each other and
// into terrain. A stroke that ends near its start is a ring.
//
// Holders: a holder in place is rooted. At an end of a standing segment it is
// part of the wall: enemies can't strike it, they strike the segment, and it
// doesn't fight. When a segment breaks, the Shield that held it up dies with
// it; a new Shield on that post raises it again. A move that mixes holders
// with other dots leaves the holders in place (box drags catch them); a move
// of holders alone lifts them.
// A post whose holder died is taken by a Shield nearby (WALLS.refill): a spare
// of the same order first, then any idle Shield of the owner's.
//
// Breaking: enemies stopped at a wall walk round an open end within
// WALLS.detour; farther from one, or at a closed ring, they hit the segment
// (WALLS.vs: Spears hit hardest). Blink lands short of an enemy wall.
//
// Shelter (the entrenched economy): a nest enclosed by its owner's standing
// walls spawns faster (WALLS.shelter). Joined walls, rock and the map's edge
// all count toward the one enclosure.
//
// All of it runs only with Rules.walls on; with it off nothing here is reached
// and no state is created, so such matches hash as before.
import { DT, ENERGY, Kind, NEUTRAL, TICK_HZ, UNIT_STATS, WALLS } from './constants';
import { clamp } from './mathx';
import { inArmy, pushFx, type Nest, type World } from './world';
import { PLAYTEST } from './playtest';

/** A wall post: held by a Shield (`anchor` 0), or pinned to rock or the map's edge (1) or to another wall of yours (2). */
export interface WallPost {
  x: number;
  y: number;
  /** the holder's uid; 0 for an anchor, or once the holder has left or died */
  uid: number;
  anchor: number;
}

export interface Wall {
  id: number;
  p: number;
  posts: WallPost[];
  /** a ring: a last segment joins the last post to the first */
  closed: boolean;
  /**
   * per segment (k joins post k to k+1, wrapping on a ring): hit points, and
   * whether it stands (1: it blocks) or not (0: not yet up, or broken)
   */
  hp: number[];
  up: number[];
  /** uids of the order's spare Shields: one near an empty post takes it (WALLS.refill) */
  spare: number[];
}

/** A planned wall: its posts (holders not yet chosen) and how many Shields it takes. */
export interface WallPlan {
  posts: { x: number; y: number; anchor: number }[];
  closed: boolean;
  /** Shields it takes: posts that aren't anchors */
  need: number;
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
export const SEG = 13;

const hyp = (x: number, y: number): number => Math.sqrt(x * x + y * y);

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

/** Where a stroke's end at (x, y) joins: your wall (anchor 2), rock or the edge (1), or nothing (null). */
export function joinAt(w: World, p: number, x: number, y: number): { x: number; y: number; anchor: number } | null {
  const own = nearOwnWall(w, p, x, y, WALLS.snap);
  if (own) return { x: own[0], y: own[1], anchor: 2 };
  const rock = nearRock(w, x, y, WALLS.snap);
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
export function strokeCloses(P: number[]): boolean {
  const len = length(P);
  return P.length >= 6 && len > WALLS.space * 3 && hyp(P[0] - P[P.length - 2], P[1] - P[P.length - 1]) < Math.max(WALLS.snap * 1.5, len * 0.15);
}

/**
 * Plan p's wall along stroke `pts` with up to `shields` Shields. The UI's
 * preview and the sim both use this, so what is drawn is what is built.
 * Null when there aren't enough Shields or the stroke is too short.
 */
export function planWall(w: World, p: number, pts: number[], shields: number): WallPlan | null {
  const avail = shields;
  if (avail < WALLS.min || pts.length < 4) return null;
  let P = pts.slice();
  let len = length(P);
  if (len < WALLS.space * 0.5) return null;
  const posts: WallPlan['posts'] = [];
  let cut = false;
  const closed = strokeCloses(P);
  if (closed) {
    P.push(P[0], P[1]);
    len = length(P);
    let n = Math.max(3, Math.round(len / WALLS.space));
    if (n > avail) (n = avail), (cut = true);
    if (n < 3) return null;
    const raw: [number, number][] = [];
    for (let k = 0; k < n; k++) raw.push(at(P, (len * k) / n));
    let cx = 0, cy = 0;
    for (const [x, y] of raw) (cx += x), (cy += y);
    (cx /= n), (cy /= n);
    // A loop longer than its Shields can hold shrinks round its middle.
    const sc = Math.min(1, (n * WALLS.space) / len);
    for (const [x, y] of raw) posts.push({ x: clamp(cx + (x - cx) * sc, 4, w.width - 4), y: clamp(cy + (y - cy) * sc, 4, w.height - 4), anchor: 0 });
  } else {
    const a = joinAt(w, p, P[0], P[1]);
    const z = P.length - 2;
    const b = joinAt(w, p, P[z], P[z + 1]);
    if (a) (P[0] = a.x), (P[1] = a.y);
    if (b) (P[z] = b.x), (P[z + 1] = b.y);
    len = length(P);
    let m = Math.max(1, Math.ceil(len / WALLS.space - 1e-9));
    let need = m + 1 - (a ? 1 : 0) - (b ? 1 : 0);
    if (need < 1) (m = 2), (need = 3 - (a ? 1 : 0) - (b ? 1 : 0));
    if (need <= avail) {
      for (let k = 0; k <= m; k++) {
        const [x, y] = at(P, (len * k) / m);
        posts.push({ x, y, anchor: k === 0 && a ? a.anchor : k === m && b ? b.anchor : 0 });
      }
    } else {
      // Too long for the Shields: cut round its middle, joins dropped.
      cut = true;
      const want = (avail - 1) * WALLS.space, t0 = (len - want) / 2;
      for (let k = 0; k < avail; k++) {
        const [x, y] = at(P, t0 + (want * k) / (avail - 1));
        posts.push({ x, y, anchor: 0 });
      }
    }
  }
  let need = 0;
  for (const q of posts) if (!q.anchor) need++;
  const segs = closed ? posts.length : posts.length - 1;
  return { posts, closed, need, cut, cost: segs * WALLS.hp * WALLS.energy };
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

/**
 * The `wall` command: the nearest of p's selected Shields stand on the posts
 * of the wall planned along `pts`. The rest of the selection keeps its orders.
 */
export function wallOrder(w: World, p: number, slots: number[], pts: number[]): 'locked' | 'units' | 'target' | null {
  if (!wallsOn(w)) return 'locked';
  const shields = wallShields(w, slots);
  if (shields.length < WALLS.min) return 'units';
  const plan = planWall(w, p, pts, shields.length);
  if (!plan) return 'target';
  // Greedy nearest match, post by post, ties by slot: few holders cross.
  const free = shields.slice().sort((a, b) => a - b);
  const posts: WallPost[] = [];
  for (const q of plan.posts) {
    if (q.anchor) {
      posts.push({ x: q.x, y: q.y, uid: 0, anchor: q.anchor });
      continue;
    }
    let bi = 0, bd = Infinity;
    for (let j = 0; j < free.length; j++) {
      const d = (w.x[free[j]] - q.x) ** 2 + (w.y[free[j]] - q.y) ** 2;
      if (d < bd) (bd = d), (bi = j);
    }
    const s = free.splice(bi, 1)[0];
    posts.push({ x: q.x, y: q.y, uid: w.uid[s], anchor: 0 });
    w.ox[s] = q.x;
    w.oy[s] = q.y;
    w.arrive[s] = 0;
    w.settled[s] = 0;
    w.march[s] = w.thenAr[s] = 0;
    w.via[s] = 0;
    w.wallHold[s] = 0;
  }
  const m = segCount({ posts, closed: plan.closed });
  const id = (w.wallSeq = (w.wallSeq ?? 0) + 1);
  // The Shields left over stand by: one near a post whose holder dies takes it.
  const spare = free.filter((s) => !w.wallHold[s]).map((s) => w.uid[s]);
  (w.walls ??= []).push({ id, p, posts, closed: plan.closed, hp: new Array<number>(m).fill(0), up: new Array<number>(m).fill(0), spare });
  let mx = 0, my = 0;
  for (const q of posts) (mx += q.x), (my += q.y);
  pushFx(w, 'wall', mx / posts.length, my / posts.length, p, posts.length, id);
  return null;
}

/** Send slot s to stand on post q. */
function man(w: World, s: number, q: WallPost): void {
  q.uid = w.uid[s];
  w.ox[s] = q.x;
  w.oy[s] = q.y;
  w.arrive[s] = 0;
  w.settled[s] = 0;
  w.march[s] = w.thenAr[s] = 0;
  w.via[s] = 0;
}

/** Ticks between looks for idle Shields to man empty posts. */
const REFILL_EVERY = 10;

/** Is Shield s idle: at its order point, not fighting, feeding or queued at a gate? */
function idleShield(w: World, s: number): boolean {
  if (w.kind[s] !== Kind.Tank || !inArmy(w, s) || w.engaged[s] || w.via[s]) return false;
  const dx = w.ox[s] - w.x[s], dy = w.oy[s] - w.y[s];
  return dx * dx + dy * dy <= (w.arrive[s] * 1.8 + 6) ** 2;
}

/**
 * Empty posts of L take a Shield within WALLS.refill, so a wall that loses
 * holders fills in by itself: the nearest spare of its order first, then,
 * every REFILL_EVERY ticks, the nearest idle Shield of its owner. `taken`
 * holds the uids that already have a post on any wall. Returns how many
 * posts were manned.
 */
function refill(w: World, L: Wall, taken: Set<number>): number {
  let empty = 0;
  for (const q of L.posts) if (!q.uid && !q.anchor) empty++;
  if (!empty) return 0;
  // spares that are gone, or hold a post somewhere, are spares no longer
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
  for (const q of L.posts) {
    if (q.uid || q.anchor) continue;
    // a spare before any other Shield, then the nearest; ties by the list's order (slot order within each part)
    let bi = -1, bd = r2, bs = false;
    for (let j = 0; j < cand.length; j++) {
      const s = cand[j];
      if (s < 0) continue;
      const d = (w.x[s] - q.x) ** 2 + (w.y[s] - q.y) ** 2;
      if (d > r2) continue;
      const sp = j < spares;
      if (bi < 0 || (sp && !bs) || (sp === bs && d < bd)) (bi = j), (bd = d), (bs = sp);
    }
    if (bi < 0) continue;
    const s = cand[bi];
    cand[bi] = -1;
    man(w, s, q);
    taken.add(w.uid[s]);
    const at = L.spare.indexOf(w.uid[s]);
    if (at >= 0) L.spare.splice(at, 1);
    manned++;
  }
  return manned;
}

/** Is slot s standing on post q? */
const inPlace = (w: World, s: number, q: WallPost): boolean => (w.x[s] - q.x) ** 2 + (w.y[s] - q.y) ** 2 < 9;

/** Is post q held in place by its Shield this step? */
function held(w: World, q: WallPost): boolean {
  if (!q.uid) return false;
  const s = w.uidToSlot.get(q.uid);
  return s !== undefined && w.wallHold[s] !== 0;
}

/**
 * Each step, before combat: drop holders that left or died, mark those in
 * place, build, repair and decay segments, rebuild the live segments, and
 * count sheltered nests.
 */
export function updateWalls(w: World): void {
  const hold = w.wallHeld, segs = w.wallSegs;
  for (const s of hold) w.wallHold[s] = 0;
  hold.length = 0;
  segs.length = 0;
  const walls = w.walls;
  if (!walls) return;
  let keep = 0;
  /** holders still assigned, per wall */
  const lives: number[] = [];
  /** uids with a post on some wall, so no wall takes another's holder */
  const taken = new Set<number>();
  for (const L of walls) for (const q of L.posts) if (q.uid) taken.add(q.uid);
  for (const L of walls) {
    const f = w.factions[L.p];
    const gone = !f.active || f.eliminated;
    let live = 0;
    for (const q of L.posts) {
      if (!q.uid) continue;
      const s = w.uidToSlot.get(q.uid);
      if (gone || s === undefined || !w.alive[s] || w.owner[s] !== L.p || !inArmy(w, s) || w.ox[s] !== q.x || w.oy[s] !== q.y) {
        q.uid = 0;
        continue;
      }
      live++;
      if (inPlace(w, s, q)) {
        w.wallHold[s] = 1;
        hold.push(s);
      }
    }
    if (!gone) live += refill(w, L, taken);
    lives.push(live);
  }
  // A new segment stands as soon as both its ends are set, a Shield in place
  // or a join, at WALLS.raise of its hit points and for no energy: the wall
  // you see is a wall that blocks (#534). A broken one is rebuilt with energy.
  const set = (q: WallPost): boolean => q.anchor !== 0 || held(w, q);
  for (const L of walls) {
    const f = w.factions[L.p];
    if (!f.active || f.eliminated) continue;
    const n = L.posts.length;
    for (let k = 0; k < L.hp.length; k++) {
      if (L.up[k] !== 0) continue;
      const a = L.posts[k], b = L.posts[(k + 1) % n];
      if (!set(a) || !set(b)) continue;
      L.up[k] = 1;
      L.hp[k] = WALLS.hp * WALLS.raise;
      pushFx(w, 'wallUp', (a.x + b.x) / 2, (a.y + b.y) / 2, L.p, k, L.id);
    }
  }
  // Its holders then build it up, paying energy.
  for (const L of walls) {
    const f = w.factions[L.p];
    if (!f.active || f.eliminated) continue;
    const n = L.posts.length, max = WALLS.hp;
    for (let k = 0; k < L.hp.length; k++) {
      // at 0 it is about to break (below): nothing to build on
      if (L.up[k] !== 1 || L.hp[k] >= max || L.hp[k] <= 0) continue;
      if (!held(w, L.posts[k]) && !held(w, L.posts[(k + 1) % n])) continue;
      let add = Math.min(max - L.hp[k], WALLS.build * DT);
      if (WALLS.energy > 0) {
        add = Math.min(add, f.energy / WALLS.energy);
        f.energy -= add * WALLS.energy;
      }
      L.hp[k] += add;
    }
  }
  for (let wi = 0; wi < lives.length; wi++) {
    const L = walls[wi];
    const f = w.factions[L.p];
    const gone = !f.active || f.eliminated;
    const live = lives[wi];
    const n = L.posts.length, m = L.hp.length;
    let standing = 0;
    for (let k = 0; k < m; k++) {
      const a = L.posts[k], b = L.posts[(k + 1) % n];
      const manned = !gone && (held(w, a) || held(w, b));
      if (!manned && L.hp[k] > 0) L.hp[k] = Math.max(0, L.hp[k] - WALLS.decay * DT);
      if (L.up[k] === 1 && L.hp[k] <= 0) breakSeg(w, L, k, -1);
      if (L.hp[k] > 0) standing++;
    }
    if (!live && !standing) continue;
    walls[keep++] = L;
  }
  walls.length = keep;
  // A holder in place at an end of a standing segment is part of the wall
  // (wallHold 2): it can't be struck, and doesn't fight, until the segment goes.
  for (const L of walls) {
    const n = L.posts.length;
    for (let k = 0; k < L.hp.length; k++) {
      if (!stands(L, k)) continue;
      for (const q of [L.posts[k], L.posts[(k + 1) % n]]) {
        const s = q.uid ? w.uidToSlot.get(q.uid) : undefined;
        if (s !== undefined && w.wallHold[s]) w.wallHold[s] = 2;
      }
    }
  }
  walls.forEach((L, wi) => pushSegs(w, L, wi));
  if (WALLS.shelter.gain > 0 || WALLS.shelter.energy > 0) shelter(w);
}

/**
 * Segment k of L is broken (by faction `by`, or -1 when it wore away). The
 * Shield that held it up goes with it: the one on its first post, or on its
 * second when the first is a join. A new Shield on that post raises it again.
 */
function breakSeg(w: World, L: Wall, k: number, by: number): void {
  const n = L.posts.length, a = L.posts[k], b = L.posts[(k + 1) % n];
  L.up[k] = 0;
  L.hp[k] = 0;
  pushFx(w, 'wallBreak', (a.x + b.x) / 2, (a.y + b.y) / 2, L.p, k, L.id);
  const q = a.anchor ? b : a;
  const s = q.uid ? w.uidToSlot.get(q.uid) : undefined;
  // only a holder in place: one still walking to the post takes it
  if (s === undefined || !w.wallHold[s]) return;
  q.uid = 0;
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
  for (let k = 0; k < m; k++) if (!stands(L, k)) all = false;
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
 * (by id) its walls enclose. Kept per world with the segments it was built
 * from, so it is rebuilt only when a segment rises or falls; a restored world
 * rebuilds the same answer.
 */
const ENCLOSED = new WeakMap<World, { sig: string; by: Map<number, Uint8Array> }>();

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
        if (tr.hasWalls && tr.clearance((nc + 0.5) * CELL, (nr + 0.5) * CELL) <= 0) continue;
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
  // Which segments stand: the enclosures follow from these alone.
  let sig = '';
  for (const L of w.walls!) {
    sig += `${L.id}:`;
    for (let k = 0; k < L.hp.length; k++) sig += stands(L, k) ? '1' : '0';
    sig += ';';
  }
  let e = ENCLOSED.get(w);
  if (!e || e.sig !== sig) ENCLOSED.set(w, (e = { sig, by: new Map() }));
  for (const nest of w.nests) {
    let ok = false;
    if (nest.owner >= 0 && nest.owner < NEUTRAL) {
      let by = e.by.get(nest.owner);
      if (!by) e.by.set(nest.owner, (by = enclosedBy(w, nest.owner)));
      ok = by[nest.id] === 1;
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

const isFoe = (w: World, me: number, p: number): boolean => p !== me && (me === NEUTRAL || w.hostile(me, p));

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
  const th = WALLS.thick + st.size * 0.5;
  let hit = 0;
  for (let k = 0; k < segs.length; k += SEG) {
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
    if (!w.engaged[i]) {
      // The nearer open end of this run, along the segment's line.
      let best = Infinity, dir = 0;
      for (let e = 0; e < 2; e++) {
        if (!segs[k + 9 + e * 3]) continue;
        const te = (segs[k + 7 + e * 3] - ax) * ux + (segs[k + 8 + e * 3] - ay) * uy;
        const d = Math.abs(te - t1);
        if (d < best) (best = d), (dir = Math.sign(te - t1) || (e ? 1 : -1));
      }
      if (best <= WALLS.detour) t += dir * st.speed * DT;
      else hit = 1;
    }
    out[0] = ax + ux * t + nx * side * th;
    out[1] = ay + uy * t + ny * side * th;
    out[2] = 1;
  }
  w.wallHit[i] = hit;
}

/**
 * Combat: unit i, with no unit to fight and stopped at an enemy wall, hits the
 * nearest hostile segment in reach. True if it did.
 */
export function hitWall(w: World, i: number, dps: number): boolean {
  const segs = w.wallSegs;
  const me = w.owner[i];
  const st = UNIT_STATS[w.kind[i]];
  const reach = st.range + st.size * 0.5 + WALLS.thick + 2;
  let best = -1, bd = reach * reach;
  const x = w.x[i], y = w.y[i];
  for (let k = 0; k < segs.length; k += SEG) {
    if (!isFoe(w, me, segs[k + 4])) continue;
    const ax = segs[k], ay = segs[k + 1], dx = segs[k + 2] - ax, dy = segs[k + 3] - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1) : 0;
    const d = (ax + dx * t - x) ** 2 + (ay + dy * t - y) ** 2;
    if (d < bd) (bd = d), (best = k);
  }
  if (best < 0) return false;
  const L = w.walls![segs[best + 5]], seg = segs[best + 6];
  const hit = dps * (WALLS.vs[w.kind[i]] ?? 1) * DT;
  L.hp[seg] = Math.max(0, L.hp[seg] - hit);
  // Spiked: all but Spears take some of it back, so only Spears break walls cheaply.
  if (w.kind[i] !== Kind.Lancer && WALLS.thorns > 0) {
    w.dmg[i] += dps * WALLS.thorns * DT;
    w.lastHit[i] = L.p;
  }
  if (L.hp[seg] <= 0 && L.up[seg] === 1) breakSeg(w, L, seg, me);
  return true;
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
  const th = WALLS.thick + UNIT_STATS[w.kind[i]].size * 0.5 + 1 + WALLS.blinkBack;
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

PLAYTEST.walls = { updateWalls, wallOrder, wallBlock, hitWall, blinkStop, keepHolders, shelterMult };
