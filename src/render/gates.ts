/**
 * Warp gates (#407): drawn from the world's gates each frame, in the caster's
 * colour. During the wind-up a thread of light runs from each anchor nest to
 * its end and coils into a ring that contracts and brightens, and a mote flies
 * from the entry to the exit. Open, each end is a bright spinning ring whose
 * arc counts down the time left, and the anchor nests pulse. Client only.
 *
 * A map's fixed gate (#408) is always open: each end a black hole in the
 * colour of whoever holds it (grey while nobody does), bright and turning
 * where your team can go in, dim where it can't. Both ends wear the same
 * mark, so you can see which go together.
 */
import { WHITE, mixRgb, type RGB } from '../content/factions';
import { MATCH_RGB } from './palette';
import { WARP } from '../sim/constants';
import { ringOf, type Gate } from '../sim/gates';
import type { World } from '../sim/world';
import type { Renderer } from './renderer';

const TAU = Math.PI * 2;

/** A ring of `n` short arcs spinning at `spin`, radius R: a gate's swirl. */
function swirl(r: Renderer, x: number, y: number, R: number, n: number, spin: number, c: readonly number[], a: number, width: number): void {
  for (let k = 0; k < n; k++) {
    const a0 = spin + (k / n) * TAU, a1 = a0 + (TAU / n) * 0.45;
    r.beam(x + Math.cos(a0) * R, y + Math.sin(a0) * R, x + Math.cos(a1) * R * 0.9, y + Math.sin(a1) * R * 0.9, c[0], c[1], c[2], a, width);
  }
}

/** A thread from (x0, y0) toward (x1, y1), drawn to share `u` of the way, with a bright head. */
function thread(r: Renderer, x0: number, y0: number, x1: number, y1: number, u: number, c: RGB, a: number): void {
  const hx = x0 + (x1 - x0) * u, hy = y0 + (y1 - y0) * u;
  r.beam(x0, y0, hx, hy, c[0], c[1], c[2], Math.round(a * 0.55), 2.4);
  r.beam(x0, y0, hx, hy, 255, 255, 255, Math.round(a * 0.35), 0.9);
  r.unit(hx, hy, 3.2, c[0], c[1], c[2], a);
}

/** One end of a winding-up gate: its anchor's thread, then the ring it coils into. */
function windEnd(r: Renderer, w: World, g: Gate, nest: number, x: number, y: number, u: number, time: number, c: RGB): void {
  const n = w.nests[nest];
  // The thread runs out over the first half, then coils.
  if (n) thread(r, n.x, n.y, x, y, Math.min(1, u * 2), c, 220);
  const coil = Math.max(0, u * 2 - 1);
  if (coil <= 0) return;
  // dim and wide, contracting to the gate's ring as it spins up
  const R = ringOf(w, g) * (2.2 - 1.2 * coil);
  r.shape(true, x, y, R, 0, coil, -time * 4, 0.08, c, Math.round(60 + 120 * coil));
  swirl(r, x, y, R * 0.85, 3 + Math.round(coil * 4), time * (2 + 6 * coil) + g.id, c, Math.round(90 + 120 * coil), 1.6);
}

/** One end of an open gate: a bright spinning ring whose arc is the time left. Both ends are alike: it goes both ways. */
function openEnd(r: Renderer, x: number, y: number, R: number, left: number, time: number, c: RGB): void {
  r.shape(true, x, y, R * 1.25, 7, 1, 0, 0, c, 26);
  r.shape(true, x, y, R, 0, left, 0, 0.1, mixRgb(c, WHITE, 0.25), 235);
  r.shape(true, x, y, R * 0.72, 0, 1, 0, 0.05, c, 110);
  swirl(r, x, y, R * 0.8, 6, time * 5, c, 170, 1.8);
}

const GREY: RGB = [150, 156, 176];

/**
 * Pair marks (#408): both ends of a map gate wear the same symbol, so you can
 * see which ends go together. Strokes in unit coordinates, y down; 'o' is a
 * small ring.
 */
const MARKS: readonly (readonly (readonly number[])[] | 'o')[] = [
  [[0, -1, 0.87, 0.5, -0.87, 0.5, 0, -1]], // triangle
  [[-0.75, -0.75, 0.75, -0.75, 0.75, 0.75, -0.75, 0.75, -0.75, -0.75]], // square
  'o', // ring
  [[0, -1, 0.8, 0, 0, 1, -0.8, 0, 0, -1]], // diamond
  [[0, -1, 0, 1], [-1, 0, 1, 0]], // plus
  [[-0.8, -0.8, 0.8, 0.8], [-0.8, 0.8, 0.8, -0.8]], // cross
  [[0, -1, 0, 1], [-0.87, -0.5, 0.87, 0.5], [-0.87, 0.5, 0.87, -0.5]], // star
  [[-0.8, -0.4, 0.8, -0.4], [-0.8, 0.4, 0.8, 0.4]], // bars
  [[-0.9, 0.5, 0, -0.5, 0.9, 0.5]], // chevron
  [[-0.7, -0.8, 0.7, -0.8, -0.7, 0.8, 0.7, 0.8, -0.7, -0.8]], // hourglass
  [[-0.9, 0, 0, -0.9, 0.9, 0], [-0.9, 0.9, 0, 0, 0.9, 0.9]], // double chevron
  [[0, -1, 0, 1], [-0.8, -0.3, 0.8, -0.3]], // dagger
];

