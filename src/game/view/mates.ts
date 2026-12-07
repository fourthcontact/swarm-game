/**
 * Where tags go on the map at the start of a match: your YOU tag (#235) and
 * your teammates' name tags (#410), so a team knows where each of them starts.
 */
import type { Camera } from '../../render/camera';
import { NEUTRAL } from '../../sim/index';
import type { Nest, World } from '../../sim/world';
import type { EdgeMarkers } from './markers';

/** A tag's place on screen (CSS px): above or below its nest, or inside its edge arrow when off screen. */
export interface TagSpot {
  x: number;
  y: number;
  tx: number;
  ty: number;
  place: 'above' | 'below' | 'edge';
}

/** Where the tag for nest `n` sits now. `pt` is scratch for the camera transform. */
export function tagSpot(camera: Camera, markers: EdgeMarkers, dpr: number, n: Nest, pt: Float64Array): TagSpot {
  const e = markers.edgeOf(n.x, n.y);
  if (e) {
    // a little in from the arrow, toward the middle
    const len = Math.hypot(e.dx, e.dy) || 1;
    const step = 30 * dpr;
    return { x: n.x, y: n.y, tx: (e.x - (e.dx / len) * step) / dpr, ty: (e.y - (e.dy / len) * step) / dpr, place: 'edge' };
  }
  const p = camera.toScreenInto(n.x, n.y, pt);
  const sx = p[0] / dpr, sy = p[1] / dpr, sr = (n.r * camera.zoom) / dpr;
  const above = sy - sr - 8;
  // Below the nest when above would sit under the top bar, or the start banner just under it (#410).
  return above > camera.inset.top / dpr + 24 ? { x: n.x, y: n.y, tx: sx, ty: above, place: 'above' } : { x: n.x, y: n.y, tx: sx, ty: sy + sr + 8, place: 'below' };
}

/** A faction's home: its capital, else its first nest. */
export function homeOf(w: World, f: number): Nest | undefined {
  const mine = w.nests.filter((n) => n.owner === f);
  return mine.find((n) => n.capital) ?? mine[0];
}

/** Each teammate's home nest at the start (#410), by faction id. Empty outside a team match, or when watching. */
export function mateHomes(w: World, human: number): { f: number; nest: number }[] {
  if (human < 0) return [];
  const out: { f: number; nest: number }[] = [];
  for (const fac of w.factions) {
    const f = fac.id;
    if (!fac.active || f === human || f === NEUTRAL || w.teamOf[f] !== w.teamOf[human]) continue;
    const n = homeOf(w, f);
    if (n) out.push({ f, nest: n.id });
  }
  return out;
}
