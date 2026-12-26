/**
 * The trouble glow (`?groups`, #456): the edge of the screen glows red toward
 * a nest of yours off screen that is losing control, stronger the nearer it is
 * to falling. It reads the attack alerts (#523), whose markers say where; this
 * says how long you have. The camera never moves for it.
 */
import { edgeAt, type Edge } from '../view/markers';
import type { Bounds } from './layout';

/** Glows at once: the worst. */
export const GLOWS = 2;

/**
 * How strongly the glow for a nest shows, 0..1, by the control it has left:
 * nothing until some is gone (the alert's marker covers a mere visit), then up
 * as it falls. `life` is its alert's, which fades once the attack is over.
 */
export function glowOf(control: number, life: number): number {
  return control > 0.98 ? 0 : life * Math.min(1, 0.25 + 0.75 * (1 - control));
}

const edge: Edge = { x: 0, y: 0, dx: 0, dy: 0, rot: 0 };

/** Where on the rim of `view` (CSS px) the glow for a nest at (sx, sy) sits, and whether that's a side (left or right) rim; null while the nest is in view. */
export function glowAt(view: Bounds, sx: number, sy: number): { x: number; y: number; side: boolean } | null {
  const vw = view.r - view.l, vh = view.b - view.t;
  if (!edgeAt(vw, vh, sx - view.l, sy - view.t, edge, 0)) return null;
  return { x: edge.x + view.l, y: edge.y + view.t, side: Math.abs(edge.dx) * vh > Math.abs(edge.dy) * vw };
}
