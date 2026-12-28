/**
 * What drawn walls look like (#534), loaded only in matches with walls on
 * (see wallDraw.ts). Show, don't tell:
 * - a raised segment is a solid bar in its owner's colour, thinner and
 *   fainter as it loses hit points, and it flashes white as it is hit;
 * - a segment still building is a thin, faint line that thickens as it grows;
 * - a broken segment is a gap, with a burst where it went;
 * - posts: a held post is a small square, an empty one a hollow ring, a
 *   join (rock, edge or another wall) a diamond;
 * - a front-row guard at its post stands on a small open ring;
 * - a sheltered nest wears a slow ring that fills as its shelter builds;
 * - while drawing: the posts the stroke will get, diamonds where it joins,
 *   and amber when it is too long for the Shields (it will be cut).
 */
import { WHITE, type RGB } from '../../content/factions';
import { DRAW } from '../../render/drawSize';
import { MATCH_RGB } from '../../render/palette';
import { Kind, WALLS } from '../../sim/constants';
import { sizeOf } from '../../sim/rules';
import { planWall, postSpace, segCount, shelterRamp } from '../../sim/walls';
import { WALL_POINTS } from '../../sim/sanitize';
import type { FxEvent, Nest, World } from '../../sim/world';
import type { Wall } from '../../sim/walls';
import type { WallDraw } from './wallDraw';

/** Thin a stroke to points at least `gap` apart, then to WALL_POINTS at most, keeping both ends. */
export function thinStroke(pts: number[], gap: number): number[] {
  const out = [pts[0], pts[1]];
  for (let k = 2; k < pts.length - 2; k += 2) {
    if (Math.hypot(pts[k] - out[out.length - 2], pts[k + 1] - out[out.length - 1]) >= gap) out.push(pts[k], pts[k + 1]);
  }
  if (pts.length >= 4) out.push(pts[pts.length - 2], pts[pts.length - 1]);
  const n = out.length / 2;
  if (n <= WALL_POINTS) return out;
  const thin: number[] = [];
  for (let k = 0; k < WALL_POINTS; k++) {
    const j = Math.round((k * (n - 1)) / (WALL_POINTS - 1));
    thin.push(out[j * 2], out[j * 2 + 1]);
  }
  return thin;
}

/** A closed loop round nest n, sized to `shields` Shields standing WALLS.space apart. */
export function ringStroke(w: World, n: Nest, shields: number): number[] {
  const r = Math.max(n.r + WALLS.clear * sizeOf(w, 'clear') + 1, Math.min(130, (shields * postSpace(w)) / (2 * Math.PI)));
  const pts: number[] = [];
  for (let k = 0; k <= 16; k++) pts.push(n.x + r * Math.cos((k / 16) * 2 * Math.PI), n.y + r * Math.sin((k / 16) * 2 * Math.PI));
  return pts;
}

const AMBER: RGB = [255, 182, 39];
const ROCK: RGB = [170, 176, 196];
/** an open gap in a wall */
const GAP: RGB = [255, 96, 80];

/** Each segment's hit points last frame, by wall id, to flash the ones being hit. */
const last = new Map<number, number[]>();
/** When each segment was last hit (app clock, seconds), by wall id. */
const hitAt = new Map<number, number[]>();

