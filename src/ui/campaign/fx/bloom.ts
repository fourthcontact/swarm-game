/** The Bloom on the run map (#73): its shape, traced edge, shed spores and tendrils. */

import { MAP_H, bloomGapWith, type Bloom } from '../../../campaign/run';
import { DotBuckets } from '../../dotbuckets';

export const BLOOM = '#c04a9a';

/** The front's offset at y. Matches `frontShape` on the map, but the bulge stops growing past its edges, so the front can be drawn endlessly. */
function bloomShape(b: Bloom, y: number): number {
  const e = Math.max(-1, Math.min(1, (y - MAP_H / 2) / (MAP_H / 2)));
  let s = b.bulge * e * e;
  for (const [amp, k, ph] of b.waves) s += amp * Math.sin(y * k + ph);
  return s;
}

// ---- the Bloom's spores --------------------------------------------------------------

const POOL = 220;

/** Spores shed off the front and burst from swallowed nodes: a ring buffer in map units. */
export class Spores {
  private x = new Float32Array(POOL);
  private y = new Float32Array(POOL);
  private vx = new Float32Array(POOL);
  private vy = new Float32Array(POOL);
  private age = new Float32Array(POOL).fill(1);
  private life = new Float32Array(POOL).fill(1);
  private size = new Float32Array(POOL);
  private next = 0;
  private carry = 0;
  private readonly dots = new DotBuckets(40);

  spawn(x: number, y: number, vx: number, vy: number, life: number, size: number): void {
    const i = this.next;
    this.next = (i + 1) % POOL;
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.age[i] = 0;
    this.life[i] = life;
    this.size[i] = size;
  }

  /** Shed off the edge (segments with outward normals, see `BloomField`) at `rate` per second. */
  shed(dt: number, rate: number, f: BloomField): void {
    this.carry += dt * rate;
    while (this.carry >= 1) {
      this.carry--;
      if (!f.nseg) continue;
      const i = Math.floor(Math.random() * f.nseg) * SEG;
      const x = (f.seg[i] + f.seg[i + 2]) / 2, y = (f.seg[i + 1] + f.seg[i + 3]) / 2;
      const nx = f.seg[i + 4], ny = f.seg[i + 5];
      const sp = 6 + Math.random() * 12;
      this.spawn(x - nx * 3, y - ny * 3, nx * sp + (Math.random() - 0.5) * 4, ny * sp + (Math.random() - 0.5) * 4, 2.5 + Math.random() * 3, 1 + Math.random() * 1.6);
    }
  }

  /** A burst where the Bloom swallows a node. */
  burst(x: number, y: number, n: number): void {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + Math.random() * 0.3;
      const sp = 20 + Math.random() * 45;
      this.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.9 + Math.random() * 1.1, 1.4 + Math.random() * 1.8);
    }
  }

  step(dt: number, time: number): void {
    for (let i = 0; i < POOL; i++) {
      if (this.age[i] >= this.life[i]) continue;
      this.age[i] += dt;
      this.x[i] += this.vx[i] * dt;
      this.y[i] += (this.vy[i] + Math.sin(time * 1.7 + i) * 4) * dt;
      this.vx[i] *= 1 - dt * 0.4;
      this.vy[i] *= 1 - dt * 0.8;
    }
  }

  draw(g: CanvasRenderingContext2D, X: (x: number) => number, Y: (y: number) => number, u: number): void {
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = 'rgb(235, 120, 205)';
    // One path per step of alpha, not one per spore, in buffers kept between frames (#386).
    const dots = this.dots;
    dots.clear();
    for (let i = 0; i < POOL; i++) {
      const t = this.age[i] / this.life[i];
      if (t >= 1) continue;
      const a = 0.55 * Math.min(1, t * 6) * (1 - t);
      dots.add(a * 40, X(this.x[i]), Y(this.y[i]), this.size[i] * u);
    }
    dots.fill(g);
    g.restore();
  }
}

/**
 * Tendrils rooted at fixed spots in the map (a hashed lattice), not on the
 * traced edge, so they never blink as the edge redraws. A spot near the edge
 * sends one out from the edge's surface (its root found by Newton steps), at a
 * fixed size; it fades in as the edge nears and out as the edge moves on.
 * The lattice is the same at every zoom (spots are culled cheaply against the
 * sampled field), so zooming never swaps one set of tendrils for another.
 * `gap` is the drawn Bloom (negative inside), and `field` its samples over the view.
 */
