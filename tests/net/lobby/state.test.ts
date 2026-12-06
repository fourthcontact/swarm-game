import { describe, expect, it } from 'vitest';
import { playerCharacter } from '../../../src/game/character';
import { nameOf, validRow, type SeatRow } from '../../../src/net/lobby/state';
import { MAX_SEATS } from '../../../src/net/wire/protocol';

// The helpers the host uses from the lobby's pure state (#347).
describe('lobby state helpers (#347)', () => {
  it('validRow takes each kind of seat and refuses a bad one', () => {
    const ok: SeatRow[] = [
      { k: 'open', team: 0 },
      { k: 'closed', team: MAX_SEATS - 1 },
      { k: 'bot', team: 1, difficulty: 2, personality: 'random' },
      { k: 'human', team: 2, peer: 'A', char: 7, mobile: false, ready: true },
    ];
    for (const r of ok) expect(validRow(r)).toBe(true);
    const bad = [
      { k: 'open', team: MAX_SEATS },
      { k: 'open', team: 1.5 },
      { k: 'bot', team: 0, difficulty: 2, personality: 'nobody' },
      { k: 'human', team: 0, peer: 'x'.repeat(65), char: 1, mobile: false },
      { k: 'human', team: 0, peer: 'A', char: -1, mobile: false },
      { k: 'human', team: 0, peer: 'A', char: 1, mobile: 'no' },
      { k: 'ghost', team: 0 },
      null,
    ] as unknown as SeatRow[];
    for (const r of bad) expect(validRow(r)).toBe(false);
  });

  it('nameOf names a human seat by its character, and no other', () => {
    expect(nameOf({ k: 'human', team: 0, peer: 'A', char: 42, mobile: false })).toBe(playerCharacter(42).name);
    expect(nameOf({ k: 'bot', team: 0, difficulty: 1, personality: 'random' })).toBeNull();
    expect(nameOf({ k: 'open', team: 0 })).toBeNull();
  });
});
