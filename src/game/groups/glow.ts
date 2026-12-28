/**
 * The trouble glow (`?groups`, #456): the edge of the screen glows red toward
 * a nest of yours off screen that is losing control, stronger the nearer it is
 * to falling. It reads the attack alerts (#523), whose markers say where; this
 * says how long you have. The camera never moves for it.
 */
import type { Nest, World } from '../../sim/world';
import type { Alert } from '../alerts';
import { edgeAt, type Edge } from '../view/markers';
import type { Bounds } from './layout';

/** Glows at once: the worst. */
export const GLOWS = 2;

/**
 * How strongly the glow for a nest shows, 0..1, by the control it has left:
 * nothing until GLOW_AT (the alert's marker covers a visit that comes to
 * little), then up from zero as it falls, the faster at first, so a half-lost nest is plain to see. `life` fades it once the attack is over.
 */
export function glowOf(control: number, life: number): number {
  return life * Math.max(0, Math.min(1, (GLOW_AT - control) / GLOW_AT)) ** 0.7;
}

/** The control a nest starts to glow at. */
export const GLOW_AT = 0.85;

/** How fast a glow of strength k beats, radians a second: a slow swell, quicker as the nest falls. */
export const beatOf = (k: number): number => 2.2 + 6 * k;

/**
 * The nest an alert glows for, or null: of those it covers that are still
 * `me`'s and pass `off` (off screen), the one that glows strongest, with `life`
 * how much of each is left. Not the alert's own nest: once that has fallen, or
 * been left alone, it stays the alert's, while the raid is on the next one.
 */
export function worstOf(w: World, a: Pick<Alert, 'nests'>, me: number, off: (n: Nest) => boolean, life: (n: Nest) => number): { nest: Nest; k: number } | null {
  let worst: { nest: Nest; k: number } | null = null;
  for (const id of a.nests) {
    const n = w.nests[id];
    if (n.owner !== me || !off(n)) continue;
    const k = glowOf(n.control, life(n));
    if (k > (worst?.k ?? 0)) worst = { nest: n, k };
  }
  return worst;
}

const edge: Edge = { x: 0, y: 0, dx: 0, dy: 0, rot: 0 };

/** Where on the rim of `view` (CSS px) the glow for a nest at (sx, sy) sits, and whether that's a side (left or right) rim; null while the nest is in view. */
export function glowAt(view: Bounds, sx: number, sy: number): { x: number; y: number; side: boolean } | null {
  const vw = view.r - view.l, vh = view.b - view.t;
  if (!edgeAt(vw, vh, sx - view.l, sy - view.t, edge, 0)) return null;
  return { x: edge.x + view.l, y: edge.y + view.t, side: Math.abs(edge.dx) * vh > Math.abs(edge.dy) * vw };
}
