// Routing with drawn walls in it (#534). Terrain's flow fields know rock, not
// walls, so a unit walked straight into a wall it could have gone round. Here
// each player gets fields in which a hostile standing segment costs
// WALLS.route px to cross: the path goes round a wall when that is shorter,
// and through it (the unit breaks it) when it is not. A sealed ring still has
// a way in, so nobody is left without a path.
//
// All of it is derived from w.wallSegs and cached per world, off the hash and
// the snapshot: a field is a pure function of the terrain and the segments, so
// a peer that rebuilds one gets the same field as a peer that kept it.
import { NEUTRAL, WALLS } from './constants';
import { type FieldSet, type FlowField, STRAIGHT, steerIn, UNREACHED } from './terrain/flow';
import { T_BLOCK } from './terrain/tiles';
import type { World } from './world';

/** numbers per live segment in World.wallSegs (walls.ts says which) */
export const SEG = 13;

/** Is p's wall hostile to a unit of `me`? Wild swarms are stopped by every wall. */
export const isFoe = (w: World, me: number, p: number): boolean => p !== me && (me === NEUTRAL || w.hostile(me, p));

/**
 * Fields aim at the middle of a block of BLOCK x BLOCK px, not at each
 * order point: a group's units share one field, where one each would be a
 * shortest-path pass per unit and rebuilt at every breach.
 */
const BLOCK = 64;
const NX = [1, -1, 0, 0, 1, -1, 1, -1];
const NY = [0, 0, 1, -1, 1, 1, -1, -1];

/** One player's routes through the walls hostile to it. */
interface Route {
  /** the hostile segments these were built for: ax, ay, bx, by, wall index each */
  key: number[];
  /** the tick key was last checked against w.wallSegs: once a tick is enough, and a world restored to another tick is checked again */
  seen: number;
  /** tile costs, and the wall index + 1 on each costed tile; null with no hostile wall */
  cost: Uint16Array | null;
  at: Int16Array | null;
  /** fields with `cost` as their extra, in the terrain's own store and its budget (terrain/fields.ts) */
  set: FieldSet;
}

const routes = new WeakMap<World, (Route | undefined)[]>();

/** updateWalls rebuilt w.wallSegs: every player's routes are checked against them on next use. */
export function wallRoutesStale(w: World): void {
  const all = routes.get(w);
  if (all) for (const r of all) if (r) r.seen = -1;
}

/** `me`'s routes, rebuilt when the walls hostile to it have changed. */
function routeOf(w: World, me: number): Route {
  let all = routes.get(w);
  if (!all) routes.set(w, (all = []));
  const old = all[me];
  if (old?.seen === w.tick) return old;
  const segs = w.wallSegs, tr = w.terrain;
  const key: number[] = [];
  for (let k = 0; k < segs.length; k += SEG) if (isFoe(w, me, segs[k + 4])) key.push(segs[k], segs[k + 1], segs[k + 2], segs[k + 3], segs[k + 5]);
  if (old && old.key.length === key.length && old.key.every((v, j) => v === key[j])) {
    old.seen = w.tick;
    return old;
  }
  const c = Math.min(65535, Math.max(1, Math.round((WALLS.route / tr.tile) * 10)));
  let cost: Uint16Array | null = null, at: Int16Array | null = null;
  for (let j = 0; j < key.length; j += 5) {
    cost ??= new Uint16Array(tr.cols * tr.rows);
    at ??= new Int16Array(tr.cols * tr.rows);
    const ax = key[j], ay = key[j + 1], dx = key[j + 2] - ax, dy = key[j + 3] - ay;
    const steps = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / (tr.tile / 4)));
    for (let s = 0; s <= steps; s++) {
      const t = tr.tileOf(ax + (dx * s) / steps, ay + (dy * s) / steps);
      cost[t] = c;
      at[t] = key[j + 4] + 1;
    }
  }
  const set = old?.set ?? { extra: null, fields: new Map() };
  tr.flows.recost(set, cost);
  return (all[me] = { key, seen: w.tick, cost, at, set });
}

