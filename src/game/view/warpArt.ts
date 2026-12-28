/**
 * What Warp draws and plays (#407), loaded on first use (see warp.ts): the
 * gates (render/gates.ts), the aim with its hop rings and edge arrows, arrows
 * to your team's gate ends off screen and to an enemy gate opening on you,
 * and the rings, sparks and sounds of the `warp*` fx. Client only.
 */
import { WHITE, type RGB } from '../../content/factions';
import { MATCH_RGB } from '../../render/palette';
import { drawGates } from '../../render/gates';
import { TICK_HZ, WARP } from '../../sim/constants';
import { anchorable, ringOf, warpEnd, type WarpEnd } from '../../sim/gates';
import { sizeOf } from '../../sim/rules';
import type { FxEvent, World } from '../../sim/world';
import { isNearMine } from './feedback';
import { edgeAt, type Edge } from './markers';
import { ARROW_PICK, type AimPoint, type WarpAim } from './warp';

import type { Camera } from '../../render/camera';
import type { Renderer } from '../../render/renderer';

const BAD: RGB = [255, 93, 115];
const DIM: RGB = [150, 155, 175];
/** an enemy gate exit this close to your dots or nests gets a warning */
const WARN_NEAR = 360;

const edge: Edge = { x: 0, y: 0, dx: 0, dy: 0, rot: 0 };
const pt = new Float64Array(2);

/** Edge arrow for world point (x, y), or null while it's on screen. Shared: read it before the next call. */
function edgeOf(aim: WarpAim, x: number, y: number): Edge | null {
  const cam = aim.s.camera;
  const p = cam.toScreenInto(x, y, pt);
  return edgeAt(cam.viewW, cam.viewH, p[0], p[1], edge) ? edge : null;
}

/** A ring glyph with a pointer, at the screen edge (device px), drawn in world space. */
function glyph(aim: WarpAim, e: Edge, c: readonly number[], a: number): void {
  const { camera, renderer } = aim.s;
  const k = renderer.dpr / camera.zoom;
  let p = camera.toWorldInto(e.x, e.y, pt);
  renderer.shape(true, p[0], p[1], 9 * k, 0, 1, 0, 0.22, c, a);
  p = camera.toWorldInto(e.x + Math.sin(e.rot) * 15 * renderer.dpr, e.y - Math.cos(e.rot) * 15 * renderer.dpr, pt);
  renderer.shape(true, p[0], p[1], 7 * k, 3, 0, -e.rot, 0.6, c, a);
}

/** an order lands on a gate's ring within this many CSS px of its centre, however far out the camera is (#452) */
export const RING_PICK = 30;

/**
 * The centre of the gate ring an order at world (wx, wy) is meant for, or
 * null: the nearest end within its ring, or within RING_PICK CSS px on
 * screen, so a ring stays easy to hit zoomed out. Here, not in warp.ts, to
 * keep it out of the main chunk.
 */
export function ringPick(w: World, cam: Camera, dpr: number, wx: number, wy: number): [number, number] | null {
  const [sx, sy] = cam.toScreen(wx, wy);
  const pick = RING_PICK * dpr;
  let best: [number, number] | null = null, bd = Infinity;
  for (const g of w.gates) {
    const R = ringOf(w, g);
    for (const [x, y] of [[g.ax, g.ay], [g.bx, g.by]] as const) {
      const [gx, gy] = cam.toScreen(x, y);
      const ds = (gx - sx) ** 2 + (gy - sy) ** 2;
      const inRing = (x - wx) ** 2 + (y - wy) ** 2 <= R * R;
      if ((inRing || ds <= pick * pick) && ds < bd) (bd = ds), (best = [x, y]);
    }
  }
  return best;
}

/** Both ends of a gate aimed from point a to point b, or null with no nest to anchor to. */
export function warpEnds(w: World, p: number, a: AimPoint, b: AimPoint): [WarpEnd, WarpEnd] | null {
  const ea = warpEnd(w, p, a.x, a.y, b.x, b.y), eb = warpEnd(w, p, b.x, b.y, a.x, a.y);
  return ea && eb ? [ea, eb] : null;
}

/** Can a gate open from a to b: two nests, far enough apart to walk? */
export function warpFits(w: World, a: WarpEnd, b: WarpEnd): boolean {
  return a.nest !== b.nest && w.terrain.pathDist(a.x, a.y, b.x, b.y, w.tick) >= WARP.apart;
}