/** Spacing of the spots tendrils grow from, in map units. */
const TENDRIL_STEP = 24;

export function tendrils(
  g: CanvasRenderingContext2D,
  gap: (x: number, y: number) => number,
  field: BloomField,
  view: { x0: number; y0: number; x1: number; y1: number },
  time: number,
  X: (x: number) => number,
  Y: (y: number) => number,
  u: number,
): void {
  const step = TENDRIL_STEP;
  const band = step * 1.2;
  // Zoomed far out they fade smoothly as they get too small to read, rather than vanishing at once.
  const zoomFade = Math.max(0, Math.min(1, (Math.abs(X(10) - X(0)) / u - 1.5) / 2));
  if (zoomFade === 0) return;
  let drawn = 0;
  // Batched by how far each has faded in: a stroke path and a tip path per step.
  const STEPS = 16;
  const stems: (Path2D | null)[] = [], tips: (Path2D | null)[] = [];
  for (let cx = Math.floor(view.x0 / step); cx <= Math.ceil(view.x1 / step); cx++) {
    for (let cy = Math.floor(view.y0 / step); cy <= Math.ceil(view.y1 / step); cy++) {
      const h = Math.abs(Math.sin(cx * 12.9898 + cy * 78.233) * 43758.5453) % 1;
      if (h > 0.32) continue;
      // The spot itself, jittered inside its cell.
      const px = (cx + ((h * 7.13) % 1) - 0.5) * step, py = (cy + ((h * 3.71) % 1) - 0.5) * step;
      // Cull against the samples (slack for their coarseness), then measure exactly.
      if (Math.abs(field.at(px, py)) > band + field.cell) continue;
      const d = gap(px, py);
      if (Math.abs(d) > band || ++drawn > 400) continue;
      // Root it on the edge itself: a few Newton steps along the gradient.
      // (The gap isn't a true distance, so one step back by it lands off the surface.)
      const e = 1.5;
      let x = px, y = py, gx = 1, gy = 0, gd = d;
      for (let it = 0; it < 4; it++) {
        gx = (gap(x + e, y) - gap(x - e, y)) / (2 * e);
        gy = (gap(x, y + e) - gap(x, y - e)) / (2 * e);
        const g2 = gx * gx + gy * gy || 1;
        x -= (gd * gx) / g2;
        y -= (gd * gy) / g2;
        gd = gap(x, y);
        if (Math.abs(gd) < 0.5) break;
      }
      if (Math.abs(gd) > 3) continue;
      const l = Math.hypot(gx, gy) || 1;
      const nx = gx / l, ny = gy / l;
      // A fixed size: it only fades in and out as the edge comes near and moves on.
      const fade = Math.min(1, (1 - Math.abs(d) / band) / 0.35);
      const k = h / 0.32;
      const len = 10 + k * 22;
      const a = Math.atan2(ny, nx) + Math.sin(time * (0.6 + k * 0.7) + k * 9) * 0.7;
      const ex = x + len * Math.cos(a), ey = y + len * Math.sin(a);
      const lv = Math.round(fade * STEPS);
      if (lv === 0) continue;
      const stem = (stems[lv] ??= new Path2D());
      stem.moveTo(X(x - nx * 2), Y(y - ny * 2));
      stem.quadraticCurveTo(X(x + nx * len * 0.5), Y(y + ny * len * 0.5), X(ex), Y(ey));
      const tip = (tips[lv] ??= new Path2D());
      tip.moveTo(X(ex) + 1.6 * u, Y(ey));
      tip.arc(X(ex), Y(ey), 1.6 * u, 0, Math.PI * 2);
    }
  }
  g.lineWidth = 1.4 * u;
  g.strokeStyle = 'rgba(205, 85, 170, 0.55)';
  stems.forEach((p, k) => {
    if (!p) return;
    g.globalAlpha = (k / STEPS) * zoomFade;
    g.stroke(p);
  });
  g.fillStyle = 'rgba(240, 140, 215, 0.8)';
  tips.forEach((p, k) => {
    if (!p) return;
    g.globalAlpha = (k / STEPS) * zoomFade;
    g.fill(p);
  });
  g.globalAlpha = 1;
}

// ---- the Bloom's shape ------------------------------------------------------------

