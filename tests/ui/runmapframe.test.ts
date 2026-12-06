import { describe, expect, it } from 'vitest';
import { newRun, revealed } from '../../src/campaign/run';
import { FOG_HZ, FogLayer, fogDue, type FogKey } from '../../src/ui/campaign/runmap/fog';
import { FramePace } from '../../src/ui/campaign/pace';
import { disposeNode, onDispose } from '../../src/ui/common/dom';
import { DotBuckets } from '../../src/ui/campaign/dotbuckets';

/** A 2D context that counts what it's asked to do. */
function fakeContext() {
  const calls: string[] = [];
  const log = (name: string) => (..._: unknown[]) => void calls.push(name);
  const gradient = () => ({ addColorStop: () => {} });
  const g = {
    calls,
    alphas: [] as number[],
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '' as unknown,
    setTransform: log('setTransform'),
    clearRect: log('clearRect'),
    fillRect: log('fillRect'),
    beginPath: log('beginPath'),
    moveTo: log('moveTo'),
    arc: log('arc'),
    fill() {
      calls.push('fill');
      g.alphas.push(g.globalAlpha);
    },
    createRadialGradient: (...a: unknown[]) => (log('radial')(...a), gradient()),
    createLinearGradient: (...a: unknown[]) => (log('linear')(...a), gradient()),
  };
  return g;
}
const count = (calls: string[], name: string) => calls.filter((c) => c === name).length;

describe('run map fog (#386)', () => {
  const run = newRun('fog-test', 0, 'swarm', 0);
  const known = revealed(run);
  const view = { s: 1, ox: 10, oy: 20 };

  it('makes its gradients once, and the wave again only on a resize', () => {
    const fg = fakeContext();
    const canvas = { width: 0, height: 0, getContext: () => fg } as unknown as HTMLCanvasElement;
    const layer = new FogLayer(canvas);
    const g = fakeContext() as unknown as CanvasRenderingContext2D;
    layer.draw(g, run, known, view, 800, 600, 0, 1);
    expect(count(fg.calls, 'radial')).toBe(4); // three cloud hues, the window
    expect(count(fg.calls, 'linear')).toBe(1);
    expect(canvas.width).toBe(200);
    // Clouds, wave and a window for each known node, each one fill.
    const fills = count(fg.calls, 'fillRect');
    expect(fills).toBe(1 + 18 + 1 + known.size);
    for (let f = 1; f < 40; f++) layer.draw(g, run, known, view, 800, 600, f / 10, 1);
    expect(count(fg.calls, 'radial')).toBe(4);
    expect(count(fg.calls, 'linear')).toBe(1);
    layer.draw(g, run, known, view, 1000, 600, 5, 1);
    expect(count(fg.calls, 'radial')).toBe(4);
    expect(count(fg.calls, 'linear')).toBe(2);
  });

  it('redraws at FOG_HZ while the camera is still', () => {
    const fg = fakeContext();
    const canvas = { width: 0, height: 0, getContext: () => fg } as unknown as HTMLCanvasElement;
    const layer = new FogLayer(canvas);
    const g = fakeContext() as unknown as CanvasRenderingContext2D;
    // Two seconds at 60 Hz.
    for (let f = 0; f < 120; f++) layer.draw(g, run, known, view, 800, 600, f / 60, 1);
    const redraws = count(fg.calls, 'clearRect');
    expect(redraws).toBeGreaterThanOrEqual(2 * FOG_HZ - 1);
    expect(redraws).toBeLessThanOrEqual(2 * FOG_HZ + 1);
  });

  it('redraws at once when the camera, the size or the known set changes', () => {
    const k = (o: Partial<FogKey> = {}): FogKey => ({ time: 1, ox: 0, oy: 0, s: 1, cw: 800, ch: 600, known, ...o });
    expect(fogDue(null, k())).toBe(true);
    expect(fogDue(k(), k({ time: 1.01 }))).toBe(false);
    expect(fogDue(k(), k({ time: 1 + 1 / FOG_HZ }))).toBe(true);
    expect(fogDue(k(), k({ time: 1.01, ox: 1 }))).toBe(true);
    expect(fogDue(k(), k({ time: 1.01, oy: 1 }))).toBe(true);
    expect(fogDue(k(), k({ time: 1.01, s: 1.1 }))).toBe(true);
    expect(fogDue(k(), k({ time: 1.01, cw: 801 }))).toBe(true);
    expect(fogDue(k(), k({ time: 1.01, ch: 601 }))).toBe(true);
    expect(fogDue(k(), k({ time: 1.01, known: new Set(known) }))).toBe(true);
  });
});

