/**
 * What the run map's screen keeps between frames (#334), and the Bloom's
 * advance played when the map opens after a turn.
 */

import { revealed, type RunState } from '../../../campaign/run';
import type { TourMark } from '../../../campaign/tour';
import type { Cam, View } from '../../mapcam';
import type { Flight } from './camera';

export interface MapIntro {
  /** the Bloom time before this turn, to animate it growing */
  from: number;
  /** nodes it swallowed this turn */
  fresh: number[];
  /** seconds to wait before playing it: the screen is still fading in (#299) */
  delay?: number;
}

export interface MapState {
  /** the node whose card is open */
  selected: number | null;
  /** the node under the mouse */
  hover: number | null;
  /** the last frame's view, for hit tests and zooming */
  view: View;
  /** null until the canvas has a size (#304) */
  cam: Cam | null;
  fly: Flight | null;
  /** Input since the last drawn frame (a wheel zoom, a new hover): draw the next frame, idle or not (#386). */
  poked: boolean;
  /** the nodes you know about */
  readonly known: Set<number>;
  /** What the map shows: what you know, plus the tour's peeks; a new set only when they change (#386). */
  shown: ReadonlySet<number>;
  /** rings around what the tour step is about */
  marks: TourMark[];
  /** nodes the Bloom swallowed this turn */
  readonly fresh: Set<number>;
}

export function mapState(run: RunState, intro: MapIntro | null): MapState {
  const known = revealed(run);
  return {
    selected: null,
    hover: null,
    view: { s: 1, ox: 0, oy: 0 },
    cam: null,
    fly: null,
    poked: false,
    known,
    shown: known,
    marks: [],
    fresh: new Set(intro?.fresh ?? []),
  };
}

/** How long the Bloom's advance plays (s). */
export const ANIM = 1.4;

/**
 * The Bloom's advance at `it` seconds into it: `k` how far it has grown (0..1),
 * `bloomT` the Bloom time to draw, `freshT` how far the swallowed nodes have gone under (0..1).
 */
export function introFrame(intro: MapIntro | null, it: number, bloomTime: number): { k: number; bloomT: number; freshT: number } {
  if (!intro) return { k: 1, bloomT: bloomTime, freshT: 1 };
  const k = Math.max(0, Math.min(1, it / ANIM));
  const ease = k * k * (3 - 2 * k);
  return { k, bloomT: intro.from + (bloomTime - intro.from) * ease, freshT: Math.max(0, Math.min(1, (it - ANIM * 0.5) / ANIM)) };
}