/** floats per edge segment: x1, y1, x2, y2 and the outward normal */
const SEG = 6;

/**
 * The Bloom sampled on a grid over the view (in map units, cells snapped to
 * powers of two so they hold still while you pan), with its edge traced by
 * marching squares. The shape can be anything: a band, circles, their union.
 */
export class BloomField {
  cell = 8;
  gx0 = 0;
  gy0 = 0;
  nx = 0;
  ny = 0;
  vals = new Float32Array(0);
  seg = new Float32Array(SEG * 512);
  nseg = 0;
  private img: HTMLCanvasElement | null = null;
  private data: ImageData | null = null;

  /** Sample `gap` (negative inside) over the map rectangle, at about `px` pixels a cell. */
  sample(x0: number, y0: number, x1: number, y1: number, cellMap: number, gap: (x: number, y: number) => number): void {
    this.cell = Math.max(4, 2 ** Math.round(Math.log2(cellMap)));
    const c = this.cell;
    this.gx0 = Math.floor(x0 / c) - 1;
    this.gy0 = Math.floor(y0 / c) - 1;
    this.nx = Math.ceil(x1 / c) + 1 - this.gx0;
    this.ny = Math.ceil(y1 / c) + 1 - this.gy0;
    const n = (this.nx + 1) * (this.ny + 1);
    if (this.vals.length < n) this.vals = new Float32Array(n * 1.5);
    for (let j = 0; j <= this.ny; j++) for (let i = 0; i <= this.nx; i++) this.vals[j * (this.nx + 1) + i] = gap((this.gx0 + i) * c, (this.gy0 + j) * c);
  }

