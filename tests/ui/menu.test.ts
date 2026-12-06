import { describe, expect, it } from 'vitest';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { FACTION_NAMES } from '../../src/content/factions';
import { DIFFICULTY_NAMES, DIFFICULTY_ORDER } from '../../src/sim/ai/bot';
import { how } from '../../src/ui/menu/end';
import { difficultyOptions } from '../../src/ui/menu/setup';

/** You (0) and 2 against 1 and 3, or everyone alone. */
const world = (teams: boolean) => {
  const setup: MatchSetup = {
    seed: 7,
    size: 'medium',
    terrain: 'standard',
    events: 'calm',
    players: [0, 1, 2, 3].map((f) => ({
      faction: f,
      team: teams ? f % 2 : f,
      human: f === 0,
      ...(f ? { bot: { difficulty: 0, personality: 'rusher' as const } } : {}),
    })),
  };
  return createWorld(setup);
};

describe('end screen line (#337)', () => {
  it('names the winner and how they won', () => {
    const w = world(false);
    w.winnerTeam = w.teamOf[0];
    w.winReason = 'domination';
    expect(how(w, 0)).toBe('You won by <b>domination</b>');
    w.winnerTeam = w.teamOf[1];
    w.winReason = 'elimination';
    expect(how(w, 0)).toBe(`${FACTION_NAMES[1]} won by <b>elimination</b>`);
  });

  it('says "Your team" when you won with allies', () => {
    const w = world(true);
    w.winnerTeam = w.teamOf[0];
    w.winReason = 'citadel';
    expect(how(w, 0)).toBe('Your team took <b>the citadel</b>');
  });

  it('a resigner is told they resigned, whoever won', () => {
    const w = world(false);
    w.factions[0].resigned = true;
    w.winnerTeam = w.teamOf[1];
    w.winReason = 'resign';
    expect(how(w, 0)).toBe('You <b>resigned</b>');
  });

  it('without a winner: eliminated, or just over', () => {
    const w = world(false);
    expect(how(w, 0)).toBe('Match over');
    w.factions[0].eliminated = true;
    expect(how(w, 0)).toBe('You were eliminated');
  });
});

describe('difficulty options (#337)', () => {
  it('lists every difficulty, easiest first, with the pick selected', () => {
    const html = difficultyOptions(DIFFICULTY_ORDER[1]);
    const opts = [...html.matchAll(/<option value="(\d+)"( selected)?>([^<]*)</g)];
    expect(opts.map((o) => Number(o[1]))).toEqual([...DIFFICULTY_ORDER]);
    expect(opts.map((o) => o[3])).toEqual(DIFFICULTY_ORDER.map((k) => DIFFICULTY_NAMES[k]));
    expect(opts.filter((o) => o[2]).map((o) => Number(o[1]))).toEqual([DIFFICULTY_ORDER[1]]);
  });
});
