import { afterEach, describe, expect, it, vi } from 'vitest';
import { Lazy, withPart } from '../../src/app/lazy';
import { wantsDevScene } from '../../src/app/dev';
import { MISSION_LIST } from '../../src/game/tutorial/catalog';
import { MISSIONS } from '../../src/game/tutorial/missions';

// The flows that load on first use (#197).

/** A stand-in for the page's #ui layer: only its class list is touched. */
function fakeUi() {
  const classes = new Set<string>();
  return { classes, el: { classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) } } as unknown as HTMLElement };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => vi.useRealTimers());

describe('Lazy', () => {
  it('loads once, and keeps the value', async () => {
    let calls = 0;
    const part = new Lazy(async () => ++calls);
    expect(part.value).toBeNull();
    const [a, b] = await Promise.all([part.get(), part.get()]);
    expect([a, b, calls, part.value]).toEqual([1, 1, 1, 1]);
    await part.get();
    expect(calls).toBe(1);
  });

  it('a failed load can be tried again', async () => {
    let calls = 0;
    const part = new Lazy(async () => {
      if (++calls === 1) throw new Error('chunk gone');
      return 'ok';
    });
    await expect(part.get()).rejects.toThrow('chunk gone');
    expect(part.value).toBeNull();
    expect(await part.get()).toBe('ok');
  });

  it('prefetch swallows a failure', async () => {
    const part = new Lazy(async () => {
      throw new Error('offline');
    });
    part.prefetch();
    await tick();
    expect(part.value).toBeNull();
  });
});

describe('withPart', () => {
  it('runs at once when the part has loaded', async () => {
    const part = new Lazy(async () => 7);
    await part.get();
    const used: number[] = [];
    withPart(part, (v) => used.push(v), fakeUi().el, () => {});
    expect(used).toEqual([7]);
  });

  it('shows the spinner only for a slow load, and clears it', async () => {
    vi.useFakeTimers();
    let finish!: (v: number) => void;
    const part = new Lazy(() => new Promise<number>((r) => (finish = r)));
    const ui = fakeUi();
    const used: number[] = [];
    withPart(part, (v) => used.push(v), ui.el, () => {});
    vi.advanceTimersByTime(50);
    expect(ui.classes.has('loading')).toBe(false);
    vi.advanceTimersByTime(200);
    expect(ui.classes.has('loading')).toBe(true);
    finish(3);
    await vi.runAllTimersAsync();
    expect(used).toEqual([3]);
    expect(ui.classes.has('loading')).toBe(false);
  });

  it('drops the use when the player moved on meanwhile', async () => {
    const part = new Lazy(async () => 1);
    const used: number[] = [];
    withPart(part, (v) => used.push(v), fakeUi().el, () => {}, () => true);
    await tick();
    expect(used).toEqual([]);
    expect(part.value).toBe(1);
  });

  it('a failed load reports, and does not use', async () => {
    const part = new Lazy<number>(async () => {
      throw new Error('stale deploy');
    });
    const ui = fakeUi();
    const used: number[] = [];
    const failed: unknown[] = [];
    withPart(part, (v) => used.push(v), ui.el, (e) => failed.push(e));
    await tick();
    expect(used).toEqual([]);
    expect(String(failed[0])).toContain('stale deploy');
    expect(ui.classes.has('loading')).toBe(false);
  });
});

describe('what the main chunk knows without loading the flows', () => {
  it('the mission catalog matches the missions', () => {
    expect(MISSION_LIST.map((m) => [m.id, m.title])).toEqual(MISSIONS.map((m) => [m.id, m.title]));
  });

  it('dev scene flags', () => {
    for (const f of ['bench=4000', 'eventdemo', 'creatures', 'fortress', 'maps', 'heart=2', 'playtest']) expect(wantsDevScene(new URLSearchParams(f))).toBe(true);
    for (const f of ['', 'debug', 'net=local', 'lag=100', 'desync=40']) expect(wantsDevScene(new URLSearchParams(f))).toBe(false);
  });

  // A value import would pull the flow back into the main chunk with no error: only the build's size shows it.
  const MAIN = import.meta.glob<string>('../../src/main.ts', { query: '?raw', import: 'default', eager: true });
  it('main.ts imports the lazy flows by type only', () => {
    const src = Object.values(MAIN)[0];
    const lazy = ["'./app/campaign'", "'./app/tutorial'", "'./app/room/lifecycle'", "'./app/dev/start'", "'./app/dev/scenes'", "'./game/tutorial'", "'./game/tutorial/missions'", "'./net/mp'"];
    const bad = [...src.matchAll(/^import\s+(type\s+)?[^;]*?from\s+('[^']*')/gms)].filter((m) => !m[1] && lazy.includes(m[2])).map((m) => m[0]);
    expect(src.length).toBeGreaterThan(1000);
    expect(bad).toEqual([]);
  });
});
