import { describe, expect, it } from 'vitest';
import { arena, nest } from '../helpers';
import * as keys from '../../src/sim/modes/keys';
import * as step from '../../src/sim/step';

// sim/modes/keys.ts (#326): the key-nest and domination helpers moved out of step.ts.
describe('sim/modes/keys', () => {
  it('step.ts still re-exports the same helpers', () => {
    for (const name of ['dominationBanner', 'dominationStatus', 'keyEta', 'keyHeld', 'keyRate', 'keyRates', 'keyScores', 'keyScoring', 'keyTarget', 'keyTeam', 'soonestKeyWin'] as const) {
      expect(step[name]).toBe(keys[name]);
    }
  });

  it('teamFace picks the live member holding the most nests, or -1', () => {
    const w = arena(1, 900, 500);
    w.factions[2].active = true;
    w.setTeam(2, 0);
    nest(w, 0, 100, 100);
    nest(w, 2, 300, 100);
    nest(w, 2, 500, 100);
    expect(keys.teamFace(w, 0)).toBe(2);
    w.factions[2].eliminated = true;
    expect(keys.teamFace(w, 0)).toBe(0);
    expect(keys.teamFace(w, 3)).toBe(-1);
  });
});
