import { describe, expect, it, vi } from 'vitest';
import { PeerGrace } from '../../../src/net/transport/transport';

describe('holding dropped links (PeerGrace)', () => {
  function grace(ms = 20_000) {
    const ev: string[] = [];
    const g = new PeerGrace(
      (p, up) => ev.push(`${p} ${up ? 'up' : 'down'}`),
      (p, s) => ev.push(`${p} ${s}`),
      ms,
    );
    return { g, ev };
  }

  it('a peer that reconnects in time is never reported down', () => {
    vi.useFakeTimers();
    try {
      const { g, ev } = grace();
      g.up('p');
      g.down('p');
      g.down('p'); // twice is still once
      expect(g.isHeld('p')).toBe(true);
      vi.advanceTimersByTime(19_000);
      g.up('p');
      expect(g.isHeld('p')).toBe(false);
      vi.advanceTimersByTime(60_000);
      expect(ev).toEqual(['p up', 'p lost', 'p back', 'p up']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('one that doesn’t is reported gone, then down', () => {
    vi.useFakeTimers();
    try {
      const { g, ev } = grace();
      g.up('p');
      g.down('p');
      vi.advanceTimersByTime(20_000);
      expect(ev).toEqual(['p up', 'p lost', 'p gone', 'p down']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('one that said goodbye goes at once, before or during the wait', () => {
    vi.useFakeTimers();
    try {
      const { g, ev } = grace();
      g.up('a');
      g.bye('a');
      g.down('a');
      g.up('b');
      g.down('b');
      g.bye('b');
      vi.advanceTimersByTime(60_000);
      expect(ev).toEqual(['a up', 'a down', 'b up', 'b lost', 'b down']);
      // closing drops what's held without reporting it
      g.up('c');
      g.down('c');
      g.close();
      vi.advanceTimersByTime(60_000);
      expect(ev.slice(5)).toEqual(['c up', 'c lost']);
    } finally {
      vi.useRealTimers();
    }
  });
});
