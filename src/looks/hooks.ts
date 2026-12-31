/**
 * Lets the look change each shot as the game draws it (#456). The renderer is
 * handed bare lines, so this works out whose they are: the scene draws shots in
 * order, at positions we can compute too.
 */
import { DRAW } from '../render/drawSize';
import type { Renderer } from '../render/renderer';
import { Kind, UNIT_STATS } from '../sim/constants';
import type { World } from '../sim/world';

/** One shot about to be drawn. */
export interface Shot { x1: number; y1: number; x2: number; y2: number; r: number; g: number; b: number; a: number; w: number }

type Unit = Renderer['unit'];
type Beam = Renderer['beam'];

export class Hooks {
  private shot = 0;
  private readonly own: { beam?: Beam; beginFrame?: () => void };
  private readonly s: Shot = { x1: 0, y1: 0, x2: 0, y2: 0, r: 0, g: 0, b: 0, a: 0, w: 0 };
  /** the plain calls, for what a look adds itself */
  readonly unit: Unit;
  readonly beam: Beam;

  /**
   * `ray(attacker, target, shot, k)` before each shot is drawn
   * (attacker < 0: nest -(a+1)); returning false drops the shot, as the look drew its own.
   */
  constructor(r: Renderer, view: () => { w: World; alpha: number } | null, ray: (s: number, t: number, shot: Shot, k: number, w: World) => boolean) {
    this.own = r as unknown as Hooks['own'];
    const unit = (this.unit = r.unit.bind(r)), beam = (this.beam = r.beam.bind(r)), begin = r.beginFrame.bind(r);
    this.own.beginFrame = () => {
      this.shot = 0;
      begin();
    };
    this.own.beam = (x1, y1, x2, y2, cr, cg, cb, a, width = 1.8) => {
      const v = view(), k = this.shot;
      if (!v || k >= v.w.beamCount || !this.isShot(v.w, v.alpha, k, x1, y1)) return beam(x1, y1, x2, y2, cr, cg, cb, a, width);
      this.shot++;
      const s = this.s;
      s.x1 = x1; s.y1 = y1; s.x2 = x2; s.y2 = y2; s.r = cr; s.g = cg; s.b = cb; s.a = a; s.w = width;
      if (ray(v.w.beams[k * 2], v.w.beams[k * 2 + 1], s, k, v.w)) beam(s.x1, s.y1, s.x2, s.y2, s.r, s.g, s.b, s.a, s.w);
    };
  }

  private isShot(w: World, al: number, k: number, x1: number, y1: number): boolean {
    const s = w.beams[k * 2];
    if (s < 0) return w.nests[-s - 1].x === x1 && w.nests[-s - 1].y === y1;
    return w.px[s] + (w.x[s] - w.px[s]) * al === x1 && w.py[s] + (w.y[s] - w.py[s]) * al === y1;
  }

  stop(): void {
    delete this.own.beam;
    delete this.own.beginFrame;
  }
}

/** Another shader for a pass, with the pass's own buffers: `on` and `off` as often as needed. */
export function swapShader(r: Renderer, pass: 'unitPass' | 'shapePass', prog: WebGLProgram): { on(): void; off(): void; free(): void } {
  const p = r[pass] as unknown as { prog: WebGLProgram; uCam: unknown; uRot: unknown; uPx: unknown };
  const was = { prog: p.prog, uCam: p.uCam, uRot: p.uRot, uPx: p.uPx }, gl = r.gl;
  const own = { prog, uCam: gl.getUniformLocation(prog, 'u_cam'), uRot: gl.getUniformLocation(prog, 'u_rot'), uPx: gl.getUniformLocation(prog, 'u_px') };
  return { on: () => void Object.assign(p, own), off: () => void Object.assign(p, was), free: () => (Object.assign(p, was), gl.deleteProgram(prog)) };
}

/** A Swarmer's drawn width in map units: how big "a body" is in this match. */
export const bodySize = (): number => UNIT_STATS[Kind.Dot].size * DRAW.dot;
