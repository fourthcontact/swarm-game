import { describe, expect, it } from 'vitest';
import { newRun } from '../../src/campaign/run';
import { VIEW_SPAN, camView, fitScale, homeCam, homePoint, spanZoom, type Cam } from '../../src/ui/campaign/mapcam';

const finite = (c: Cam) => [c.cx, c.cy, c.zoom].every(Number.isFinite);

describe('run map camera on a canvas with no size (#304)', () => {
  const run = newRun('mapcam', 0, 'swarm', 0);

  it('homeCam gives a finite camera when a side is 0', () => {
    for (const [w, h] of [[992, 0], [0, 600], [0, 0]]) expect(finite(homeCam(run, w, h))).toBe(true);
  });

  it('homeCam at a real size shows VIEW_SPAN of the map across the canvas', () => {
    const v = camView(992, 600, homeCam(run, 992, 600));
    expect(v.s * VIEW_SPAN).toBeCloseTo(992);
  });

  it('spanZoom falls back to 1 when a side is 0', () => {
    for (const [w, h] of [[992, 0], [0, 600]]) expect(spanZoom(300, w, h)).toBe(1);
    expect(spanZoom(300, 992, 600)).toBeCloseTo(992 / 300 / fitScale(992, 600));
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

  it('camView sends a broken camera back to the home view, not the map middle', () => {
    const cam: Cam = { cx: NaN, cy: Infinity, zoom: NaN };
    camView(992, 600, cam, 0, homePoint(run));
    // The home camera after the same clamping: the swarm at the default zoom.
    const home = homeCam(run, 992, 600);
    camView(992, 600, home);
    expect(cam).toEqual(home);
  });
});