/** Pair mark k at (x, y), size s. */
function mark(r: Renderer, x: number, y: number, s: number, k: number, c: RGB, a: number): void {
  const m = MARKS[k % MARKS.length];
  if (m === 'o') {
    r.shape(true, x, y, s * 0.8, 0, 1, 0, 0.16, c, a);
    return;
  }
  for (const line of m) {
    for (let i = 2; i < line.length; i += 2) r.beam(x + line[i - 2] * s, y + line[i - 1] * s, x + line[i] * s, y + line[i + 1] * s, c[0], c[1], c[2], a, 1.8);
  }
}

/** Each map gate end's power, 0 (nobody holds it) to 1, eased so a taken end visibly powers up. Keyed by gate id and end. */
const power = new Map<number, number>();
let lastTime = -1;

/**
 * One end of a map gate (#408): a black hole in its holder's colour (grey
 * while nobody holds it), lit and turning fast where your team can go in, its
 * pair's mark in the middle, and an arc while dots are taking it. Nobody's,
 * it is small and still; taken, it swells to full size, and shrinks as it's
 * drained. `dt`: seconds since the last frame.
 */
function fixedEnd(r: Renderer, w: World, g: Gate, e: number, k: number, time: number, dt: number, allies: Uint8Array | null): void {
  const x = e ? g.bx : g.ax, y = e ? g.by : g.ay;
  const hold = g.hold![e], taker = g.taker![e], ctl = g.ctl![e];
  const c = MATCH_RGB[hold] ?? GREY;
  const lit = !!allies && hold >= 0 && !!allies[hold];
  const R = ringOf(w, g);
  const key = g.id * 2 + e, want = hold >= 0 ? ctl : 0;
  const was = power.get(key) ?? want;
  // up fast, with a little overshoot from the ease; down as the drain goes
  const p = was + (want - was) * Math.min(1, dt * (want > was ? 5 : 8));
  power.set(key, p);
  const spin = -time * (0.4 + (lit ? 1.2 : 0.3) * p) - g.id * 1.3 - e;
  r.shape(false, x, y, R * (0.55 + 0.65 * p), 8, lit ? 1 : 0, spin, 0, c, 255);
  r.shape(false, x, y, R * 1.2, 0, 1, 0, 0.02, c, lit ? 70 : 30);
  // being taken (or drained): an arc of whoever's winning it
  if (ctl > 0 && ctl < 1) {
    const tc = MATCH_RGB[hold >= 0 ? hold : taker] ?? GREY;
    r.shape(true, x, y, R * 1.05, 0, ctl, 0, 0.07, tc, 230);
  }
  mark(r, x, y, R * 0.2, k, mixRgb(c, WHITE, 0.6), lit ? 240 : 170);
}

/**
 * Every gate in play. `alpha`: the render's sub-tick, for a smooth wind-up;
 * `allies`: factions on the viewer's team (their gates wear the ally chevron).
 */
export function drawGates(r: Renderer, w: World, alpha: number, time: number, allies: Uint8Array | null): void {
  if (!w.gates.length) return;
  const t = w.tick + alpha;
  if (time < lastTime) power.clear();
  const dt = lastTime < 0 ? 0 : Math.max(0, Math.min(0.1, time - lastTime));
  lastTime = time;
  let k = 0;
  for (const g of w.gates) {
    if (g.fixed) {
      fixedEnd(r, w, g, 0, k, time, dt, allies);
      fixedEnd(r, w, g, 1, k++, time, dt, allies);
      continue;
    }
    const c = MATCH_RGB[g.p] ?? WHITE;
    if (t < g.opens) {
      const u = Math.max(0, Math.min(1, (t - g.t0) / WARP.windup));
      windEnd(r, w, g, g.na, g.ax, g.ay, u, time, c);
      windEnd(r, w, g, g.nb, g.bx, g.by, u, time, c);
      // a mote flies from each end to the other, so both ends see where it leads
      for (const [x0, y0, x1, y1] of [[g.ax, g.ay, g.bx, g.by], [g.bx, g.by, g.ax, g.ay]]) {
        const mx = x0 + (x1 - x0) * u, my = y0 + (y1 - y0) * u;
        const v = Math.max(0, u - 0.04), tx = x0 + (x1 - x0) * v, ty = y0 + (y1 - y0) * v;
        r.beam(tx, ty, mx, my, c[0], c[1], c[2], 160, 3);
        r.unit(mx, my, 4.5, 255, 255, 255, 240);
        r.shape(true, mx, my, 12, 7, 1, 0, 0, c, 120);
      }
    } else {
      const left = Math.max(0, Math.min(1, (g.closes - t) / WARP.open));
      openEnd(r, g.ax, g.ay, ringOf(w, g), left, time, c);
      openEnd(r, g.bx, g.by, ringOf(w, g), left, time, c);
      // the nests holding it up pulse, so you can see what to attack to close it
      const pulse = 0.5 + 0.5 * Math.sin(time * 6 + g.id);
      for (const id of [g.na, g.nb]) {
        const n = w.nests[id];
        if (n) r.shape(true, n.x, n.y, n.r * (1.5 + 0.25 * pulse), 0, 1, 0, 0.05, c, Math.round(60 + 120 * pulse));
      }
    }
    if (allies && allies[g.p]) {
      // an ally's gate: a small chevron over each end, as over an ally's nest (#410)
      for (const [x, y] of [[g.ax, g.ay], [g.bx, g.by]]) {
        const h = ringOf(w, g) * 1.7, s = 6;
        r.beam(x - s, y - h + s * 0.6, x, y - h, c[0], c[1], c[2], 230, 1.6);
        r.beam(x, y - h, x + s, y - h + s * 0.6, c[0], c[1], c[2], 230, 1.6);
      }
    }
  }
}
