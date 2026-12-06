import { describe, expect, it, vi } from 'vitest';
import { Lru } from '../../src/common/lru';
import { timers } from '../../src/ui/common/timers';

describe('Lru (#317)', () => {
  it('keeps the most recently used entries', () => {
    const c = new Lru<number, string>(3);
    for (let i = 0; i < 3; i++) c.set(i, `v${i}`);
    expect(c.get(0)).toBe('v0'); // 0 is now the newest
    c.set(3, 'v3');
    expect(c.size).toBe(3);
    expect(c.has(1)).toBe(false);
    expect([0, 2, 3].map((k) => c.get(k))).toEqual(['v0', 'v2', 'v3']);
    c.set(2, 'w2');
    c.set(4, 'v4');
    expect(c.has(0)).toBe(false);
    expect(c.get(2)).toBe('w2');
  });

  it('stays at its bound however many keys go through it', () => {
    const c = new Lru<number, number>(50);
    for (let i = 0; i < 10_000; i++) c.set(i, i);
    expect(c.size).toBe(50);
    expect(c.get(9_999)).toBe(9_999);
    expect(c.get(9_949)).toBeUndefined();
  });
});

describe('screen timers (#317)', () => {
  it('clear cancels what is pending; fired ones leave the set', () => {
    vi.useFakeTimers();
    try {
      const t = timers();
      const got: string[] = [];
      t.later(() => got.push('a'), 100);
      t.later(() => got.push('b'), 300);
      expect(t.size).toBe(2);
      vi.advanceTimersByTime(150);
      expect(got).toEqual(['a']);
      expect(t.size).toBe(1);
      t.clear();
      vi.advanceTimersByTime(1000);
      expect(got).toEqual(['a']);
      expect(t.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
