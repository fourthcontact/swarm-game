import { describe, expect, it } from 'vitest';
import { MAX_PLAYERS } from '../../src/game/matchSetup';
import { TICK_HZ } from '../../src/sim/constants';
import { worldHash } from '../../src/sim/hash';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { botMatch } from '../helpers';

// Giant maps seat 12 players (#389): colors 6..11 play like the first six.
describe('a 12-player giant match (#389)', () => {
  const play = (secs: number) => {
    const w = createWorld({ ...botMatch(389, MAX_PLAYERS, 'giant'), terrain: 'standard', events: 'normal' });
    const hashes: number[] = [];
    for (let t = 0; t < secs * TICK_HZ; t++) {
      step(w, []);
      if (t % TICK_HZ === 0) hashes.push(worldHash(w));
    }
    return { w, hashes };
  };

  it('every player starts, fields an army, and plays the same twice', () => {
    const a = play(45);
    const b = play(45);
    expect(b.hashes).toEqual(a.hashes);
    for (let f = 0; f < MAX_PLAYERS; f++) {
      expect(a.w.factions[f].active, `faction ${f}`).toBe(true);
      expect(a.w.unitCount[f], `faction ${f}`).toBeGreaterThan(0);
      expect(a.w.nests.some((n) => n.owner === f), `faction ${f}`).toBe(true);
    }
  }, 60_000);
});
