/** The `?scale` trials (#456): off by default, and what they promise when on. */
import { describe, expect, it } from 'vitest';
import { LOOKS, parseScale } from '../../src/app/dev/scale';
import { ANCHORS, detailTile, groundShader, yardMap } from '../../src/app/dev/scale/ground';
import { between, CLOSE, closeRange } from '../../src/app/dev/scale/peek';
import { Camera } from '../../src/render/camera';
import { DRAW } from '../../src/render/drawSize';
import { sceneHooks } from '../../src/render/scene';
import { BG_FS } from '../../src/render/shaders';
import { NEST_RADIUS } from '../../src/sim/constants';
import type { World } from '../../src/sim/world';

describe('?scale trials', () => {
  it('change nothing until the flag starts them', () => {
    expect(DRAW).toEqual({ dot: 1, nest: 1 });
    expect(sceneHooks.scale).toBeNull();
    expect(new Camera().range).toBeNull();
    expect(LOOKS.now).toEqual({ dot: 1, nest: 1, ground: false });
  });

  it('reads the look and the camera from the flag, in any order', () => {
    expect(parseScale('')).toEqual({ look: 'now', close: false });
    expect(parseScale('E,close')).toEqual({ look: 'e', close: true });
    expect(parseScale('close,b')).toEqual({ look: 'b', close: true });
    expect(parseScale('nonsense')).toEqual({ look: 'now', close: false });
  });

  it('keep a small nest inside its capture circle at every level', () => {
    // the outermost ring scene.ts draws: level 3, its second tier
    for (const l of Object.values(LOOKS)) if (l.nest < 1) expect(l.nest * 1.2 * (1.12 + 0.26)).toBeLessThan(1);
  });

  it('build the ground shader from the game’s own, one line at each anchor', () => {
    for (const a of Object.values(ANCHORS)) expect(BG_FS.split(a).length, a).toBe(2);
    const fs = groundShader();
    expect(fs).toContain('u_detail');
    expect(fs).toContain('rim * vec3(0.28, 0.40, 0.72)');
  });

  it('draw detail that is even on the whole, so it fades to nothing far out', () => {
    const t = detailTile();
    const mean = [0, 0, 0, 0];
    for (let i = 0; i < t.length; i++) mean[i & 3] += t[i] / (t.length / 4);
    for (const c of [0, 2, 3]) expect(Math.abs(mean[c] - 128)).toBeLessThan(20);
    expect(mean[1]).toBeLessThan(40);
  });

  it('keep a yard inside the capture edge', () => {
    const w = { nests: [{ id: 3, x: 100, y: 100, r: NEST_RADIUS[0] }] } as unknown as World;
    const m = yardMap(w, 51, 51, 4);
    expect(m[25 * 51 + 25]).toBe(255);
    m.forEach((v, k) => {
      if (v) expect(Math.hypot((k % 51) * 4 - 100, Math.floor(k / 51) * 4 - 100)).toBeLessThanOrEqual(NEST_RADIUS[0]);
    });
  });

  it('hold the zoom to the size of a dot, and let a peek show the whole map', () => {
    // a phone on Medium: 0.31 CSS px a unit fits the map, at 2 device px each
    const r = closeRange(0.62, 2, true, false);
    expect([r.min, r.open, r.max]).toEqual([CLOSE.minPhone * 2, CLOSE.open * 2, CLOSE.max * 2]);
    expect(closeRange(0.62, 2, true, true).min).toBeLessThan(0.62);
    // a small map on a big screen fits closer in than the limit: no wider than that
    expect(closeRange(3, 2, false, false).min).toBe(3);
  });

  it('open the camera where its range says, and stop it there', () => {
    const c = new Camera();
    c.setView(750, 1000);
    c.setMap(1479, 1137);
    c.range = (fit) => closeRange(fit, 2, true, false);
    c.open(700, 500, 2);
    expect(c.zoom).toBeCloseTo(CLOSE.open * 2);
    c.zoomAt(300, 300, 0.01);
    expect(c.zoom).toBeCloseTo(CLOSE.minPhone * 2);
  });

  it('move between two views from one to the other', () => {
    const a = { x: 0, y: 0, z: 2 }, b = { x: 100, y: 50, z: 0.5 };
    expect(between(a, b, 0)).toEqual(a);
    const e = between(a, b, 1);
    expect([e.x, e.y, e.z].map((v) => +v.toFixed(6))).toEqual([100, 50, 0.5]);
    expect(between(a, { ...b, z: 2 }, 0.5).x).toBeCloseTo(50);
  });
});
