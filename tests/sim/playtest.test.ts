// Tactical's extra rules (#534, #456): their code loads on first use; a match that needs it fails loudly without it.
import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/sim/setup';
import { ruleset } from '../../src/sim/rules';
import { lacksPlaytest, playtestLoaded } from '../../src/sim/playtest';
import { matchRules } from '../../src/game/matchSetup';
import { partFor, tacticalPart, variedPart } from '../../src/app/tacticalPart';
import { botMatch } from '../helpers';

describe('the code of walls, the slower pace and Convert (#534)', () => {
  it('a match with walls on needs their code; without walls it never loads', () => {
    expect(playtestLoaded()).toBe(false);
    expect(() => createWorld({ ...botMatch(3, 2), rules: { ...ruleset('tactical'), walls: true } })).toThrow(/not loaded/);
    expect(() => createWorld({ ...botMatch(3, 2), rules: ruleset('tactical') })).not.toThrow();
    // the slower pace shares their chunk, and is refused without it too
    expect(() => createWorld({ ...botMatch(3, 2), rules: { ...ruleset('tactical'), pace: true } })).toThrow(/not loaded/);
  });

  it('a Tactical skirmish needs it and Rush only the varied maps; each part brings all its match needs (#456)', async () => {
    const rush = matchRules('rush', 'conquest');
    expect(lacksPlaytest(rush)).toBe(true);
    expect(partFor(rush)).toBe(variedPart);
    await variedPart.get();
    expect(lacksPlaytest(rush)).toBe(false);
    expect(playtestLoaded()).toBe(false);
    expect(() => createWorld({ ...botMatch(3, 2), rules: rush })).not.toThrow();
    for (const mode of ['conquest', 'hold'] as const) expect(lacksPlaytest(matchRules('tactical', mode))).toBe(true);
    await tacticalPart.get();
    expect(playtestLoaded()).toBe(true);
    expect(() => createWorld({ ...botMatch(3, 2), rules: matchRules('tactical', 'conquest') })).not.toThrow();
  });
});
