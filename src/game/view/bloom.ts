/**
 * The Bloom's nests as the client draws them (#94): their growth eases toward
 * who holds them, they swell when a wave is born, and the heart sheds spores
 * in its last phase. Client only. Split out of gameView.ts in #338.
 */
import type { Particles } from '../../render/particles';
import { BLOOM_GLOW, bloomNestMask, growthTarget, type BloomView } from '../../render/bloom';
import type { World } from '../../sim/world';

export class BloomFx {
  /** which nests are the Bloom's (null until the first update) */
  private mask: Uint8Array | null = null;
  /** their growth and swell, for the scene; null when the map has no Bloom */
  view: BloomView | null = null;
  private shedAt = 0;

  constructor(private readonly particles: Particles) {}

  update(w: World, dt: number, time: number): void {
    if (!this.mask) {
      const m = (this.mask = bloomNestMask(w));
      if (m.some((v) => v)) {
        this.view = { growth: new Float32Array(m.length), swell: new Float32Array(m.length).fill(-1) };
        for (let id = 0; id < m.length; id++) this.view.growth[id] = growthTarget(w, id, m);
      }
    }
    const v = this.view;
    if (v) {
      for (let id = 0; id < v.growth.length; id++) {
        const t = growthTarget(w, id, this.mask);
        const g = v.growth[id];
        // It withers fast when taken, and creeps back slowly.
        v.growth[id] = g + (t - g) * Math.min(1, dt * (t > g ? 0.5 : 1.6));
      }
    }
    const h = w.heart;
    if (h && !h.slain && h.phase >= 2 && time - this.shedAt > 0.12) {
      this.shedAt = time;
      const a = Math.random() * Math.PI * 2;
      this.particles.burst(h.x + Math.cos(a) * 30, h.y + Math.sin(a) * 30, BLOOM_GLOW, 1, 30, 2.6, 2.4, 0.5);
    }
  }

  /** A wave born at a Bloom nest: it swells and puffs spores. */
  swell(w: World, x: number, y: number, now: number): void {
    const v = this.view;
    if (!v) return;
    for (let id = 0; id < v.growth.length; id++) {
      const n = w.nests[id];
      if (!this.mask![id] || (n.x - x) ** 2 + (n.y - y) ** 2 > (n.r * 3) ** 2) continue;
      v.swell[id] = now;
      this.particles.burst(n.x, n.y, BLOOM_GLOW, 14, 70, 2.6, 1.4, 1.2);
    }
  }
}