/** `time` is the app clock, in seconds. */
export function drawWalls(d: WallDraw, time: number): void {
  if (!d.on) return;
  const w = d.h.world, r = d.s.renderer;
  const seen = new Set<number>(), k0 = sizeOf(w, 'wall');
  for (const L of w.walls ?? []) {
    seen.add(L.id);
    const c = MATCH_RGB[L.p] ?? WHITE;
    const n = L.posts.length, m = segCount(L);
    const prev = last.get(L.id) ?? [];
    const hits = hitAt.get(L.id) ?? new Array<number>(m).fill(-1e9);
    for (let k = 0; k < m; k++) {
      // rock stands in for this one
      if (L.rock[k]) continue;
      const a = L.posts[k], b = L.posts[(k + 1) % n];
      const hp = L.hp[k], f = hp / WALLS.hp;
      if (prev[k] !== undefined && hp < prev[k]) hits[k] = time;
      if (L.up[k] !== 1) {
        // down, or not yet up: a broken stub at each end and an open gap, so
        // it never reads as a wall that blocks; the gap's ring pulses while
        // it waits for a Shield
        const sx = (b.x - a.x) * 0.18, sy = (b.y - a.y) * 0.18;
        r.beam(a.x, a.y, a.x + sx, a.y + sy, c[0], c[1], c[2], 110, 2);
        r.beam(b.x, b.y, b.x - sx, b.y - sy, c[0], c[1], c[2], 110, 2);
        if (!L.uid[k]) r.shape(true, L.stand[k * 2], L.stand[k * 2 + 1], (5 + 1.5 * Math.sin(time * 5)) * k0, 0, 1, 0, 0.25, GAP, 170);
        continue;
      }
      // 0.18 s. It was written for milliseconds on a clock in seconds, so a struck
      // segment stayed white for three minutes (#534).
      const flash = Math.max(0, 1 - (time - hits[k]) / 0.18);
      // a dark edge, then the bar: thick when whole, thinner as it wears
      const width = 2.4 + 3.2 * f;
      r.beam(a.x, a.y, b.x, b.y, 12, 10, 18, 190, width + 2.2);
      // a hit brightens it a little; it never goes white, which read as a dead wall
      const mix = (v: number, t: number) => Math.round(v + (255 - v) * t * 0.35);
      r.beam(a.x, a.y, b.x, b.y, mix(c[0], flash), mix(c[1], flash), mix(c[2], flash), Math.round(150 + 105 * f), width);
    }
    last.set(L.id, L.hp.slice());
    hitAt.set(L.id, hits);
    // joins to rock or another wall
    for (const q of L.posts) if (q.anchor) r.shape(true, q.x, q.y, 4.5 * k0, 4, 1, 0, 0.5, ROCK, 200);
  }
  for (const id of last.keys()) if (!seen.has(id)) (last.delete(id), hitAt.delete(id));
  // strikes on walls this step: a thin beam from each attacker to where it hits
  const shots = w.wallShots;
  for (let k = 0; k < shots.length; k += 3) {
    const i = shots[k], c = MATCH_RGB[w.owner[i]] ?? WHITE;
    if (w.alive[i]) r.beam(w.x[i], w.y[i], shots[k + 1], shots[k + 2], c[0], c[1], c[2], 150, 1.1);
  }
  // your wall under the cursor lights up: a move order there posts the selection as guards, a double click selects it
  const cur = d.h.cursor;
  const lit = cur && !d.armed && !d.stroke && !d.h.idle ? wallAt(d, cur[0], cur[1]) : null;
  if (lit) {
    const n = lit.posts.length;
    for (let k = 0; k < segCount(lit); k++) {
      if (lit.rock[k]) continue;
      const a = lit.posts[k], b = lit.posts[(k + 1) % n];
      r.beam(a.x, a.y, b.x, b.y, 255, 255, 255, 90, 5);
    }
  }
  // your guards in place: a small open ring under each of the front row
  const g = w.guards;
  if (g) {
    const c = MATCH_RGB[d.h.human] ?? WHITE;
    for (let k = 0; k < g.length; k += 5) {
      const s = w.uidToSlot.get(g[k]);
      if (s !== undefined && w.wallGuard[s] === 1 && w.owner[s] === d.h.human) r.shape(true, w.x[s], w.y[s], 6 * DRAW.dot, 0, 1, 0, 0.18, c, 150);
    }
  }
  // Shelter: a slow ring on each sheltered nest, filling as it builds up.
  if (w.shelter) {
    for (const n of w.nests) {
      const t = shelterRamp(w, n);
      if (t <= 0) continue;
      const c = MATCH_RGB[n.owner] ?? WHITE;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2);
      const small = DRAW.nest < 1;
      r.shape(true, n.x, n.y, n.r + (small ? 2 : 9), 0, t, -Math.PI / 2, small ? 0.03 : 0.08, c, Math.round(120 + 80 * pulse * t));
    }
  }
  drawPreview(d);
}

/** The stroke being drawn, and the wall it would make. */
function drawPreview(d: WallDraw): void {
  const st = d.stroke;
  if (!st || st.length < 4) return;
  const w = d.h.world, r = d.s.renderer;
  const c = MATCH_RGB[d.h.human] ?? WHITE;
  for (let k = 2; k < st.length; k += 2) r.beam(st[k - 2], st[k - 1], st[k], st[k + 1], 255, 255, 255, 50, 1.2);
  const plan = planWall(w, d.h.human, st, freeShields(d).length);
  if (!plan) return;
  const col = plan.cut ? AMBER : c;
  const n = plan.posts.length, m = segCount(plan);
  for (let k = 0; k < m; k++) {
    if (plan.rock[k]) continue;
    const a = plan.posts[k], b = plan.posts[(k + 1) % n];
    r.beam(a.x, a.y, b.x, b.y, col[0], col[1], col[2], 150, 2.4);
  }
  for (const q of plan.posts) if (q.anchor) r.shape(true, q.x, q.y, 7 * sizeOf(w, 'wall'), 4, 1, 0, 0.5, WHITE, 230);
  // where each Shield will stand: the middle of its segment
  for (let k = 0; k < m; k++) if (!plan.rock[k]) r.shape(true, plan.stand[k * 2], plan.stand[k * 2 + 1], 4.5 * sizeOf(w, 'wall'), 2, 1, 0, 1, col, 220);
}

export function wallFeedback(d: WallDraw, e: FxEvent): void {
  const { rings, particles, sfx } = d.s;
  const c = MATCH_RGB[e.f] ?? WHITE;
  const mine = e.f === d.h.human;
  switch (e.type) {
    case 'wall':
      if (mine) rings.add({ x: e.x, y: e.y, r0: 30, r1: 8, dur: 0.4, c, thick: 2 });
      break;
    case 'wallUp':
      particles.burst(e.x, e.y, c, 5, 30, 1.8, 0.4);
      break;
    case 'wallBreak':
      particles.burst(e.x, e.y, c, 16, 90, 2.4, 0.6);
      rings.add({ x: e.x, y: e.y, r0: 6, r1: 26, dur: 0.45, c: WHITE, thick: 2 });
      sfx.barrageHit(e.x, e.y, mine);
      break;
  }
}