/** The aim's click at world (wx, wy): the entry, then the exit, which casts the gate. */
export function aimAt(aim: WarpAim, wx: number, wy: number): void {
  const { world: w, human: p } = aim.h;
  const at = { x: wx, y: wy };
  const a = aim.entry;
  if (!a) {
    if (!warpEnd(w, p, wx, wy)) return aim.s.sfx.fail();
    aim.entry = at;
    return aim.s.sfx.click();
  }
  const ends = warpEnds(w, p, a, at);
  if (!ends || !warpFits(w, ends[0], ends[1])) return aim.s.sfx.fail();
  aim.cancel();
  aim.h.order({ t: 'warp', p, x: a.x, y: a.y, tx: wx, ty: wy, units: aim.h.selected() }, WARP.cost);
  aim.s.sfx.order();
}

/** Is (x, y) close to p's dots or nests? */
function nearMine(w: World, p: number, x: number, y: number): boolean {
  for (const n of w.nests) if (n.owner === p && (n.x - x) ** 2 + (n.y - y) ** 2 < WARN_NEAR * WARN_NEAR) return true;
  return isNearMine(w, p, x, y, WARN_NEAR);
}

/** how long a landing beam shows, in seconds */
const BEAM_LIFE = 0.4;
/** Landing beams (#408): exit (x0, y0) to where a dot landed (x, y). `t` is when it was first drawn (-1 till then). */
const beams: { x: number; y: number; x0: number; y0: number; c: RGB; t: number }[] = [];

/** Each dot just out of a gate: a beam from the exit to where it landed, fading, its head at the dot. */
function drawBeams(r: Renderer, time: number): void {
  let n = 0;
  for (const b of beams) {
    if (b.t < 0 || b.t > time) b.t = time;
    const u = (time - b.t) / BEAM_LIFE;
    if (u >= 1) continue;
    beams[n++] = b;
    const a = 1 - u;
    // the beam shoots out to the dot over the first part of its life, then fades
    const reach = Math.min(1, u * 4);
    const hx = b.x0 + (b.x - b.x0) * reach, hy = b.y0 + (b.y - b.y0) * reach;
    r.beam(b.x0, b.y0, hx, hy, b.c[0], b.c[1], b.c[2], Math.round(150 * a), 2.6);
    r.beam(b.x0, b.y0, hx, hy, 255, 255, 255, Math.round(110 * a), 0.9);
    r.shape(true, b.x, b.y, 6 + 6 * u, 0, 1, 0, 0.25, b.c, Math.round(170 * a));
  }
  beams.length = n;
}

/** The gates; your team's gate ends off screen, and an enemy's exit near you; and the aim while armed. */
export function drawWarp(aim: WarpAim, cursor: [number, number] | null, time: number, alpha: number, allies: Uint8Array | null): void {
  const { world: w, human: p } = aim.h;
  const r = aim.s.renderer;
  drawGates(r, w, alpha, time, allies);
  drawBeams(r, time);
  if (p < 0) return;
  const pulse = 0.6 + 0.4 * Math.sin(time * 6);
  for (const g of w.gates) {
    // A map's gates (#408) are part of the map, always there: no edge arrows for them.
    if (g.fixed) continue;
    const own = !w.hostile(g.p, p);
    if (own) {
      for (const [x, y] of [[g.ax, g.ay], [g.bx, g.by]]) {
        const e = edgeOf(aim, x, y);
        if (e) glyph(aim, e, MATCH_RGB[g.p] ?? WHITE, 200);
      }
    } else {
      // either end can let them out near you
      for (const [x, y] of [[g.ax, g.ay], [g.bx, g.by]]) {
        if (!nearMine(w, p, x, y)) continue;
        const e = edgeOf(aim, x, y);
        if (e) glyph(aim, e, BAD, Math.round(255 * pulse));
      }
    }
  }
  aim.arrows.length = 0;
  if (!aim.active) return;
  const ring = WARP.ring * sizeOf(w, 'warp');
  const c = MATCH_RGB[p] ?? WHITE;
  const pick = ARROW_PICK * r.dpr;
  // Every nest you can anchor to: a faint ring of its hop; those off screen, an edge arrow (one per spot on the edge).
  for (const n of w.nests) {
    if (!anchorable(w, p, n)) continue;
    r.shape(true, n.x, n.y, WARP.hop * sizeOf(w, 'warp'), 0, 1, 0, 0.012, c, 70);
    const e = edgeOf(aim, n.x, n.y);
    if (!e || aim.arrows.some((a) => (a.sx - e.x) ** 2 + (a.sy - e.y) ** 2 < pick * pick)) continue;
    aim.arrows.push({ nest: n.id, sx: e.x, sy: e.y });
    glyph(aim, e, c, 190);
  }
  // both ends as the sim would place them, the entry facing the cursor
  const raw = aim.entry;
  const a = raw ? warpEnd(w, p, raw.x, raw.y, cursor ? cursor[0] : raw.x, cursor ? cursor[1] : raw.y) : null;
  if (a) {
    r.shape(true, a.x, a.y, ring, 0, 1, 0, 0.12, c, 230);
    r.shape(true, a.x, a.y, ring * 1.3, 7, 1, 0, 0, c, 40);
  }
  const at = cursor ? warpEnd(w, p, cursor[0], cursor[1], raw ? raw.x : cursor[0], raw ? raw.y : cursor[1]) : null;
  if (!at) return;
  const ok = !a || warpFits(w, a, at);
  const col = ok ? c : a ? BAD : DIM;
  const n = w.nests[at.nest];
  r.beam(n.x, n.y, at.x, at.y, col[0], col[1], col[2], 90, 1.2);
  r.shape(true, at.x, at.y, ring, 0, 1, 0, 0.1, col, 200);
  if (a) r.beam(a.x, a.y, at.x, at.y, col[0], col[1], col[2], ok ? 70 : 110, 1.4);
}

