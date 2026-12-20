/**
 * Doorstop (#529): a Shield leaving its line for an enemy nest's ring trails a
 * faint line back toward the nest, so the player sees why it left. Read from
 * the world (World.job, outNest): presentation only, never hashed.
 */
import { Kind } from '../sim/index';
import { onOutNest } from '../sim/outriders';
import type { World } from '../sim/world';
import { MATCH_RGB } from './palette';
import type { Renderer } from './renderer';

/** `a`: the frame's blend from last tick's positions to this tick's */
export function drawDoorstop(r: Renderer, w: World, a: number): void {
  if (!w.rules.jobs) return;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.kind[i] !== Kind.Tank || !w.job[i] || !w.outNest[i] || onOutNest(w, i)) continue;
    const n = w.nests[w.outNest[i] - 1];
    const x = w.px[i] + (w.x[i] - w.px[i]) * a, y = w.py[i] + (w.y[i] - w.py[i]) * a;
    const d = Math.hypot(n.x - x, n.y - y) || 1;
    // From the Shield to the ring's near edge.
    const k = Math.max(0, (d - n.r) / d);
    const c = MATCH_RGB[w.owner[i]];
    r.beam(x, y, x + (n.x - x) * k, y + (n.y - y) * k, c[0], c[1], c[2], 55, 1.2);
  }
}
