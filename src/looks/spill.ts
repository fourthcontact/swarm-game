/**
 * Whose light falls where (#456): a coarse grid of the living, by color. The
 * strongest color wins a cell, by its lead over the next, so colors never mix
 * and the ground goes dark where two meet: that dark line is the front.
 */
import { MATCH_RGB } from '../render/palette';
import { NEUTRAL } from '../sim/constants';
import type { World } from '../sim/world';
import { MapTex } from './ground';

const CELL = 16;

export class Spill {
  readonly map: MapTex;
  /** the texture's size in map units */
  readonly span: [number, number] = [1, 1];
  private cols = 0;
  private rows = 0;
  private by: Float32Array[] = [];
  private tmp = new Float32Array(1);
  private now = new Float32Array(1);
  private out = new Uint8Array(4);
  private since = 1;

  constructor(gl: WebGL2RenderingContext) {
    this.map = new MapTex(gl);
  }

  /** True when it did its work this frame. */
  update(w: World, dt: number, every: number): boolean {
    this.since += dt;
    if (this.since < every) return false;
    this.since = 0;
    const cols = Math.ceil(w.width / CELL) + 1, rows = Math.ceil(w.height / CELL) + 1, n = cols * rows;
    if (cols !== this.cols || rows !== this.rows) {
      this.cols = cols;
      this.rows = rows;
      this.by = Array.from({ length: NEUTRAL }, () => new Float32Array(n));
      this.tmp = new Float32Array(n);
      this.now = new Float32Array(n * 4);
      this.out = new Uint8Array(n * 4);
      this.span[0] = cols * CELL;
      this.span[1] = rows * CELL;
    }
    const seats = w.factions.filter((f) => f.active && f.id < NEUTRAL).map((f) => f.id);
    for (const f of seats) this.by[f].fill(0);
    const put = (f: number, x: number, y: number, v: number) => {
      if (f < 0 || f >= NEUTRAL) return;
      const gx = x / CELL, gy = y / CELL, cx = Math.floor(gx), cy = Math.floor(gy);
      if (cx < 0 || cy < 0 || cx >= cols - 1 || cy >= rows - 1) return;
      const fx = gx - cx, fy = gy - cy, k = cy * cols + cx, b = this.by[f];
      b[k] += v * (1 - fx) * (1 - fy);
      b[k + 1] += v * fx * (1 - fy);
      b[k + cols] += v * (1 - fx) * fy;
      b[k + cols + 1] += v * fx * fy;
    };
    for (let i = 0; i < w.n; i++) if (w.alive[i] && !w.wild[i]) put(w.owner[i], w.x[i], w.y[i], 1);
    for (const q of w.nests) put(q.owner, q.x, q.y, (7 + 6 * q.level) * Math.max(0.25, q.control));
    for (let k = 0; k < w.beamCount; k++) {
      const s = w.beams[k * 2], t = w.beams[k * 2 + 1];
      if (s >= 0) put(w.owner[s], (w.x[s] + w.x[t]) / 2, (w.y[s] + w.y[t]) / 2, 0.8);
    }
    for (const f of seats) for (let p = 0; p < 2; p++) this.blur(this.by[f]);
    const { now, out } = this;
    for (let k = 0; k < n; k++) {
      let top = 0, next = 0, who = -1, all = 0;
      for (const f of seats) {
        const v = this.by[f][k];
        all += v;
        if (v > top) (next = top), (top = v), (who = f);
        else if (v > next) next = v;
      }
      if (all === 0 && now[k * 4 + 3] < 1) {
        // nobody near, and nothing left to fade: most of the map
        for (let q = 0; q < 4; q++) now[k * 4 + q] = out[k * 4 + q] = 0;
        continue;
      }
      const lead = top > 0 ? (top - next) / (top + next) : 0;
      const lit = 255 * (1 - Math.exp(-top * 1.5)) * Math.min(1, lead * 1.7);
      const c = who >= 0 ? MATCH_RGB[who] : null, o = k * 4;
      for (let q = 0; q < 3; q++) now[o + q] += ((c ? c[q] / 255 : 0) * lit - now[o + q]) * 0.35;
      now[o + 3] += (255 * (1 - Math.exp(-all * 2.2)) - now[o + 3]) * 0.35;
      for (let q = 0; q < 4; q++) out[o + q] = now[o + q];
    }
    this.map.put(out, cols, rows);
    return true;
  }

  /** A 1-2-1 blur both ways. */
  private blur(a: Float32Array): void {
    const { cols, rows, tmp } = this;
    for (let y = 0; y < rows; y++) for (let x = 0, k = y * cols; x < cols; x++, k++) tmp[k] = (a[x ? k - 1 : k] + 2 * a[k] + a[x < cols - 1 ? k + 1 : k]) / 4;
    for (let y = 0; y < rows; y++) for (let x = 0, k = y * cols; x < cols; x++, k++) a[k] = (tmp[y ? k - cols : k] + 2 * tmp[k] + tmp[y < rows - 1 ? k + cols : k]) / 4;
  }
}