/** Rings, sparks and sounds for the `warp*` fx, and a warning when an enemy gate opens on you. */
export function warpFeedback(aim: WarpAim, e: FxEvent): void {
  const { world: w, human } = aim.h;
  const { rings, particles, sfx, toast } = aim.s;
  const c = MATCH_RGB[e.f] ?? WHITE;
  const mine = e.f === human, ring = WARP.ring * sizeOf(w, 'warp');
  switch (e.type) {
    case 'warp':
      sfx.warpHum(e.x0, e.y0, mine, WARP.windup / TICK_HZ);
      if (human >= 0 && w.hostile(e.f, human) && (nearMine(w, human, e.x, e.y) || nearMine(w, human, e.x0, e.y0))) toast('Enemy gate opening near you!', '#ff5d73');
      break;
    case 'warpOpen':
      for (const [x, y] of [[e.x0, e.y0], [e.x, e.y]]) {
        rings.add({ x, y, r0: ring * 0.4, r1: ring * 2.2, dur: 0.45, c: WHITE, thick: 3 });
        particles.burst(x, y, c, 14, 80, 2, 0.5);
      }
      break;
    case 'warpPass':
      // in at the entry with a flash, out at the exit with a pop
      rings.add({ x: e.x0, y: e.y0, r0: ring * 0.9, r1: 3, dur: 0.25, c, thick: 2 });
      rings.add({ x: e.x0, y: e.y0, r0: 2, r1: 7, dur: 0.12, c: WHITE, thick: 0, disc: true });
      rings.add({ x: e.x, y: e.y, r0: 4, r1: ring * 1.5, dur: 0.3, c, thick: 2 });
      particles.burst(e.x, e.y, c, 4 * e.r, 70, 1.8, 0.35);
      sfx.warpTick(e.x, e.y, e.nest);
      break;
    case 'warpLand':
      // a dot out of a gate (#408): beamed from the exit to its spot, so you see where they went
      if (beams.length < 200) beams.push({ x: e.x, y: e.y, x0: e.x0, y0: e.y0, c, t: -1 });
      break;
    case 'warpTake':
      // a map gate's end taken (#408)
      rings.add({ x: e.x, y: e.y, r0: e.r * 0.4, r1: e.r * 2.6, dur: 0.6, c, thick: 2.5 });
      particles.burst(e.x, e.y, c, 22, 110, 2.4, 0.7);
      sfx.capture(e.x, e.y, mine);
      break;
    case 'warpClose':
      for (const [x, y] of [[e.x0, e.y0], [e.x, e.y]]) rings.add({ x, y, r0: ring * 1.2, r1: 1, dur: 0.35, c, thick: 3 });
      sfx.warpClose(e.x, e.y, mine);
      break;
  }
}
