/** Your swarm on the run map (#73): dots orbiting your node, streaming along a link when it moves. */

import type { RunNode, RunState } from '../../../campaign/run';
import { DEFAULT_ICONS, nodeRadius } from './icons';

const MAX_DOTS = 28;

/** Your swarm's dots: they orbit your node loosely, and stream along a link when you move. */
export class SwarmDots {
  readonly n: number;
  private ang = new Float32Array(MAX_DOTS);
  private spd = new Float32Array(MAX_DOTS);
  private rad = new Float32Array(MAX_DOTS);
  private wob = new Float32Array(MAX_DOTS);
  private march: { from: RunNode; to: RunNode; t0: number } | null = null;

  /** One dot per few in the roster, so a battered swarm looks thinner. */
  constructor(run: RunState) {
    const total = run.broods.reduce((s, b) => s + b.size, 0);
    this.n = Math.max(12, Math.min(MAX_DOTS, Math.round(total / 2)));
    for (let i = 0; i < this.n; i++) {
      const h = (k: number) => Math.abs(Math.sin((i + 1) * k) * 43758.5453) % 1;
      this.ang[i] = h(12.99) * Math.PI * 2;
      this.spd[i] = (0.5 + h(78.23) * 0.9) * (h(3.1) < 0.85 ? 1 : -1);
      this.rad[i] = 24 + h(39.42) * 14;
      this.wob[i] = h(94.67) * Math.PI * 2;
    }
  }

  /** Start streaming to another node; returns the seconds until they arrive. */
  go(from: RunNode, to: RunNode, time: number): number {
    this.march = { from, to, t0: time };
    return 1.15;
  }

  stop(): void {
    this.march = null;
  }

  /** `zoom` is the map's zoom against the default view: the orbit scales with it, but never shrinks inside the node's disc. */
  draw(g: CanvasRenderingContext2D, at: RunNode, time: number, X: (x: number) => number, Y: (y: number) => number, u: number, color: string, zoom = 1, alpha = 1): void {
    const ru = u * zoom;
    const inner = (nodeRadius(at, DEFAULT_ICONS) + 4) * u;
    const dot = u * Math.max(0.55, Math.min(1.6, Math.sqrt(zoom)));
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = color;
    const m = this.march;
    for (let i = 0; i < this.n; i++) {
      const a = this.ang[i] + time * this.spd[i];
      const r = Math.max(inner + (this.rad[i] - 24) * u * 0.4, (this.rad[i] + 3 * Math.sin(time * 1.3 + this.wob[i])) * ru);
      const ox = Math.cos(a) * r, oy = Math.sin(a) * r * 0.85;
      let x = X(at.x) + ox, y = Y(at.y) + oy;
      if (m) {
        // Each dot leaves in turn and eases along the link, bowing out a little.
        const p = Math.max(0, Math.min(1, (time - m.t0 - (i / this.n) * 0.45) / 0.7));
        const e = p * p * (3 - 2 * p);
        const fx = X(m.from.x) + ox, fy = Y(m.from.y) + oy;
        const tx = X(m.to.x) + ox, ty = Y(m.to.y) + oy;
        const dx = tx - fx, dy = ty - fy;
        const len = Math.hypot(dx, dy) || 1;
        const bow = Math.sin(e * Math.PI) * 10 * ru * Math.sin(this.wob[i] * 3);
        x = fx + dx * e - (dy / len) * bow;
        y = fy + dy * e + (dx / len) * bow;
      }
      g.globalAlpha = 0.22 * alpha;
      g.beginPath();
      g.arc(x, y, 4.5 * dot, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 0.95 * alpha;
      g.beginPath();
      g.arc(x, y, 2 * dot, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }
}
