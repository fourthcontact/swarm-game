/**
 * Dots grouped by alpha step, filled one path per step (#386). The same picture as a
 * `Path2D` per step, but the buffers are kept between frames, so a frame allocates nothing.
 */
export class DotBuckets {
  private x = new Float64Array(256);
  private y = new Float64Array(256);
  private r = new Float64Array(256);
  private k = new Uint8Array(256);
  private order = new Int32Array(256);
  private readonly count: Int32Array;
  private n = 0;

  /** `steps`: alpha steps above zero; a dot in step `k` is filled at alpha `k / steps`. */
  constructor(readonly steps = 40) {
    this.count = new Int32Array(steps + 2);
  }

  /** How many dots the buffers hold before they grow. */
  get capacity(): number {
    return this.x.length;
  }

  clear(): void {
    this.n = 0;
  }

  /** A dot at alpha step `k` (0..steps; rounded and clamped). */
  add(k: number, x: number, y: number, r: number): void {
    if (this.n === this.x.length) this.grow();
    const i = this.n++;
    this.x[i] = x;
    this.y[i] = y;
    this.r[i] = r;
    this.k[i] = Math.max(0, Math.min(this.steps, Math.round(k)));
  }

  /** Fill every step that has dots, in step order and in the order they were added; leaves alpha at 1. */
  fill(g: CanvasRenderingContext2D): void {
    const { count, order, n } = this;
    // A counting sort by step: stable, so each step's path is built in the order the dots came.
    count.fill(0);
    for (let i = 0; i < n; i++) count[this.k[i] + 1]++;
    for (let s = 1; s < count.length; s++) count[s] += count[s - 1];
    for (let i = 0; i < n; i++) order[count[this.k[i]]++] = i;
    // count[s] now ends step s; step 0 is invisible, so it is skipped.
    let at = count[0];
    for (let s = 1; s <= this.steps; s++) {
      const end = count[s];
      if (end === at) continue;
      g.beginPath();
      for (; at < end; at++) {
        const i = order[at], r = this.r[i];
        g.moveTo(this.x[i] + r, this.y[i]);
        g.arc(this.x[i], this.y[i], r, 0, Math.PI * 2);
      }
      g.globalAlpha = s / this.steps;
      g.fill();
    }
    g.globalAlpha = 1;
  }

  private grow(): void {
    const m = this.x.length * 2;
    const more = <T extends Float64Array | Uint8Array | Int32Array>(a: T, b: T): T => {
      b.set(a);
      return b;
    };
    this.x = more(this.x, new Float64Array(m));
    this.y = more(this.y, new Float64Array(m));
    this.r = more(this.r, new Float64Array(m));
    this.k = more(this.k, new Uint8Array(m));
    this.order = new Int32Array(m);
  }
}
