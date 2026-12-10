import { WHITE } from '../content/factions';
import { MATCH_RGB } from './palette';
import { ECHO } from '../sim/echoes';
import type { World } from '../sim/world';
import type { Renderer } from './renderer';
import { OMEN_RGB } from './scene';


/**
 * Echoes (#443): each defeated player's wisp, and while an Omen is open, the
 * spots it offers. Everyone sees both. A wisp near a spot hangs a pip of its
 * colour on that spot's ring, so the vote reads at a glance. Loaded with the
 * room chunk, which hands it to the scene (sceneHooks).
 */
export function drawEchoes(r: Renderer, w: World, alpha: number, time: number): void {
  const st = w.echoes;
  if (!st) return;
  const om = st.omen;
  if (om && om.spots.length) {
    const spots = w.events!.spec.dropSpots;
    const R = ECHO.voteRadius;
    // filling up to the drop: the closing ring of the drop's own telegraph comes after
    const fill = Math.min(1, Math.max(0, 1 - (om.at - w.tick - alpha) / ECHO.lead));
    const pips = om.spots.map(() => 0);
    for (const e of st.echoes) {
      // only a wisp its player steered votes (omenVotes)
      if (!e.steered) continue;
      let best = -1, bd = R * R;
      om.spots.forEach((j, i) => {
        const d = (spots[j][0] - e.x) ** 2 + (spots[j][1] - e.y) ** 2;
        if (d < bd) (bd = d, (best = i));
      });
      if (best < 0) continue;
      const [x, y] = spots[om.spots[best]];
      const a = time * 0.8 + pips[best]++ * 0.9;
      r.shape(true, x + Math.cos(a) * (R + 10), y + Math.sin(a) * (R + 10), 5, 7, 1, 0, 0, MATCH_RGB[e.p] ?? WHITE, 235);
    }
    om.spots.forEach((j, i) => {
      const [x, y] = spots[j];
      const beat = 0.5 + 0.5 * Math.sin(time * 2.2 + i * 2.1);
      const lit = pips[i] > 0 ? 1 : 0;
      r.shape(false, x, y, R, 7, 1, 0, 0, OMEN_RGB, Math.round(10 + 12 * beat + 14 * lit));
      r.shape(true, x, y, R, 0, 1, time * 0.25, 0.025, OMEN_RGB, Math.round(70 + 50 * beat + 60 * lit));
      r.shape(true, x, y, R + 4, 0, fill, -Math.PI / 2, 0.03, OMEN_RGB, 150);
      r.shape(true, x, y, 9, 4, 1, time * 0.6 + i, 0.4, OMEN_RGB, 200);
    });
  }
  for (const e of st.echoes) {
    const c = MATCH_RGB[e.p] ?? WHITE;
    const x = e.px + (e.x - e.px) * alpha, y = e.py + (e.y - e.py) * alpha;
    const bob = Math.sin(time * 2.6 + e.p * 1.7);
    const hx = x, hy = y + bob * 2.5;
    // a faint trail behind it while it drifts
    const dx = e.x - e.px, dy = e.y - e.py;
    if (dx || dy) r.beam(hx, hy, hx - dx * 14, hy - dy * 14, c[0], c[1], c[2], 70, 3);
    r.shape(true, hx, hy, 24 + 3 * bob, 7, 1, 0, 0, c, 55);
    r.shape(true, hx, hy, 14, 0, 0.7, time * 1.8 + e.p, 0.14, c, 190);
    r.shape(true, hx, hy, 6.5, 7, 1, 0, 0, WHITE, 240, c, 240);
  }
}
