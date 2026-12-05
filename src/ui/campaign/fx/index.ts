/**
 * Run map effects (#73): the Bloom's living edge (shed spores, tendrils, a
 * pulse, a burst where it swallows a node), your swarm's dots orbiting its
 * node and streaming along a link when it moves, and the node icon styles.
 * Everything here is presentation: pools are fixed typed arrays, so a frame
 * allocates nothing for particles.
 */

import type { RunState } from '../../../campaign/run';
import { BloomField, Spores } from './bloom';
import { iconStyle, resetMapBudget } from './icons';
import { SwarmDots } from './swarm';

export { BLOOM, BloomField, Spores, bloomGapView, tendrils, wobble } from './bloom';
export { battleMapCanvas, battleMarks, cardMap, drawBattleMap, homeOf } from './battleMap';
export { drawIcon, glyph, nodeRadius, sigilCanvas } from './icons';

/** Per-map effect state, kept by the run map between frames. */
export class MapFx {
  readonly spores = new Spores();
  readonly field = new BloomField();
  readonly ghost = new BloomField();
  readonly swarm: SwarmDots;
  readonly style = iconStyle();
  private last = -1;
  /** seconds since the previous frame (capped, so a hidden tab doesn't jump) */
  dt = 0;
  burstDone = false;

  constructor(run: RunState) {
    this.swarm = new SwarmDots(run);
  }

  tick(time: number): void {
    this.dt = this.last < 0 ? 0 : Math.min(0.1, time - this.last);
    this.last = time;
    resetMapBudget();
  }
}