/**
 * The selected Shields that could hold a wall. Like the sim's wall order: a
 * box that caught an old wall's holders and fresh Shields leaves the holders
 * on their wall.
 */
export function freeShields(d: WallDraw): number[] {
  const w = d.h.world, all: number[] = [];
  for (const u of d.h.selected()) {
    const s = w.uidToSlot.get(u);
    if (s !== undefined && w.alive[s] && w.owner[s] === d.h.human && w.kind[s] === Kind.Tank) all.push(s);
  }
  const free = all.filter((s) => !w.wallHold[s]);
  return free.length && free.length < all.length ? free : all;
}

/** Send the wall order for a stroke. True if it went. */
export function sendWall(d: WallDraw, pts: number[]): boolean {
  const units = freeShields(d).map((s) => d.h.world.uid[s]);
  if (units.length < WALLS.min) return false;
  const ok = d.h.order({ t: 'wall', p: d.h.human, units, pts });
  if (ok) d.s.sfx.order();
  return ok;
}

/** The selected units that could guard a wall: any of yours not holding one. */
function guardUnits(d: WallDraw): number[] {
  const w = d.h.world, out: number[] = [];
  for (const u of d.h.selected()) {
    const s = w.uidToSlot.get(u);
    if (s !== undefined && w.alive[s] && w.owner[s] === d.h.human && !w.wallHold[s]) out.push(u);
  }
  return out;
}

/**
 * Your wall under (wx, wy), or null. The order snaps to a wall within 10 px on screen with a
 * mouse and 24 px on touch, at any zoom: tight, so a move just past your wall stays a move.
 */
function wallAt(d: WallDraw, wx: number, wy: number): Wall | null {
  const r = ((document.body.classList.contains('mobile') ? 24 : 10) * d.s.renderer.dpr) / d.s.camera.zoom + WALLS.thick;
  let best: Wall | null = null, bd = r * r;
  for (const L of d.h.world.walls ?? []) {
    if (L.p !== d.h.human) continue;
    const n = L.posts.length;
    for (let k = 0; k < segCount(L); k++) {
      if (L.rock[k]) continue;
      const a = L.posts[k], b = L.posts[(k + 1) % n];
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((wx - a.x) * dx + (wy - a.y) * dy) / l2)) : 0;
      const q = (a.x + dx * t - wx) ** 2 + (a.y + dy * t - wy) ** 2;
      if (q < bd) (bd = q), (best = L);
    }
  }
  return best;
}

/** A move order at (wx, wy): on your wall, with units that could guard it, send them to guard. True if it went. */
export function sendGuard(d: WallDraw, wx: number, wy: number, pick = false): boolean {
  const L = d.on && !d.h.idle ? wallAt(d, wx, wy) : null;
  if (!L) return false;
  const units = guardUnits(d);
  if (pick) {
    // A double click or tap on your wall: its Shields, and only them, so the wall can be lifted or
    // drawn again.
    const sel = d.h.selected();
    sel.clear();
    for (const u of L.uid) if (u) sel.add(u);
    d.s.sfx.click();
    return true;
  }
  if (!units.length || !d.h.order({ t: 'guard', p: d.h.human, units, x: wx, y: wy })) return false;
  d.s.rings.add({ x: wx, y: wy, r0: 22, r1: 4, dur: 0.4, c: MATCH_RGB[d.h.human] ?? WHITE, thick: 2 });
  d.s.sfx.order();
  return true;
}

// The rest of WallDraw's gestures live here, out of the main chunk (#197).

/** Enough Shields selected to draw a wall now. */
export const canDraw = (d: WallDraw): boolean => d.on && !d.h.idle && freeShields(d).length >= WALLS.min;

/** The Wall button: arm, or disarm. */
export function toggle(d: WallDraw): void {
  // (this chunk stays loaded after a walls match: K in a later match without walls does nothing)
  if (!d.on) return;
  if (d.armed) return d.cancel();
  if (!canDraw(d)) return void d.s.sfx.fail();
  d.armed = true;
  d.s.sfx.click();
}

export function extend(d: WallDraw, wx: number, wy: number): void {
  const st = d.stroke;
  if (!st) d.stroke = [wx, wy];
  // a point every few px is plenty: the sim fits posts to the stroke anyway
  else if (Math.hypot(wx - st[st.length - 2], wy - st[st.length - 1]) >= 4) st.push(wx, wy);
}

export function finish(d: WallDraw): boolean {
  const st = d.stroke;
  d.cancel();
  return !!st && st.length >= 4 && sendWall(d, thinStroke(st, 10));
}

export function ring(d: WallDraw, n: Nest | null): boolean {
  if (!d.armed) return false;
  d.cancel();
  if (n && n.owner === d.h.human) sendWall(d, ringStroke(d.h.world, n, freeShields(d).length));
  return true;
}
