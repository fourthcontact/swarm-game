/**
 * Lets a look change each dot and each shot as the game draws it (#456). The
 * renderer is handed bare squares and lines, so this works out whose they are:
 * the scene draws slots and shots in order, at positions we can compute too.
 */
import { DRAW, dotScale } from '../render/drawSize';
import type { Renderer } from '../render/renderer';
import { Kind, UNIT_STATS } from '../sim/constants';
import type { World } from '../sim/world';

/** One dot about to be drawn; change it in place. */
export interface Dot { x: number; y: number; size: number; r: number; g: number; b: number; a: number; shape: number; angle: number }
/** One shot about to be drawn. */
export interface Shot { x1: number; y1: number; x2: number; y2: number; r: number; g: number; b: number; a: number; w: number }

type Unit = Renderer['unit'];
type Beam = Renderer['beam'];

export class Hooks {
  private next = 0;
  private shot = 0;
  private readonly own: { unit?: Unit; beam?: Beam; beginFrame?: () => void };
  private readonly d: Dot = { x: 0, y: 0, size: 0, r: 0, g: 0, b: 0, a: 0, shape: 0, angle: 0 };
  private readonly s: Shot = { x1: 0, y1: 0, x2: 0, y2: 0, r: 0, g: 0, b: 0, a: 0, w: 0 };
  /** the plain calls, for what a look adds itself */
  readonly unit: Unit;
  readonly beam: Beam;

  /**
   * `dot(slot, d)` before each dot is drawn. `ray(attacker, target, shot, k)` before each shot
   * (attacker < 0: nest -(a+1)); returning false drops the shot, as the look drew its own.
   */
  constructor(r: Renderer, view: () => { w: World; alpha: number } | null, dot: ((i: number, d: Dot, w: World) => void) | null, ray: ((s: number, t: number, shot: Shot, k: number, w: World) => boolean) | null) {
    this.own = r as unknown as Hooks['own'];
    const unit = (this.unit = r.unit.bind(r)), beam = (this.beam = r.beam.bind(r)), begin = r.beginFrame.bind(r);
    this.own.beginFrame = () => {
      this.next = this.shot = 0;
      begin();
    };
    if (dot) this.own.unit = (x, y, size, cr, cg, cb, a = 255, shape = 0, angle = 0) => {
      const v = view();
      const i = v ? this.slot(v.w, v.alpha, x, y, size) : -1;
      if (i < 0) return unit(x, y, size, cr, cg, cb, a, shape, angle);
      const d = this.d;
      d.x = x; d.y = y; d.size = size; d.r = cr; d.g = cg; d.b = cb; d.a = a; d.shape = shape; d.angle = angle;
      dot(i, d, v!.w);
      unit(d.x, d.y, d.size, d.r, d.g, d.b, d.a, d.shape, d.angle);
    };
    if (ray) this.own.beam = (x1, y1, x2, y2, cr, cg, cb, a, width = 1.8) => {
      const v = view(), k = this.shot;
      if (!v || k >= v.w.beamCount || !this.isShot(v.w, v.alpha, k, x1, y1)) return beam(x1, y1, x2, y2, cr, cg, cb, a, width);
      this.shot++;
      const s = this.s;
      s.x1 = x1; s.y1 = y1; s.x2 = x2; s.y2 = y2; s.r = cr; s.g = cg; s.b = cb; s.a = a; s.w = width;
      if (ray(v.w.beams[k * 2], v.w.beams[k * 2 + 1], s, k, v.w)) beam(s.x1, s.y1, s.x2, s.y2, s.r, s.g, s.b, s.a, s.w);
    };
  }

  /** The slot a drawn square belongs to: the next living one that is there, or that flinched from there. */
  private slot(w: World, al: number, x: number, y: number, size: number): number {
    let seen = 0;
    for (let i = this.next; i < w.n && seen < 3; i++) {
      if (!w.alive[i]) continue;
      const px = w.px[i] + (w.x[i] - w.px[i]) * al, py = w.py[i] + (w.y[i] - w.py[i]) * al;
      const same = px === x && py === y;
      if (same || (!seen && Math.abs(px - x) < 3.6 && Math.abs(py - y) < 3.6 && size >= UNIT_STATS[w.kind[i]].size * dotScale(w.kind[i]) * 0.9)) {
        this.next = i + 1;
        return i;
      }
      seen++;
    }
    return -1;
  }

  private isShot(w: World, al: number, k: number, x1: number, y1: number): boolean {
    const s = w.beams[k * 2];
    if (s < 0) return w.nests[-s - 1].x === x1 && w.nests[-s - 1].y === y1;
    return w.px[s] + (w.x[s] - w.px[s]) * al === x1 && w.py[s] + (w.y[s] - w.py[s]) * al === y1;
  }

  stop(): void {
    delete this.own.unit;
    delete this.own.beam;
    delete this.own.beginFrame;
  }
}

/** Swap a pass's shader, keeping its buffers. Returns the way back. */
export function swapShader(r: Renderer, pass: 'unitPass' | 'shapePass', prog: WebGLProgram): () => void {
  const p = r[pass] as unknown as { prog: WebGLProgram; uCam: unknown; uRot: unknown; uPx: unknown };
  const was = { ...p }, gl = r.gl;
  Object.assign(p, { prog, uCam: gl.getUniformLocation(prog, 'u_cam'), uRot: gl.getUniformLocation(prog, 'u_rot'), uPx: gl.getUniformLocation(prog, 'u_px') });
  return () => {
    Object.assign(p, { prog: was.prog, uCam: was.uCam, uRot: was.uRot, uPx: was.uPx });
    gl.deleteProgram(prog);
  };
}

/** A Swarmer's drawn width in map units: how big "a body" is in this match. */
export const bodySize = (): number => UNIT_STATS[Kind.Dot].size * DRAW.dot;
