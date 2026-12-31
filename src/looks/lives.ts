/** How alive each color is, 1..0: a color that is out drains from the ground over a few seconds (#456). */
import { MATCH_RGB } from '../render/palette';
import { NEUTRAL } from '../sim/constants';
import type { World } from '../sim/world';

const DRAIN = 8;

export class Lives {
  readonly life = new Float32Array(NEUTRAL + 1).fill(1);
  private seen: World | null = null;

  update(w: World, dt: number): void {
    const jump = w !== this.seen;
    this.seen = w;
    for (const f of w.factions) {
      if (!f.active || f.id >= NEUTRAL) continue;
      if (!f.eliminated) this.life[f.id] = 1;
      else this.life[f.id] = jump ? 0 : Math.max(0, this.life[f.id] - dt / DRAIN);
    }
  }

  /** A faction's color as it is now on the ground, 0..255, toward `to` as it dies. */
  rgb(f: number, to: readonly number[], out: number[]): number[] {
    const c = MATCH_RGB[f] ?? to, k = this.life[f] ?? 1;
    for (let q = 0; q < 3; q++) out[q] = to[q] + (c[q] - to[q]) * k;
    return out;
  }
}
