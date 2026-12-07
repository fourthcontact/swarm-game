/**
 * Warp gates (#407): drawn from the world's gates each frame, in the caster's
 * colour. During the wind-up a thread of light runs from each anchor nest to
 * its end and coils into a ring that contracts and brightens, and a mote flies
 * from the entry to the exit. Open, each end is a bright spinning ring whose
 * arc counts down the time left, and the anchor nests pulse. Client only.
 *
 * A map's fixed gate (#408) is always open: each end in the colour of whoever
 * holds its nest (grey while neutral), bright and turning where your team can
 * go in, dim where it can't, with a chevron pointing at the other end.
 */
import { FACTION_RGB, WHITE, mixRgb, type RGB } from '../content/factions';
import { WARP } from '../sim/constants';
import type { Gate } from '../sim/gates';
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
  const R = WARP.ring * (2.2 - 1.2 * coil);
  r.shape(true, x, y, R, 0, coil, -time * 4, 0.08, c, Math.round(60 + 120 * coil));
  swirl(r, x, y, R * 0.85, 3 + Math.round(coil * 4), time * (2 + 6 * coil) + g.id, c, Math.round(90 + 120 * coil), 1.6);
}

/** One end of an open gate: a bright spinning ring whose arc is the time left. Both ends are alike: it goes both ways. */
function openEnd(r: Renderer, x: number, y: number, left: number, time: number, c: RGB): void {
  const R = WARP.ring;
  r.shape(true, x, y, R * 1.25, 7, 1, 0, 0, c, 26);
  r.shape(true, x, y, R, 0, left, 0, 0.1, mixRgb(c, WHITE, 0.25), 235);
  r.shape(true, x, y, R * 0.72, 0, 1, 0, 0.05, c, 110);
  swirl(r, x, y, R * 0.8, 6, time * 5, c, 170, 1.8);
}

const GREY: RGB = [150, 156, 176];

/** One end of a fixed gate (#408): its nest's colour, lit if the viewer's team holds it, and a chevron toward the other end (ox, oy). */
function fixedEnd(r: Renderer, w: World, nest: number, x: number, y: number, ox: number, oy: number, seed: number, time: number, allies: Uint8Array | null): void {
  const n = w.nests[nest];
  const owner = n ? n.owner : -1;
  const c = FACTION_RGB[owner] ?? GREY;
  const lit = !!allies && owner >= 0 && !!allies[owner];
  const a = lit ? 1 : 0.55;
  const R = WARP.ring;
  // a faint tether to the nest that holds it
  if (n) r.beam(n.x, n.y, x, y, c[0], c[1], c[2], Math.round(50 * a), 1.2);
  r.shape(true, x, y, R * 1.25, 7, 1, 0, 0, c, Math.round(22 * a));
  r.shape(true, x, y, R, 0, 1, 0, 0.1, mixRgb(c, WHITE, 0.2), Math.round(200 * a));
  swirl(r, x, y, R * 0.8, 5, lit ? time * 3 + seed : seed, c, Math.round(150 * a), 1.6);
  // where it leads
  const dx = ox - x, dy = oy - y, d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
  const ux = dx / d, uy = dy / d, h = R * 1.55, s = 5;
  const tx = x + ux * h, ty = y + uy * h;
  r.beam(tx - ux * s - uy * s, ty - uy * s + ux * s, tx, ty, c[0], c[1], c[2], Math.round(210 * a), 1.6);
  r.beam(tx - ux * s + uy * s, ty - uy * s - ux * s, tx, ty, c[0], c[1], c[2], Math.round(210 * a), 1.6);
}

/**
 * Every gate in play. `alpha`: the render's sub-tick, for a smooth wind-up;
 * `allies`: factions on the viewer's team (their gates wear the ally chevron).
 */
export function drawGates(r: Renderer, w: World, alpha: number, time: number, allies: Uint8Array | null): void {
  if (!w.gates.length) return;
  const t = w.tick + alpha;
  for (const g of w.gates) {
    if (g.fixed) {
      fixedEnd(r, w, g.na, g.ax, g.ay, g.bx, g.by, g.id, time, allies);
      fixedEnd(r, w, g.nb, g.bx, g.by, g.ax, g.ay, g.id + 0.5, time, allies);
      continue;
    }
    const c = FACTION_RGB[g.p] ?? WHITE;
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
      openEnd(r, g.ax, g.ay, left, time, c);
      openEnd(r, g.bx, g.by, left, time, c);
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
        const h = WARP.ring * 1.7, s = 6;
        r.beam(x - s, y - h + s * 0.6, x, y - h, c[0], c[1], c[2], 230, 1.6);
        r.beam(x, y - h, x + s, y - h + s * 0.6, c[0], c[1], c[2], 230, 1.6);
      }
    }
  }
}