/**
 * The tile a route to (tx, ty) aims at: the middle of its block. Where rock
 * lies between that middle and the point's own tile, the point's tile instead:
 * a middle in rock, or across a thin rock wall from the point, sent units to
 * the wrong side of the rock and back, and they stuck at its end (#534).
 */
function blockOf(w: World, tx: number, ty: number): number {
  const tr = w.terrain, t = tr.tileOf(tx, ty);
  const B = BLOCK / tr.tile, cx = t % tr.cols, cy = (t / tr.cols) | 0;
  const bx = Math.min(tr.cols - 1, ((cx / B) | 0) * B + (B >> 1));
  const by = Math.min(tr.rows - 1, ((cy / B) | 0) * B + (B >> 1));
  for (let y = Math.min(cy, by); y <= Math.max(cy, by); y++) {
    for (let x = Math.min(cx, bx); x <= Math.max(cx, bx); x++) if (tr.flags[y * tr.cols + x] & T_BLOCK) return t;
  }
  return by * tr.cols + bx;
}

const fieldOf = (w: World, r: Route, target: number): FlowField => w.terrain.flows.field(target, w.tick, r.set);

/** Terrain.steer for a unit of `me`: false means go straight, else the way is in terrain.ox, oy. */
export function wallSteer(w: World, me: number, x: number, y: number, tx: number, ty: number): boolean {
  const tr = w.terrain, r = routeOf(w, me);
  if (r.cost) {
    const b = blockOf(w, tx, ty);
    const f = fieldOf(w, r, b);
    // No wall on the way to the block: the terrain's own route to the exact point.
    if (tr.flows.dir(f, tr.tileOf(x, y)) !== STRAIGHT) return steerIn(tr, f, x, y, ((b % tr.cols) + 0.5) * tr.tile, (((b / tr.cols) | 0) + 0.5) * tr.tile);
  }
  return tr.hasPaths && tr.steer(x, y, tx, ty, w.tick);
}

/** Terrain.walkDist for a unit of `me`: across a hostile wall from the point is not there yet. */
export function wallWalkDist(w: World, me: number, x: number, y: number, tx: number, ty: number): number {
  const tr = w.terrain, r = routeOf(w, me);
  const d = tr.hasWalls ? tr.walkDist(x, y, tx, ty, w.tick) : Math.sqrt((tx - x) ** 2 + (ty - y) ** 2);
  if (!r.cost) return d;
  const f = fieldOf(w, r, blockOf(w, tx, ty));
  const k = tr.tileOf(x, y);
  const p = tr.flows.dist(f, k);
  if (p === UNREACHED || tr.flows.dir(f, k) === STRAIGHT) return d;
  return Math.max(d, (p / 10) * tr.tile);
}

/** About to ask firstWall for `me`'s ways from each of these points to (tx, ty): one search finds them all (#456). */
export function wantWalls(w: World, me: number, from: readonly { x: number; y: number }[], tx: number, ty: number): void {
  const r = routeOf(w, me);
  if (r.cost) w.terrain.flows.want(fieldOf(w, r, blockOf(w, tx, ty)), from.map((n) => w.terrain.tileOf(n.x, n.y)));
}

/**
 * The first hostile wall on `me`'s route from (fx, fy) to (tx, ty): its index
 * in w.walls, or -1 when the route crosses none. For bots sizing an attack,
 * and for a marching unit deciding whether a wall is in its way.
 */
export function firstWall(w: World, me: number, fx: number, fy: number, tx: number, ty: number): number {
  const tr = w.terrain, r = routeOf(w, me);
  if (!r.cost) return -1;
  const f = fieldOf(w, r, blockOf(w, tx, ty));
  const at = r.at!;
  let k = tr.tileOf(fx, fy);
  for (let n = tr.cols * tr.rows; n > 0; n--) {
    if (at[k]) return at[k] - 1;
    const d = tr.flows.dir(f, k);
    // straight on from here: the line is clear of walls, or the field would not say so
    if (d >= 8) return -1;
    k += NY[d] * tr.cols + NX[d];
  }
  return -1;
}
