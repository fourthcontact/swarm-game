import { describe, expect, it } from 'vitest';
import { newRun } from '../src/campaign/run';
import { VIEW_SPAN, camView, fitScale, homeCam, type Cam } from '../src/ui/mapcam';

const finite = (c: Cam) => [c.cx, c.cy, c.zoom].every(Number.isFinite);

describe('run map camera on a canvas with no size (#304)', () => {
  const run = newRun('mapcam', 0, 'swarm', 0);

  it('homeCam gives a finite camera when a side is 0', () => {
    for (const [w, h] of [[992, 0], [0, 600], [0, 0]]) expect(finite(homeCam(run, w, h))).toBe(true);
  });

  it('homeCam at a real size keeps the default zoom', () => {
    expect(homeCam(run, 992, 600).zoom).toBeCloseTo(992 / VIEW_SPAN / fitScale(992, 600));
  });

  it('camView at zero height leaves the camera finite', () => {
    const cam = homeCam(run, 992, 0);
    const v = camView(992, 0, cam);
    expect([v.s, v.ox, v.oy].every(Number.isFinite)).toBe(true);
    expect(finite(cam)).toBe(true);
  });

  it('camView heals a camera that went non-finite', () => {
    const cam: Cam = { cx: NaN, cy: NaN, zoom: Infinity };
    const v = camView(992, 600, cam);
    expect([v.s, v.ox, v.oy].every(Number.isFinite)).toBe(true);
    expect(finite(cam)).toBe(true);
    expect(v.s).toBeGreaterThan(0);
  });
});
