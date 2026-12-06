import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/sim/ai/bot';
import { PERSONALITY, tame } from '../../src/sim/ai/bot/config';
import { isPlayer, playerMask } from '../../src/sim/ai/bot/gentle';
import { spendable } from '../../src/sim/ai/bot/powers';
import configSource from '../../src/sim/ai/bot/config.ts?raw';
import { arena } from '../helpers';

// The bot helpers the split (#344) put in their own modules.
describe('bot helpers (#344)', () => {
  it('config.ts imports nothing, so net and UI can load it without Bot', () => {
    expect(configSource).not.toMatch(/^import /m);
  });

  it('tame tones a personality down and keeps the rest', () => {
    const t = tame(PERSONALITY.rusher);
    expect(t.enemy).toBe(1);
    expect(t.reach).toBe(1);
    expect(t.reserve).toBe(0.25);
    expect(t.eagerSurge).toBe(false);
    expect(t.neutral).toBe(PERSONALITY.rusher.neutral);
    // A copy: the shared table is untouched.
    expect(PERSONALITY.rusher.enemy).toBe(1.5);
    expect(tame(PERSONALITY.turtler).reserve).toBe(PERSONALITY.turtler.reserve);
  });

  it('playerMask holds the human seats no bot drives', () => {
    const w = arena(1, 600, 600);
    w.factions[2].active = true;
    w.factions[0].human = true;
    w.factions[1].human = true;
    w.bots.push(new Bot(1, { difficulty: 4, personality: 'rusher' }, 1));
    const m = playerMask(w);
    expect(m).toBe(1);
    expect(isPlayer(m, 0)).toBe(true);
    expect(isPlayer(m, 1)).toBe(false);
    expect(isPlayer(m, -1)).toBe(false);
  });

  it('spendable keeps the Nova reserve once the army is big', () => {
    const w = arena(1, 600, 600);
    const b = new Bot(0, { difficulty: 2, personality: 'rusher' }, 1);
    w.factions[0].energy = 40;
    w.unitCount[0] = 10;
    expect(spendable(b, w, 30)).toBe(true);
    w.unitCount[0] = 30;
    expect(spendable(b, w, 30)).toBe(false);
    expect(spendable(b, w, 15)).toBe(true);
  });
});
