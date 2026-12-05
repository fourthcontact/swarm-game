/**
 * The run map's camera (#334): drag, pinch and wheel zoom, tour flights, and
 * which node a point on the canvas hits. Points are canvas pixels.
 */

import type { RunState } from '../../../campaign/run';
import type { Cam, View } from '../../mapcam';

/** Where the camp symbol sits from the current node, in node radii (both axes). */
export const CAMP_AT = 1.75;

/** A camera flight's length (ms). */
export const FLY = 700;

/** A camera flight: from, to, start time (ms). */
export interface Flight {
  from: Cam;
  to: Cam;
  t0: number;
}

/**
 * Zoom `cam` by `factor` about (px, py), keeping the map point under it where it is.
 * `viewOf` is the view the zoomed camera gives.
 */
export function zoomAbout(cam: Cam, view: View, px: number, py: number, factor: number, viewOf: (cam: Cam) => View): void {
  // A view with no scale (#304) has no map point under the pointer.
  if (view.s <= 0) return;
  const mx = (px - view.ox) / view.s, my = (py - view.oy) / view.s;
  cam.zoom *= factor;
  const v = viewOf(cam);
  if (v.s <= 0) return;
  cam.cx += mx - (px - v.ox) / v.s;
  cam.cy += my - (py - v.oy) / v.s;
}

/** Move `cam` along a flight at time `now` (ms); `still` (reduced motion) jumps to the end. True once it has landed. */
export function flyStep(cam: Cam, fly: Flight, now: number, still: boolean): boolean {
  const t = still ? 1 : Math.min(1, (now - fly.t0) / FLY);
  const e = t * t * (3 - 2 * t);
  // Zoom moves in log space, so zooming in and out feel alike.
  cam.cx = fly.from.cx + (fly.to.cx - fly.from.cx) * e;
  cam.cy = fly.from.cy + (fly.to.cy - fly.from.cy) * e;
  cam.zoom = fly.from.zoom * Math.pow(fly.to.zoom / fly.from.zoom, e);
  return t >= 1;
}

/**
 * The node under canvas point `p`, among those in `known`: the camp symbol beside
 * your node counts as your node. `dpr` is the canvas's pixels per CSS pixel.
 */
export function pickNode(run: RunState, known: ReadonlySet<number>, view: View, p: { x: number; y: number }, dpr: number): number | null {
  let best: number | null = null, bestD = (30 * dpr) ** 2;
  const here = run.nodes[run.at];
  const off = 12 * CAMP_AT * dpr;
  if ((view.ox + here.x * view.s + off - p.x) ** 2 + (view.oy + here.y * view.s - off - p.y) ** 2 < (16 * dpr) ** 2) return run.at;
  for (const n of run.nodes) {
    if (!known.has(n.id)) continue;
    const d = (view.ox + n.x * view.s - p.x) ** 2 + (view.oy + n.y * view.s - p.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = n.id;
    }
  }
  return best;
}

export interface Gestures {
  /** A finger or button is down on the map. */
  readonly held: boolean;
}

/**
 * The map's pointer input: one finger or the mouse drags the map, a tap selects,
 * the wheel or a pinch zooms. A mouse moving with no button down hovers.
 */
export function mapGestures(
  c: HTMLCanvasElement,
  h: {
    /** canvas pixels per CSS pixel */
    dpr: () => number;
    pan: (dx: number, dy: number) => void;
    zoom: (px: number, py: number, factor: number) => void;
    hover: (p: { x: number; y: number }) => void;
    tap: (p: { x: number; y: number }) => void;
    /** a wheel zoom: draw the next frame */
    poke: () => void;
  },
): Gestures {
  const local = (e: { clientX: number; clientY: number }) => {
    const r = c.getBoundingClientRect();
    return { x: (e.clientX - r.left) * h.dpr(), y: (e.clientY - r.top) * h.dpr() };
  };
  const pointers = new Map<number, { x: number; y: number }>();
  let dragged = false;
  let downAt = { x: 0, y: 0 };
  let pinch = 0;
  c.addEventListener('pointerdown', (e) => {
    c.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 1) {
      dragged = false;
      downAt = local(e);
    } else {
      dragged = true;
      const [a, b] = [...pointers.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  c.addEventListener('pointermove', (e) => {
    const p = local(e);
    const prev = pointers.get(e.pointerId);
    if (!prev) {
      if (e.pointerType === 'mouse') h.hover(p);
      return;
    }
    pointers.set(e.pointerId, p);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch > 0) h.zoom((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch);
      pinch = d;
      return;
    }
    if (!dragged && Math.hypot(p.x - downAt.x, p.y - downAt.y) < 8 * h.dpr()) return;
    dragged = true;
    c.style.cursor = 'grabbing';
    h.pan(p.x - prev.x, p.y - prev.y);
  });
  c.addEventListener('pointerup', (e) => {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size > 0) return;
    c.style.cursor = '';
    pinch = 0;
    if (!dragged) h.tap(local(e));
  });
  c.addEventListener('pointercancel', (e) => {
    pointers.delete(e.pointerId);
    pinch = 0;
  });
  c.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      h.poke();
      const p = local(e);
      h.zoom(p.x, p.y, Math.exp(-e.deltaY * 0.0015));
    },
    { passive: false },
  );
  return {
    get held() {
      return pointers.size > 0;
    },
  };
}