  /** The sampled gap at (x, y), bilinear; far outside the samples, +Infinity. */
  at(x: number, y: number): number {
    const fx = x / this.cell - this.gx0, fy = y / this.cell - this.gy0;
    if (fx < 0 || fy < 0 || fx >= this.nx || fy >= this.ny) return Infinity;
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j, W = this.nx + 1, v = this.vals;
    const a = v[j * W + i], b = v[j * W + i + 1], c = v[(j + 1) * W + i], d = v[(j + 1) * W + i + 1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }

  /** Trace the zero contour into `seg`. Allocation-free: this runs every frame. */
  trace(): void {
    this.nseg = 0;
    const W = this.nx + 1, c = this.cell, v = this.vals;
    for (let j = 0; j < this.ny; j++) {
      for (let i = 0; i < this.nx; i++) {
        const a = v[j * W + i], b = v[j * W + i + 1], d = v[(j + 1) * W + i], e = v[(j + 1) * W + i + 1];
        const k = (a < 0 ? 1 : 0) | (b < 0 ? 2 : 0) | (e < 0 ? 4 : 0) | (d < 0 ? 8 : 0);
        if (k === 0 || k === 15) continue;
        const x = (this.gx0 + i) * c, y = (this.gy0 + j) * c;
        // Edge crossings: top (a-b), right (b-e), bottom (d-e), left (a-d).
        const tx = x + (c * a) / (a - b), ry = y + (c * b) / (b - e), bx = x + (c * d) / (d - e), ly = y + (c * a) / (a - d);
        const gx = (b + e - a - d) / 2, gy = (d + e - a - b) / 2;
        switch (k) {
          case 1: case 14: this.push(x, ly, tx, y, gx, gy); break;
          case 2: case 13: this.push(tx, y, x + c, ry, gx, gy); break;
          case 3: case 12: this.push(x, ly, x + c, ry, gx, gy); break;
          case 4: case 11: this.push(x + c, ry, bx, y + c, gx, gy); break;
          case 6: case 9: this.push(tx, y, bx, y + c, gx, gy); break;
          case 7: case 8: this.push(x, ly, bx, y + c, gx, gy); break;
          case 5:
            this.push(x, ly, tx, y, gx, gy);
            this.push(x + c, ry, bx, y + c, gx, gy);
            break;
          default:
            this.push(tx, y, x + c, ry, gx, gy);
            this.push(x, ly, bx, y + c, gx, gy);
        }
      }
    }
  }

  private push(ax: number, ay: number, bx: number, by: number, gx: number, gy: number): void {
    if ((this.nseg + 1) * SEG > this.seg.length) {
      const grown = new Float32Array(this.seg.length * 2);
      grown.set(this.seg);
      this.seg = grown;
    }
    const l = Math.hypot(gx, gy) || 1;
    const o = this.nseg++ * SEG;
    this.seg[o] = ax;
    this.seg[o + 1] = ay;
    this.seg[o + 2] = bx;
    this.seg[o + 3] = by;
    this.seg[o + 4] = gx / l;
    this.seg[o + 5] = gy / l;
  }

  /** Paint the inside, darker the deeper, softened over a cell at the edge, then scale it onto the view. */
  fill(g: CanvasRenderingContext2D, X: (x: number) => number, Y: (y: number) => number, scale: number): void {
    const W = this.nx + 1, H = this.ny + 1;
    const img = (this.img ??= document.createElement('canvas'));
    if (img.width !== W || img.height !== H || !this.data) {
      img.width = W;
      img.height = H;
      this.data = new ImageData(W, H);
    }
    const px = this.data.data, c = this.cell;
    // The cells with any Bloom in them: only that part is scaled onto the view (#130).
    let i0 = W, i1 = -1, j0 = H, j1 = -1;
    for (let k = 0; k < W * H; k++) {
      const f = this.vals[k];
      const edge = Math.max(0, Math.min(1, (c * 0.5 - f) / c));
      const d = Math.max(0, Math.min(1, -f / 240));
      px[k * 4] = 150 - 80 * d;
      px[k * 4 + 1] = 40 - 26 * d;
      px[k * 4 + 2] = 120 - 60 * d;
      px[k * 4 + 3] = 255 * edge * (0.55 + 0.3 * d);
      if (edge > 0) {
        const i = k % W, j = (k - i) / W;
        if (i < i0) i0 = i;
        if (i > i1) i1 = i;
        if (j < j0) j0 = j;
        if (j > j1) j1 = j;
      }
    }
    if (i1 < 0) return;
    // A cell of clear margin, so the smoothing fades out at the edge as before.
    i0 = Math.max(0, i0 - 1);
    j0 = Math.max(0, j0 - 1);
    i1 = Math.min(W - 1, i1 + 1);
    j1 = Math.min(H - 1, j1 + 1);
    img.getContext('2d')!.putImageData(this.data, 0, 0);
    g.imageSmoothingEnabled = true;
    const cs = c * scale;
    g.drawImage(img, i0, j0, i1 - i0 + 1, j1 - j0 + 1, X(this.gx0 * c) - cs / 2 + i0 * cs, Y(this.gy0 * c) - cs / 2 + j0 * cs, (i1 - i0 + 1) * cs, (j1 - j0 + 1) * cs);
  }

  /** The traced edge as a path (all segments, or only those `keep` accepts), to stroke once or several times. */
  path(X: (x: number) => number, Y: (y: number) => number, keep?: (x: number, y: number) => boolean): Path2D {
    const p = new Path2D();
    for (let i = 0; i < this.nseg * SEG; i += SEG) {
      if (keep && !keep(this.seg[i], this.seg[i + 1])) continue;
      p.moveTo(X(this.seg[i]), Y(this.seg[i + 1]));
      p.lineTo(X(this.seg[i + 2]), Y(this.seg[i + 3]));
    }
    return p;
  }

  /** Stroke the traced edge (all segments, or only those `keep` accepts). */
  stroke(g: CanvasRenderingContext2D, X: (x: number) => number, Y: (y: number) => number, keep?: (x: number, y: number) => boolean): void {
    g.stroke(this.path(X, Y, keep));
  }
}

/** The Bloom's gap for drawing: the band (its bulge capped past the map, so it looks endless) and the seeds' circles. */
export function bloomGapView(b: Bloom, x: number, y: number, t: number): number {
  // One shape function per Bloom, not one per call: this runs thousands of times a frame.
  let shape = SHAPES.get(b);
  if (!shape) SHAPES.set(b, (shape = (yy: number) => bloomShape(b, yy)));
  return bloomGapWith(b, x, y, t, shape);
}
const SHAPES = new WeakMap<Bloom, (y: number) => number>();

/** A slow organic wobble on the drawn edge, in map units. */
export const wobble = (x: number, y: number, time: number): number =>
  6 * Math.sin(x * 0.037 + y * 0.021 + time * 0.5) + 4 * Math.sin(x * 0.013 - y * 0.041 - time * 0.8);
