// Playtest rules (#534): the walls code loads on first use; a match that needs it fails loudly without it.
import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/sim/setup';
import { ruleset } from '../../src/sim/rules';
import { playtestLoaded } from '../../src/sim/playtest';
import { playtestRules } from '../../src/game/playtest';
import { botMatch } from '../helpers';

describe('playtest rules (#534)', () => {
  it('a match with walls on needs their code; without walls it never loads', () => {
    expect(playtestLoaded()).toBe(false);
    expect(() => createWorld({ ...botMatch(3, 2), rules: { ...ruleset('tactical'), walls: true } })).toThrow(/walls/);
    expect(() => createWorld({ ...botMatch(3, 2), rules: ruleset('tactical') })).not.toThrow();
    // the slower pace shares their chunk, and is refused without it too
    expect(() => createWorld({ ...botMatch(3, 2), rules: { ...ruleset('tactical'), pace: true } })).toThrow(/pace/);
  });

  it('?walls turns walls and retype on for Tactical only', () => {
    expect(playtestRules(ruleset('tactical'), true)).toEqual({ ...ruleset('tactical'), walls: true, retype: true });
    expect(playtestRules(ruleset('rush'), true)).toEqual(ruleset('rush'));
    expect(playtestRules(ruleset('tactical'), false)).toEqual(ruleset('tactical'));
  });
});
