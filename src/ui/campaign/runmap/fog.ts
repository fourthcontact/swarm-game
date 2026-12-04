/**
 * The run map's fog (#130) and the faint stars behind it.
 *
 * Kept cheap per frame (#386): its gradients are made once and placed with a transform,
 * the stars' hashes are worked out once per run, and the fog itself is redrawn at
 * FOG_HZ while the camera is still. It is all soft gradients drifting a fraction of
 * a pixel a frame, so the lower rate doesn't show. Moving the camera redraws it every frame.
 */

import type { RunState } from '../../../campaign/run';
import type { View } from '../../mapcam';

/** The fog's resolution, as a share of the map canvas's: it is all soft gradients, so a quarter is plenty (#130). */
export const FOG_RES = 0.25;

/** How often the fog redraws while the camera is still. */
export const FOG_HZ = 20;

const HUES = ['90, 60, 170', '40, 90, 150', '120, 40, 120'] as const;
const STARS = 90;
/** The star hashes, per star: x, y, twinkle speed, twinkle phase, size. */
const STAR_H = [12.9, 78.2, 3.7, 9.1, 5.3] as const;

/** What the fog was last drawn for. */
export interface FogKey {
  time: number;
  ox: number;
  oy: number;
  s: number;
  cw: number;
  ch: number;
  known: ReadonlySet<number>;
}

/** The fog needs a redraw: the first time, a moved camera, a resized canvas, a lifted window (the tour's peek), or FOG_HZ's time is up. */
export function fogDue(last: FogKey | null, now: FogKey): boolean {
  if (!last) return true;
  if (last.ox !== now.ox || last.oy !== now.oy || last.s !== now.s || last.cw !== now.cw || last.ch !== now.ch || last.known !== now.known) return true;
  // A few ms of slack: frame times jitter, and three 60 Hz frames can come out a hair short of 1/20 s.
  return now.time - last.time >= 1 / FOG_HZ - 0.004 || now.time < last.time;
}

/** A known-node window's gradient, for unit radius: clear inside 0.35, fading out to 1. */
function windowGradient(g: CanvasRenderingContext2D): CanvasGradient {
  const grad = g.createRadialGradient(0, 0, 0.35, 0, 0, 1);
  grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  return grad;
}

/** A cloud of colour, for unit radius. */
function cloudGradient(g: CanvasRenderingContext2D, hue: string): CanvasGradient {
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  grad.addColorStop(0, `rgba(${hue}, 0.22)`);
  grad.addColorStop(1, `rgba(${hue}, 0)`);
  return grad;
}

export class FogLayer {
  private clouds: CanvasGradient[] | null = null;
  private hole: CanvasGradient | null = null;
  private wave: CanvasGradient | null = null;
  private waveFor = { cw: 0, ch: 0 };
  private last: FogKey | null = null;
  private spare: FogKey | null = null;
  /** The known nodes' windows, as last drawn: x, y, r. The stars fade through them. */
  private windows = new Float64Array(96);
  private nwin = 0;
  private stars: Float64Array | null = null;
  private starSeed = NaN;

  /** `canvas`: the small fog canvas under the map's, stretched over it by CSS. */
  constructor(readonly canvas: HTMLCanvasElement) {}

  /**
   * Nebula over the parts of the map you haven't reached, cut away around what you know,
   * on the fog canvas; then the stars on the map's own canvas `g`.
   */
  draw(g: CanvasRenderingContext2D, run: RunState, known: ReadonlySet<number>, v: View, cw: number, ch: number, time: number, u: number): void {
    // Two keys, swapped on a redraw, so a frame makes no new object.
    const key = (this.spare ??= { time, ox: 0, oy: 0, s: 0, cw, ch, known });
    key.time = time;
    key.ox = v.ox;
    key.oy = v.oy;
    key.s = v.s;
    key.cw = cw;
    key.ch = ch;
    key.known = known;
    if (fogDue(this.last, key)) {
      this.drawFog(run, known, v, cw, ch, time, u);
      this.spare = this.last;
      this.last = key;
    }
    this.drawStars(g, run, v, cw, ch, time, u);
  }