describe('run map frame pacing (#386)', () => {
  const drawn = (hz: number, busy: boolean, seconds = 1) => {
    const pace = new FramePace();
    let n = 0;
    for (let f = 0; f < hz * seconds; f++) if (pace.due(1000 + (f * 1000) / hz, busy)) n++;
    return n;
  };

  it('a 60 Hz screen draws every frame', () => {
    expect(drawn(60, false)).toBe(60);
  });

  it('a 120 Hz screen draws at 60 Hz when idle and every frame when busy', () => {
    expect(drawn(120, false)).toBe(60);
    expect(drawn(120, true)).toBe(120);
  });

  it('a 90 Hz screen draws at 60 Hz when idle', () => {
    expect(drawn(90, false)).toBe(60);
  });

  it('letting go after a busy stretch on a 120 Hz screen goes straight back to 60 Hz', () => {
    const pace = new FramePace();
    const at = (f: number) => 1000 + (f * 1000) / 120;
    // Three seconds of dragging, then one idle second.
    for (let f = 0; f < 360; f++) expect(pace.due(at(f), true)).toBe(true);
    let n = 0;
    for (let f = 360; f < 480; f++) if (pace.due(at(f), false)) n++;
    expect(n).toBeGreaterThanOrEqual(59);
    expect(pace.due(at(480), false) || pace.due(at(481), false)).toBe(true);
  });

  it('a slow frame never makes the next one wait', () => {
    const pace = new FramePace();
    expect(pace.due(0, false)).toBe(true);
    expect(pace.due(100, false)).toBe(true);
    expect(pace.due(117, false)).toBe(true);
  });
});

describe('dot buckets (#386)', () => {
  it('fills each alpha step once, in step order, and skips the invisible step', () => {
    const b = new DotBuckets(40);
    const g = fakeContext();
    b.add(20, 1, 1, 1);
    b.add(0, 2, 2, 1);
    b.add(5.4, 3, 3, 1);
    b.add(20, 4, 4, 1);
    b.fill(g as unknown as CanvasRenderingContext2D);
    expect(g.alphas).toEqual([5 / 40, 20 / 40]);
    const wide = new DotBuckets(400);
    const g2 = fakeContext();
    wide.add(300, 0, 0, 1);
    wide.fill(g2 as unknown as CanvasRenderingContext2D);
    expect(g2.alphas).toEqual([300 / 400]);
    expect(count(g.calls, 'arc')).toBe(3);
    expect(g.globalAlpha).toBe(1);
  });

  it('keeps each step in the order its dots came', () => {
    const b = new DotBuckets(4);
    const xs: number[] = [];
    const g = { ...fakeContext(), moveTo: (x: number) => xs.push(x) };
    b.add(2, 10, 0, 0);
    b.add(1, 20, 0, 0);
    b.add(2, 30, 0, 0);
    b.add(1, 40, 0, 0);
    b.fill(g as unknown as CanvasRenderingContext2D);
    expect(xs).toEqual([20, 40, 10, 30]);
  });

  it('reuses its buffers from frame to frame', () => {
    const b = new DotBuckets(40);
    const g = fakeContext() as unknown as CanvasRenderingContext2D;
    const frame = () => {
      b.clear();
      for (let i = 0; i < 1000; i++) b.add(i % 41, i, i, 1);
      b.fill(g);
    };
    frame();
    const cap = b.capacity;
    expect(cap).toBeGreaterThanOrEqual(1000);
    for (let f = 0; f < 10; f++) frame();
    expect(b.capacity).toBe(cap);
  });
});

describe('screen disposal (#386)', () => {
  it('runs what was registered once', () => {
    const node = {};
    let n = 0;
    onDispose(node, () => n++);
    onDispose(node, () => (n += 10));
    disposeNode(node);
    expect(n).toBe(11);
    disposeNode(node);
    expect(n).toBe(11);
    disposeNode({});
  });
});
