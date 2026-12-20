/**
 * Spear siege (#468): a Spear with no unit to shoot drains the enemy nest in
 * its range. Show the shot, not a label (#295): a flickering beam in the
 * Spear's colour to the near edge of the nest's ring, and a spark where it
 * lands. Same pick as the sim (siegeNest), read from the world: presentation only.
 * A Spear firing on the march (#529, marchNest) draws the same shot, fainter.
 */
import { WHITE, mixRgb } from '../content/factions';
import { Kind, NEUTRAL, SPEAR_SIEGE, UNIT_RETREAT } from '../sim/index';
import { siegeNest } from '../sim/nests';
import { marchNest } from '../sim/jobs';
import type { World } from '../sim/world';
import { MATCH_RGB } from './palette';
import type { Renderer } from './renderer';

const SPARK = [255, 240, 220];

/** `a`: the frame's blend from last tick's positions to this tick's */
export function drawSpearSiege(r: Renderer, w: World, a: number, frame: number): void {
  // Nothing fires before GO (#235).
  if (!w.rules.siege || SPEAR_SIEGE.drain <= 0 || w.tick <= w.opening) return;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.kind[i] !== Kind.Lancer || w.tgt[i] >= 0 || w.ghost[i] || w.wild[i]) continue;
    const f = w.owner[i];
    if (f === NEUTRAL || w.state[i] === UNIT_RETREAT) continue;
    let id = siegeNest(w, i), dim = 1;
    if (id < 0) (id = marchNest(w, i)), (dim = 0.55);
    if (id < 0) continue;
    const n = w.nests[id];
    const x = w.px[i] + (w.x[i] - w.px[i]) * a, y = w.py[i] + (w.y[i] - w.py[i]) * a;
    const d = Math.hypot(n.x - x, n.y - y) || 1;
    // Land on the ring's near edge, or the middle when the Spear stands on the nest.
    const k = d > n.r ? (d - n.r * 0.85) / d : 0.5;
    const tx = x + (n.x - x) * k, ty = y + (n.y - y) * k;
    // Shots come in beats, staggered by slot, so a line of Spears ripples instead of strobing.
    const beat = ((frame + i * 7) & 15) / 15;
    const c = mixRgb(MATCH_RGB[f], WHITE, 0.25);
    r.beam(x, y, tx, ty, c[0], c[1], c[2], Math.round((90 + 140 * (1 - beat)) * dim), 2.2);
    if (beat < 0.35) r.shape(false, tx, ty, 2.5 + 10 * (0.35 - beat), 7, 1, 0, 0, SPARK, Math.round(220 * (1 - beat / 0.35) * dim));
  }
}