  private drawFog(run: RunState, known: ReadonlySet<number>, v: View, cw: number, ch: number, time: number, u: number): void {
    const f = this.canvas;
    const fw = Math.ceil(cw * FOG_RES), fh = Math.ceil(ch * FOG_RES);
    if (f.width !== fw || f.height !== fh) {
      f.width = fw;
      f.height = fh;
    }
    const fg = f.getContext('2d')!;
    const clouds = (this.clouds ??= HUES.map((h) => cloudGradient(fg, h)));
    const hole = (this.hole ??= windowGradient(fg));
    if (!this.wave || this.waveFor.cw !== cw || this.waveFor.ch !== ch) {
      // Built at x = 0 and moved with a translation, so its slant stays the same.
      const wave = fg.createLinearGradient(-cw * 0.3, 0, cw * 0.3, ch * 0.4);
      wave.addColorStop(0, 'rgba(120, 110, 220, 0)');
      wave.addColorStop(0.5, 'rgba(120, 110, 220, 0.06)');
      wave.addColorStop(1, 'rgba(120, 110, 220, 0)');
      this.wave = wave;
      this.waveFor = { cw, ch };
    }
    // Drawn in the map canvas's pixels, scaled down onto the small one.
    const sx = fw / cw, sy = fh / ch;
    fg.setTransform(sx, 0, 0, sy, 0, 0);
    fg.globalCompositeOperation = 'source-over';
    fg.clearRect(0, 0, cw, ch);
    fg.fillStyle = 'rgba(9, 10, 24, 0.94)';
    fg.fillRect(0, 0, cw, ch);
    // Clouds of colour in three layers: the far ones drift slower and follow the camera less.
    for (let k = 0; k < 18; k++) {
      const layer = k % 3;
      const par = 0.55 + 0.2 * layer;
      const x = (((k * 7907 + run.seed) % 1100) + time * (2 + 2.5 * layer)) % 1200 - 100 + Math.sin(time * 0.05 + k) * 30;
      const y = ((k * 3571 + run.seed * 7) % 720) - 50 + Math.cos(time * 0.04 + k * 2) * 20;
      const r = (140 + (k % 5) * 40) * v.s;
      const px = cw / 2 + (v.ox - cw / 2) * par + x * v.s, py = ch / 2 + (v.oy - ch / 2) * par + y * v.s;
      fg.setTransform(sx * r, 0, 0, sy * r, sx * px, sy * py);
      fg.fillStyle = clouds[layer];
      fg.fillRect(-1, -1, 2, 2);
    }
    // A soft wave of brightness sweeping across.
    const wx = ((time * 0.04) % 1.6 - 0.3) * cw;
    fg.setTransform(sx, 0, 0, sy, sx * wx, 0);
    fg.fillStyle = this.wave;
    fg.fillRect(-wx, 0, cw, ch);
    // Clear windows around every known node, breathing softly as the fog moves.
    fg.globalCompositeOperation = 'destination-out';
    fg.fillStyle = hole;
    if (this.windows.length < known.size * 3) this.windows = new Float64Array(known.size * 3);
    let w = 0;
    for (const id of known) {
      const n = run.nodes[id];
      const px = v.ox + n.x * v.s, py = v.oy + n.y * v.s;
      const r = Math.max(110 * v.s, 40 * u) * (1 + 0.06 * Math.sin(time * 0.45 + id * 1.3));
      fg.setTransform(sx * r, 0, 0, sy * r, sx * px, sy * py);
      fg.fillRect(-1, -1, 2, 2);
      this.windows[w++] = px;
      this.windows[w++] = py;
      this.windows[w++] = r;
    }
    this.nwin = w;
    fg.setTransform(sx, 0, 0, sy, 0, 0);
    fg.globalCompositeOperation = 'source-over';
  }

  /** Faint stars, twinkling: fixed in the sky around the map, just behind it (the far cloud layer's depth). Sharp on the map's canvas, faded through the fog's windows. */
  private drawStars(g: CanvasRenderingContext2D, run: RunState, v: View, cw: number, ch: number, time: number, u: number): void {
    const h = this.starHashes(run.seed);
    const win = this.windows;
    g.fillStyle = '#dfe4ff';
    const par = 0.85;
    for (let k = 0; k < STARS; k++) {
      const o = k * STAR_H.length;
      const sx = cw / 2 + (v.ox - cw / 2) * par + (h[o] * 1600 - 300) * v.s;
      const sy = ch / 2 + (v.oy - ch / 2) * par + (h[o + 1] * 1100 - 240) * v.s;
      if (sx < 0 || sy < 0 || sx > cw || sy > ch) continue;
      let keep = 1;
      for (let w = 0; w < this.nwin; w += 3) {
        const r = win[w + 2], d = Math.hypot(sx - win[w], sy - win[w + 1]);
        if (d < r) keep *= Math.max(0, Math.min(1, (d - r * 0.35) / (r * 0.65)));
      }
      if (keep <= 0) continue;
      const tw = Math.max(0, Math.sin(time * (0.4 + h[o + 2]) + h[o + 3] * 20));
      g.globalAlpha = (0.12 + 0.5 * tw * tw * tw) * keep;
      const size = (0.8 + h[o + 4]) * u;
      g.fillRect(sx, sy, size, size);
    }
    g.globalAlpha = 1;
  }

  private starHashes(seed: number): Float64Array {
    if (this.stars && this.starSeed === seed) return this.stars;
    const out = new Float64Array(STARS * STAR_H.length);
    for (let k = 0; k < STARS; k++)
      for (let j = 0; j < STAR_H.length; j++) out[k * STAR_H.length + j] = Math.abs(Math.sin((k + 1) * STAR_H[j] + seed) * 43758.5453) % 1;
    this.stars = out;
    this.starSeed = seed;
    return out;
  }
}
