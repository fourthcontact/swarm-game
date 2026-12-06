import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FADE, Fader, type Veil } from '../../src/ui/common/fade';

const veil = (): Veil => ({ style: { opacity: '', transition: '', pointerEvents: '', visibility: '' } });

describe('Fader (#299)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('swaps once the veil is up, then clears it and runs then', () => {
    const v = veil();
    const f = new Fader(v, () => false);
    const log: string[] = [];
    f.through(() => log.push(`swap ${v.style.opacity}`), FADE.screen, () => log.push(`then ${v.style.opacity}`));
    expect(v.style.opacity).toBe('1');
    expect(v.style.pointerEvents).toBe('auto');
    vi.advanceTimersByTime(FADE.screen.out - 1);
    expect(log).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(log).toEqual(['swap 1']);
    expect(v.style.opacity).toBe('0');
    expect(v.style.pointerEvents).toBe('auto');
    vi.advanceTimersByTime(FADE.screen.in);
    expect(log).toEqual(['swap 1', 'then 0']);
    expect(v.style.pointerEvents).toBe('none');
    expect(v.style.visibility).toBe('hidden');
    expect(f.busy).toBe(false);
  });

  it('with reduced motion swaps at once, with no veil', () => {
    const v = veil();
    const f = new Fader(v, () => true);
    const log: string[] = [];
    f.through(() => log.push('swap'), FADE.battle, () => log.push('then'));
    expect(log).toEqual(['swap', 'then']);
    expect(v.style.visibility).toBe('hidden');
    expect(f.arrival()).toBe(0);
  });

  it('runs a waiting swap before a new one, each exactly once', () => {
    const f = new Fader(veil(), () => false);
    const log: string[] = [];
    f.through(() => log.push('a'), FADE.screen, () => log.push('a then'));
    vi.advanceTimersByTime(50);
    f.through(() => log.push('b'));
    expect(log).toEqual(['a']);
    vi.advanceTimersByTime(FADE.screen.out + FADE.screen.in);
    expect(log).toEqual(['a', 'b']);
  });

  it('clears the veil even when the swap throws', () => {
    const v = veil();
    const f = new Fader(v, () => false);
    f.through(() => {
      throw new Error('boom');
    });
    expect(() => vi.advanceTimersByTime(FADE.screen.out)).toThrow('boom');
    vi.advanceTimersByTime(FADE.screen.in);
    expect(v.style.opacity).toBe('0');
    expect(v.style.pointerEvents).toBe('none');
  });

  it('starts a new fade even when the waiting swap throws', () => {
    const v = veil();
    const f = new Fader(v, () => false);
    const log: string[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    f.through(() => {
      throw new Error('boom');
    });
    f.through(() => log.push('b'));
    vi.advanceTimersByTime(FADE.screen.out + FADE.screen.in);
    expect(log).toEqual(['b']);
    expect(v.style.opacity).toBe('0');
    expect(v.style.pointerEvents).toBe('none');
  });
});
