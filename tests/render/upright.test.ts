import { describe, expect, it } from 'vitest';
import { Camera } from '../../src/render/camera';
import type { Renderer } from '../../src/render/renderer';
import { drawWorld, type SceneOpts } from '../../src/render/scene';
import { upX, upY, uprightFor } from '../../src/render/upright';
import { arena, nest } from '../helpers';

/** A camera on turn `t`, centered on (x, y) at zoom 1: toScreen gives the screen offset from there. */
function camAt(t: number, x: number, y: number): Camera {
  const c = new Camera();
  c.turn = t;
  c.zoom = 1;
  c.viewW = c.viewH = 0;
  c.cx = x;
  c.cy = y;
  return c;
}

/** Screen offset of world (x, y) from the point a camera is centered on, rounded so turns compare exactly. */
const off = (c: Camera, x: number, y: number): string => c.toScreen(x, y).map((v) => Math.round(v * 1000) / 1000 + 0).join(',');

type Draw = { kind: 'beam' | 'unit' | 'shape'; pts: [number, number][]; tag: number };

/** A Renderer that only records where things are drawn. */
function recorder(): { r: Renderer; draws: Draw[] } {
  const draws: Draw[] = [];
  const r = {
    useTerrain() {},
    setGooColors() {},
    streak() {},
    beam(x1: number, y1: number, x2: number, y2: number) {
      draws.push({ kind: 'beam', pts: [[x1, y1], [x2, y2]], tag: 0 });
    },
    unit(x: number, y: number, _s: number, _r: number, _g: number, _b: number, a: number) {
      draws.push({ kind: 'unit', pts: [[x, y]], tag: a });
    },
    shape(_over: boolean, x: number, y: number, _rad: number, shape: number) {
      draws.push({ kind: 'shape', pts: [[x, y]], tag: shape });
    },
  };
  return { r: r as unknown as Renderer, draws };
}

const opts = (turn: number, o: Partial<SceneOpts> = {}): SceneOpts => ({
  alpha: 0, time: 0, frame: 0, selected: null, selectedNests: new Set(), hoverNest: -1, human: 0, warlord: null, bloom: null, allies: null, turn, ...o,
});

describe('upright symbols on a turned map (#404)', () => {
  it('gives the screen axes the camera uses, on every turn', () => {
    for (const t of [0, 1, 2, 3]) {
      const c = camAt(t, 100, 200), u = uprightFor(t);
      // 5 right and 7 down the screen, from the view's center.
      expect(off(c, upX(u, 100, 5, -7), upY(u, 200, 5, -7))).toBe('5,-7');
      expect(off(c, upX(u, 100, 0, 9), upY(u, 200, 0, 9))).toBe('0,9');
    }
  });

  it('draws the key diamond, ally chevron, crown and level pips the same on screen at every turn', () => {
    // Faction 1 is your ally (#74). Its key nest gets a diamond and a chevron; your capital
    // a warlord crown (#66), and an unowned level-3 nest a row of pips.
    const w = arena(1, 1200, 1200);
    w.setTeam(1, 0);
    const key = nest(w, 1, 300, 300);
    w.keys = [key.id];
    const cap = nest(w, 0, 700, 300, { capital: true });
    const pips = nest(w, -1, 500, 800, { level: 3 });
    const allies = new Uint8Array(8);
    allies[1] = 1;
    const warlord = { faction: 0, trait: 'swarmlord' as const };

    /** Each symbol's screen offsets from its nest, for one turn. */
    const seen = (t: number) => {
      const { r, draws } = recorder();
      drawWorld(r, w, opts(t, { allies, warlord }));
      const around = (n: { x: number; y: number }, keep: (d: Draw) => boolean) => {
        const c = camAt(t, n.x, n.y);
        return draws.filter(keep).map((d) => d.pts.map(([x, y]) => off(c, x, y)).join(' ')).sort();
      };
      return {
        // Beams near the key nest: the diamond (and its dark outline) and the chevron.
        key: around(key, (d) => d.kind === 'beam' && Math.hypot(d.pts[0][0] - key.x, d.pts[0][1] - key.y) < 200),
        crown: around(cap, (d) => (d.kind === 'shape' && d.tag === 3) || (d.kind === 'beam' && Math.hypot(d.pts[0][0] - cap.x, d.pts[0][1] - cap.y) < 200)),
        // An unowned nest's pips are drawn at alpha 140; its orbit beads at 255.
        pips: around(pips, (d) => d.kind === 'unit' && d.tag === 140),
      };
    };

    const flat = seen(0);
    expect(flat.key.length).toBe(12); // 4 diamond edges and 2 chevron arms, each an outline and a colour pass
    expect(flat.crown.length).toBe(4);
    expect(flat.pips.length).toBe(3);
    // Upright: the chevron's tip is the highest point, straight above the nest.
    const ys = flat.key.flatMap((s) => s.split(' ').map((p) => Number(p.split(',')[1])));
    expect(Math.min(...ys)).toBeLessThan(-key.r * 2);
    // The pips sit in a row across the screen, below the nest.
    const pipPts = flat.pips.map((s) => s.split(',').map(Number));
    expect(new Set(pipPts.map((p) => p[1])).size).toBe(1);
    expect(pipPts[0][1]).toBeGreaterThan(0);
    for (const t of [1, 2, 3]) expect(seen(t)).toEqual(flat);
  });
});
