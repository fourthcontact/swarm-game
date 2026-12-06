import { describe, expect, it } from 'vitest';
import { newRun, revealed } from '../../src/campaign/run';
import { camView, homeCam, homePoint, type Cam, type View } from '../../src/ui/campaign/mapcam';
import { CAMP_AT, FLY, flyStep, pickNode, zoomAbout, type Flight } from '../../src/ui/campaign/runmap/camera';
import { ANIM, introFrame, mapState } from '../../src/ui/campaign/runmap/state';

const W = 992, H = 600;

describe('run map camera (#334)', () => {
  const run = newRun('runmapcam', 0, 'swarm', 0);
  const viewOf = (cam: Cam) => camView(W, H, cam, 0, homePoint(run));

  it('zoomAbout keeps the map point under the pointer in place', () => {
    const cam = homeCam(run, W, H);
    const before = viewOf(cam);
    const px = 300, py = 200;
    const mx = (px - before.ox) / before.s, my = (py - before.oy) / before.s;
    zoomAbout(cam, before, px, py, 1.5, viewOf);
    const after = viewOf(cam);
    expect(after.s).toBeGreaterThan(before.s);
    expect((px - after.ox) / after.s).toBeCloseTo(mx);
    expect((py - after.oy) / after.s).toBeCloseTo(my);
  });

  it('zoomAbout leaves the camera alone on a view with no scale (#304)', () => {
    const cam = homeCam(run, W, H);
    const copy = { ...cam };
    zoomAbout(cam, { s: 0, ox: 0, oy: 0 }, 10, 10, 2, viewOf);
    expect(cam).toEqual(copy);
  });

  it('flyStep eases from start to end, zoom in log space, and lands after FLY ms', () => {
    const fly: Flight = { from: { cx: 0, cy: 0, zoom: 1 }, to: { cx: 100, cy: 50, zoom: 4 }, t0: 1000 };
    const cam = { ...fly.from };
    expect(flyStep(cam, fly, 1000, false)).toBe(false);
    expect(cam).toEqual(fly.from);
    expect(flyStep(cam, fly, 1000 + FLY / 2, false)).toBe(false);
    expect(cam.cx).toBeCloseTo(50);
    expect(cam.zoom).toBeCloseTo(2);
    expect(flyStep(cam, fly, 1000 + FLY, false)).toBe(true);
    expect(cam).toEqual(fly.to);
  });

  it('flyStep with reduced motion lands at once', () => {
    const fly: Flight = { from: { cx: 0, cy: 0, zoom: 1 }, to: { cx: 100, cy: 50, zoom: 4 }, t0: 1000 };
    const cam = { ...fly.from };
    expect(flyStep(cam, fly, 1000, true)).toBe(true);
    expect(cam).toEqual(fly.to);
  });

  // The node farthest from yours among `ids`: nothing else (your node, its camp badge) is near it.
  const farthest = (ids: number[]) => {
    const here = run.nodes[run.at];
    const d = (id: number) => (run.nodes[id].x - here.x) ** 2 + (run.nodes[id].y - here.y) ** 2;
    return run.nodes[ids.reduce((a, b) => (d(b) > d(a) ? b : a))];
  };

  it('pickNode finds a known node under the point, your node from its camp symbol, and nothing in empty space', () => {
    const view: View = { s: 1, ox: 0, oy: 0 };
    const known = revealed(run);
    const others = [...known].filter((id) => id !== run.at);
    expect(others.length).toBeGreaterThan(0);
    const other = farthest(others);
    expect(pickNode(run, known, view, { x: other.x + 5, y: other.y }, 1)).toBe(other.id);
    const here = run.nodes[run.at];
    expect(pickNode(run, known, view, { x: here.x + 12 * CAMP_AT, y: here.y - 12 * CAMP_AT }, 1)).toBe(run.at);
    expect(pickNode(run, known, view, { x: -1000, y: -1000 }, 1)).toBe(null);
  });

  it('pickNode skips nodes you do not know about', () => {
    const view: View = { s: 1, ox: 0, oy: 0 };
    const known = revealed(run);
    const hiddenIds = run.nodes.map((n) => n.id).filter((id) => !known.has(id));
    expect(hiddenIds.length).toBeGreaterThan(0);
    const hidden = farthest(hiddenIds);
    expect(pickNode(run, new Set([run.at]), view, { x: hidden.x, y: hidden.y }, 1)).toBe(null);
    expect(pickNode(run, new Set([run.at, hidden.id]), view, { x: hidden.x, y: hidden.y }, 1)).toBe(hidden.id);
  });
});

describe('run map state (#334)', () => {
  const run = newRun('runmapstate', 0, 'swarm', 0);

  it('starts with nothing chosen, no camera, and shows what you know', () => {
    const s = mapState(run, { from: 0, fresh: [3, 4] });
    expect(s.selected).toBe(null);
    expect(s.cam).toBe(null);
    expect(s.shown).toBe(s.known);
    expect([...s.fresh]).toEqual([3, 4]);
  });

  it('introFrame with no intro is the finished state', () => {
    expect(introFrame(null, 0, 7)).toEqual({ k: 1, bloomT: 7, freshT: 1 });
  });

  it('introFrame grows the Bloom over ANIM and sinks the swallowed nodes after it starts', () => {
    const intro = { from: 2, fresh: [] };
    expect(introFrame(intro, -1, 6)).toEqual({ k: 0, bloomT: 2, freshT: 0 });
    const mid = introFrame(intro, ANIM / 2, 6);
    expect(mid.k).toBeCloseTo(0.5);
    expect(mid.bloomT).toBeCloseTo(4);
    expect(mid.freshT).toBe(0);
    expect(introFrame(intro, ANIM * 2, 6)).toEqual({ k: 1, bloomT: 6, freshT: 1 });
  });
});
