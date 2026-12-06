/**
 * The run map's camera: where it looks and how far it zooms. Pure maths, no DOM,
 * so tests can check it headlessly (#304).
 */
import { MAP_H, MAP_W, type RunState } from '../../campaign/run';

/** Map space to canvas pixels: scale, then offset. */
export interface View {
  s: number;
  ox: number;
  oy: number;
}

/** Where the map is looked at from: a point in map space and a zoom over "whole map fits". */
export interface Cam {
  cx: number;
  cy: number;
  zoom: number;
}

export const ZOOM_MAX = 4;
/** the default zoom shows about this much of the map's width */
export const VIEW_SPAN = 520;

/** The scale that fits the whole map in the canvas. 0 for a canvas with no size. */
export function fitScale(cw: number, ch: number): number {
  const pad = 40;
  return Math.max(0, Math.min(cw / (MAP_W + pad * 2), ch / (MAP_H + pad * 2)));
}

/**
 * The view for a camera, clamping it so the map can't be dragged away.
 * `pad`: canvas pixels at the bottom hidden under a sheet (#272); the map clamps to the part above it.
 * `home`: where a broken camera goes back to (see homePoint); the map's middle if not given.
 */
export function camView(cw: number, ch: number, cam: Cam, pad = 0, home = { x: MAP_W / 2, y: MAP_H / 2 }): View {
  // A camera that went non-finite (#304) would stay that way, since this writes it back:
  // reset it to the home view, so the player is back at the swarm rather than somewhere else.
  if (!Number.isFinite(cam.zoom)) cam.zoom = spanZoom(VIEW_SPAN, cw, ch);
  if (!Number.isFinite(cam.cx)) cam.cx = home.x;
  if (!Number.isFinite(cam.cy)) cam.cy = home.y;
  cam.zoom = Math.max(1, Math.min(ZOOM_MAX, cam.zoom));
  const s = fitScale(cw, ch) * cam.zoom;
  // A canvas with no size (#304): nothing to clamp to, so leave the camera as it is.
  if (s <= 0) return { s, ox: cw / 2, oy: ch / 2 };
  const clamp = (c: number, size: number, span: number) => {
    const half = span / s / 2;
    return half * 2 >= size + 80 ? size / 2 : Math.max(half - 40, Math.min(size + 40 - half, c));
  };
  cam.cx = clamp(cam.cx, MAP_W, cw);
  // Clamp the point at the middle of the visible part, then shift back to the canvas's middle.
  const shift = pad / s / 2;
  cam.cy = clamp(cam.cy - shift, MAP_H, ch - pad) + shift;
  return { s, ox: cw / 2 - cam.cx * s, oy: ch / 2 - cam.cy * s };
}

/** The zoom that shows `span` of the map's width; 1 on a canvas with no size (#304). */
export function spanZoom(span: number, cw: number, ch: number): number {
  const fit = fitScale(cw, ch);
  return fit > 0 ? cw / span / fit : 1;
}

/** Where the home view looks: the swarm, a little ahead toward the heart. */
export function homePoint(run: RunState): { x: number; y: number } {
  const n = run.nodes[run.at];
  return { x: n.x + 90, y: n.y };
}

/** Start zoomed in on the swarm, looking a little ahead toward the heart. */
export function homeCam(run: RunState, cw: number, ch: number): Cam {
  const p = homePoint(run);
  return { cx: p.x, cy: p.y, zoom: spanZoom(VIEW_SPAN, cw, ch) };
}
