import { describe, expect, it } from 'vitest';
import { hasAwayRally, rallyHomeOrders } from '../../src/game/rallyHome';
import { applyCommand } from '../../src/sim/commands';
import { normalizeCommand } from '../../src/sim/sanitize';
import { arena, nest } from '../helpers';

// L: every rally point back onto its own nest (#532).

describe('rally points back home (#532)', () => {
  it('gives one rally per own nest whose rally point is away, back onto the nest', () => {
    const w = arena(5, 1200, 600);
    // off the 1/16 px grid orders are rounded to, as real nests are
    const a = nest(w, 0, 100.0123, 300.0456);
    const b = nest(w, 0, 400.07, 299.93);
    const c = nest(w, 0, 700, 300);
    const foe = nest(w, 1, 1000, 300);
    applyCommand(w, { t: 'rally', p: 0, nests: [a.id, b.id], x: 900, y: 320 });
    applyCommand(w, { t: 'rally', p: 1, nests: [foe.id], x: 500, y: 100 });
    expect(hasAwayRally(w, 0)).toBe(true);
    const orders = rallyHomeOrders(w, 0);
    expect(orders).toEqual([
      { t: 'rally', p: 0, nests: [a.id], x: a.x, y: a.y },
      { t: 'rally', p: 0, nests: [b.id], x: b.x, y: b.y },
    ]);
    // as a session sends them: rounded on the way in
    for (const o of orders) applyCommand(w, normalizeCommand(o));
    for (const n of [a, b, c]) expect([n.rallyX, n.rallyY]).toEqual([n.x, n.y]);
    expect(hasAwayRally(w, 0)).toBe(false);
    expect(rallyHomeOrders(w, 0)).toEqual([]);
    // the other player's rally point is not ours to move
    expect([foe.rallyX, foe.rallyY]).not.toEqual([foe.x, foe.y]);
  });
});
