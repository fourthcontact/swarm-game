/**
 * Where the fighting is (#456), on a coarse grid. r: the killing now, which rises
 * fast and cools in a second or two. g: the haze it raises, which spreads, drifts
 * downwind and thins over some twenty seconds.
 */
import type { World } from '../sim/world';
import { MapTex } from './ground';

const CELL = 8;
const EVERY = 0.1;
/** seconds for the haze to thin to a third */
const THIN = 20;

export class Front {
  readonly map: MapTex;
  readonly span: [number, number] = [1, 1];
  private heat = new Float32Array(1);
  private haze = new Float32Array(1);
  private next = new Float32Array(1);
  private out = new Uint8Array(4);
  private cols = 1;
  private rows = 1;
  private since = 0;
  private fresh = true;

  constructor(gl: WebGL2RenderingContext) {
    this.map = new MapTex(gl);
  }

  reset(): void {
    this.heat.fill(0);
    this.haze.fill(0);
    this.fresh = true;
  }

  /** This frame's deaths and blasts raise haze at once. */
  tap(w: World): void {
    for (let k = 0; k < w.deaths.length; k += 4) this.raise(this.haze, w.deaths[k], w.deaths[k + 1], 26, 0.09);
    for (const e of w.fx) if (e.type === 'nova' || e.type === 'barrageHit') this.raise(this.haze, e.x, e.y, e.r * 1.2, 0.9);
  }

  private raise(m: Float32Array, x: number, y: number, r: number, v: number): void {
    const { cols, rows } = this, gx = x / CELL, gy = y / CELL, R = r / CELL;
    for (let cy = Math.max(0, Math.ceil(gy - R)); cy <= Math.min(rows - 1, gy + R); cy++) for (let cx = Math.max(0, Math.ceil(gx - R)); cx <= Math.min(cols - 1, gx + R); cx++) {
      const d = ((cx - gx) ** 2 + (cy - gy) ** 2) / (R * R), k = cy * cols + cx;
      if (d < 1) m[k] = Math.min(1.4, m[k] + v * (1 - d));
    }
  }

  /** True when it did its work this frame. */
  update(w: World, dt: number, paused: boolean): boolean {
    const c = Math.ceil(w.width / CELL) + 1, q = Math.ceil(w.height / CELL) + 1;
    if (c !== this.cols || q !== this.rows) {
      this.cols = c;
      this.rows = q;
      this.heat = new Float32Array(c * q);
      this.haze = new Float32Array(c * q);
      this.next = new Float32Array(c * q);
      this.out = new Uint8Array(c * q * 4);
      this.span[0] = c * CELL;
      this.span[1] = q * CELL;
      this.fresh = true;
    }
    if (this.fresh) {
      // arriving in the middle of a fight: as if it had been burning a while
      this.fresh = false;
      for (let k = 0; k < 28; k++) this.step(w, 0.25);
      this.put();
      return true;
    }
    if (paused) return false;
    this.since += dt;
    if (this.since < EVERY) return false;
    this.step(w, this.since);
    this.since = 0;
    this.put();
    return true;
  }

  private step(w: World, dt: number): void {
    const { heat, cols, rows } = this;
    const cool = Math.exp(-dt / 1.3), thin = Math.exp(-dt / THIN);
    for (let k = 0; k < heat.length; k++) heat[k] *= cool;
    for (let k = 0; k < w.beamCount; k++) {
      const s = w.beams[k * 2], t = w.beams[k * 2 + 1];
      const ax = s < 0 ? w.nests[-s - 1].x : w.x[s], ay = s < 0 ? w.nests[-s - 1].y : w.y[s];
      // between the two of them, nearer the one being hit
      const x = ax + (w.x[t] - ax) * 0.72, y = ay + (w.y[t] - ay) * 0.72, cx = Math.round(x / CELL), cy = Math.round(y / CELL);
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        const gx = cx + i, gy = cy + j;
        if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) continue;
        heat[gy * cols + gx] = Math.min(1.4, heat[gy * cols + gx] + dt * 1.1 * Math.exp(-(i * i + j * j) * 0.6));
      }
      this.raise(this.haze, x, y, 46, dt * 0.030);
    }
    // spread to the neighbors, more to one side: that is the wind
    const a = this.haze, b = this.next, m = Math.min(0.2, dt * 1.1), left = m * 1.5, right = m * 0.5, up = m * 0.75, down = m * 1.25, keep = 1 - 4 * m;
    for (let y = 0; y < rows; y++) for (let x = 0, k = y * cols; x < cols; x++, k++) {
      b[k] = thin * (a[k] * keep + (x ? a[k - 1] : 0) * left + (x < cols - 1 ? a[k + 1] : 0) * right + (y ? a[k - cols] : 0) * up + (y < rows - 1 ? a[k + cols] : 0) * down);
    }
    this.haze = b;
    this.next = a;
  }

  private put(): void {
    const { heat, haze, out } = this;
    for (let k = 0, o = 0; k < heat.length; k++, o += 4) {
      out[o] = Math.min(255, heat[k] * 200);
      out[o + 1] = Math.min(255, haze[k] * 200);
    }
    this.map.put(out, this.cols, this.rows);
  }
}
