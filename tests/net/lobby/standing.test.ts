import { describe, expect, it } from 'vitest';
import { createWorld } from '../../../src/sim/setup';
import { ordinal, placingOf } from '../../../src/game/standing';

describe('where you finished (#183)', () => {
  it('places a faction knocked out behind everyone still in', () => {
    const w = createWorld({ seed: 3, size: 'small', players: [0, 1, 2, 3].map((f) => ({ faction: f, team: f, human: f === 0, ...(f ? { bot: { difficulty: 1, personality: 'expander' as const } } : {}) })) });
    w.factions[2].eliminated = true; // out earlier
    w.factions[0].eliminated = true; // out now
    expect(placingOf(w, 0)).toEqual({ place: 3, of: 4 });
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 103].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '103rd']);
  });
});
