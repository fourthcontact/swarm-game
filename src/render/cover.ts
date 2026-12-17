/**
 * Fortify cover (#469): a fortified Shield takes part of the damage dealt to
 * the dots around it. Show it without text (#295): the Shield glows in its
 * owner's colour, and while a dot in reach is being hit, a thin link runs
 * from that dot to the Shield taking its share. Read from the world and the
 * sim's beam list: presentation only.
 */
import { WHITE, mixRgb } from '../content/factions';
import { Kind, POWER } from '../sim/index';
import { coverer } from '../sim/combat';
import type { World } from '../sim/world';
import { MATCH_RGB } from './palette';
import type { Renderer } from './renderer';

/** at most this many links a frame, so a huge fight stays cheap */
const MAX_LINKS = 160;
/** the glow's radius, in world units: a little past a Shield's own body */
const GLOW = 9;

export function drawCover(r: Renderer, w: World, time: number): void {
  if (POWER.fortifyCover <= 0) return;
  let any = false;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.kind[i] !== Kind.Tank || w.fortify[i] <= w.tick || w.ghost[i]) continue;
    any = true;
    const c = MATCH_RGB[w.owner[i]];
    const breathe = 0.5 + 0.5 * Math.sin(time * 2.4 + i);
    // A soft glow on the Shield itself, not a ring at its reach: a couple
    // hundred reach rings melt into one haze that hides the units.
    r.shape(false, w.x[i], w.y[i], GLOW, 7, 1, 0, 0, mixRgb(c, WHITE, 0.35), Math.round(30 + 25 * breathe));
  }
  if (!any) return;
  // Links from dots under fire to the Shield taking part of it.
  let links = 0;
  for (let k = 0; k < w.beamCount && links < MAX_LINKS; k++) {
    const t = w.beams[k * 2 + 1];
    if (!w.alive[t] || w.kind[t] === Kind.Tank || w.ghost[t] || w.wild[t]) continue;
    const s = coverer(w, t);
    if (s < 0) continue;
    const c = mixRgb(MATCH_RGB[w.owner[s]], WHITE, 0.35);
    r.beam(w.x[t], w.y[t], w.x[s], w.y[s], c[0], c[1], c[2], 160, 1.5);
    links++;
  }
}
