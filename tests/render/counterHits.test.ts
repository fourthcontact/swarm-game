import { describe, expect, it } from 'vitest';
import { beatPhase, CounterHits, flinch, FLINCH, FLINCH_MAX, STALE_SECS, type Flinch } from '../../src/render/counterHits';
import { Kind } from '../../src/sim/constants';
import { spawnUnit } from '../../src/sim/world';
import { arena, runTicks } from '../helpers';
import type { World } from '../../src/sim/world';

/** two units of the given kinds facing off, 16 apart, after a tick of fighting */
function duel(a: number, b: number) {
  const w = arena(1, 400, 400);
  const i = spawnUnit(w, 0, a, 200, 200, 200, 200, 0);
  const j = spawnUnit(w, 1, b, 216, 200, 216, 200, 0);
  runTicks(w, 2);
  const h = new CounterHits();
  h.scan(w, 0, false);
  return { w, h, i, j };
}

describe('counter hits (#470)', () => {
  it('marks a Spear on a Shield as a counter, and the Shield on the Spear as resisted', () => {
    const { w, h, i, j } = duel(Kind.Lancer, Kind.Tank);
    expect(w.beamCount).toBeGreaterThan(0);
    expect(h.strong[j]).toBe(i + 1);
    expect(h.weak[i]).toBe(j + 1);
    expect(h.strong[i]).toBe(0);
    expect(h.weak[j]).toBe(0);
  });

  it('marks nothing between even matchups', () => {
    const { h, i, j } = duel(Kind.Dot, Kind.Dot);
    expect([h.strong[i], h.strong[j], h.weak[i], h.weak[j]]).toEqual([0, 0, 0, 0]);
  });

  it('knocks a countered unit back away from its attacker, and leaves others alone', () => {
    const { w, h, i, j } = duel(Kind.Dot, Kind.Lancer);
    const out: Flinch = { dx: 0, dy: 0, c: [0, 0, 0] };
    // At the start of a beat the push is at its strongest.
    const t = (1 - ((j * 0.618034) % 1)) / 4;
    expect(beatPhase(j, t)).toBeCloseTo(0, 5);
    expect(flinch(h, w, j, w.x[j], w.y[j], 4, [100, 100, 100], t, out)).toBe(true);
    expect(Math.sign(out.dx)).toBe(Math.sign(w.x[j] - w.x[i]));
    expect(Math.hypot(out.dx, out.dy)).toBeCloseTo(4 * FLINCH, 3);
    expect(out.c[0]).toBeGreaterThan(100);
    expect(flinch(h, w, i, w.x[i], w.y[i], 4, [100, 100, 100], t, out)).toBe(false);
  });

  /** the push at the start of unit j's beat, for a unit of `size` */
  const pushAt = (h: CounterHits, w: World, j: number, size: number): number => {
    const out: Flinch = { dx: 0, dy: 0, c: [0, 0, 0] };
    const t = (1 - ((j * 0.618034) % 1)) / 4;
    flinch(h, w, j, w.x[j], w.y[j], size, [100, 100, 100], t, out);
    return Math.hypot(out.dx, out.dy);
  };

  it('caps the flinch for big units', () => {
    const { w, h, j } = duel(Kind.Lancer, Kind.Colossus);
    expect(h.strong[j]).toBeGreaterThan(0);
    expect(pushAt(h, w, j, 18)).toBeCloseTo(FLINCH_MAX, 3);
  });

  it('flashes without moving under prefers-reduced-motion', () => {
    const { w, h, j } = duel(Kind.Lancer, Kind.Tank);
    h.scan(w, 0, true);
    expect(h.strong[j]).toBeGreaterThan(0);
    expect(pushAt(h, w, j, 6)).toBe(0);
  });

  it('stops reacting once the sim stops ticking, as when paused', () => {
    const { w, h, j } = duel(Kind.Lancer, Kind.Tank);
    // Frames between ticks keep the last tick's shots...
    h.scan(w, STALE_SECS * 0.5, false);
    expect(h.strong[j]).toBeGreaterThan(0);
    // ...but a board that hasn't ticked for a while goes still.
    h.scan(w, STALE_SECS * 2, false);
    expect(h.strong[j]).toBe(0);
    // And wakes on the next tick.
    runTicks(w, 1);
    h.scan(w, STALE_SECS * 3, false);
    expect(h.strong[j]).toBeGreaterThan(0);
  });

  it('keeps every beat phase in [0, 1)', () => {
    for (let i = 0; i < 50; i++) for (const t of [0, 0.13, 7.9, 1234.5]) {
      const p = beatPhase(i, t);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThan(1);
    }
  });
});
