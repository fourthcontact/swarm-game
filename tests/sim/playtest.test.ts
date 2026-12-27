// Tactical's extra rules (#534, #456): their code loads on first use; a match that needs it fails loudly without it.
import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/sim/setup';
import { ruleset } from '../../src/sim/rules';
import { lacksPlaytest, playtestLoaded } from '../../src/sim/playtest';
import { matchRules } from '../../src/game/matchSetup';
import { tacticalPart } from '../../src/app/tacticalPart';
import { botMatch } from '../helpers';

describe('the code of walls, the slower pace and Convert (#534)', () => {
  it('a match with walls on needs their code; without walls it never loads', () => {
    expect(playtestLoaded()).toBe(false);
    expect(() => createWorld({ ...botMatch(3, 2), rules: { ...ruleset('tactical'), walls: true } })).toThrow(/walls/);
    expect(() => createWorld({ ...botMatch(3, 2), rules: ruleset('tactical') })).not.toThrow();
    // the slower pace shares their chunk, and is refused without it too
    expect(() => createWorld({ ...botMatch(3, 2), rules: { ...ruleset('tactical'), pace: true } })).toThrow(/pace/);
  });

  it('a Tactical skirmish needs it and Rush never does; tacticalPart brings all of it (#456)', async () => {
    expect(lacksPlaytest(matchRules('rush', 'conquest'))).toBe(false);
    for (const mode of ['conquest', 'hold'] as const) expect(lacksPlaytest(matchRules('tactical', mode))).toBe(true);
    await tacticalPart.get();
    expect(playtestLoaded()).toBe(true);
    expect(() => createWorld({ ...botMatch(3, 2), rules: matchRules('tactical', 'conquest') })).not.toThrow();
  });
});
