import { describe, expect, it } from 'vitest';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { dominationHtml, keyLine, type KeyLineState } from '../../src/ui/hud/banner';
import { counterFocus, nestCardHtml, selectionHtml, WHEEL_CAPTION } from '../../src/ui/hud/cards';
import type { DominationStatus } from '../../src/sim/modes/keys';

/** You (0) and 2 against 1 and 3, or everyone alone. */
const setup = (teams: boolean): MatchSetup => ({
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
});

describe('HUD cards (#336)', () => {
  it('says what is selected and what a right-click does', () => {
    expect(selectionHtml(0, 0)).toBe('<small>Drag to select your dots</small>');
    expect(selectionHtml(12, 0)).toBe('<b>12</b> dots<small>right-click to send</small>');
    expect(selectionHtml(0, 2)).toBe('<b>2</b> nests<small>right-click to set rally</small>');
    expect(selectionHtml(3, 1)).toBe('<b>3</b> dots · <b>1</b> nest<small>right-click to send</small>');
  });

  it('lights the kinds that are a fifth of the group, and speaks to the largest', () => {
    expect(counterFocus(null)).toEqual({ on: new Set(), caption: WHEEL_CAPTION });
    expect(counterFocus({ counts: [0, 0, 0, 0], enemy: false }).caption).toBe(WHEEL_CAPTION);
    const own = counterFocus({ counts: [10, 1, 5, 0], enemy: false });
    expect([...own.on]).toEqual([0, 2]);
    expect(own.caption).toMatch(/^Swarmers/);
    // A tie goes to the first kind.
    expect(counterFocus({ counts: [0, 4, 4, 0], enemy: true }).caption).toBe('Enemy Shields: answer with Spears');
  });

  it("names a nest's owner by side only in a team match", () => {
    for (const team of [false, true]) {
      const w = createWorld(setup(team));
      const names = (f: number) => `P${f}`;
      const ally = w.nests.find((n) => n.owner === 2)!;
      const foe = w.nests.find((n) => n.owner === 1)!;
      const mine = w.nests.find((n) => n.owner === 0)!;
      const desk = (n: typeof ally) => nestCardHtml(w, 0, n, false, team, names);
      expect(desk(ally)).toContain(team ? '◆ Ally: P2' : '— P2');
      expect(desk(foe)).toContain(team ? 'Enemy: P1' : '— P1');
      expect(desk(mine)).toContain('— Yours');
      // Only your own nest says what its next level costs.
      expect(desk(mine)).toContain('Next: <b>Lv');
      expect(desk(foe)).not.toContain('Next:');
      const phone = nestCardHtml(w, 0, ally, true, team, names);
      expect(phone).not.toContain('<small>');
      expect(phone.includes('◆ Ally')).toBe(team);
    }
  });

  it('escapes an owner’s typed name (#405)', () => {
    for (const team of [false, true]) {
      const w = createWorld(setup(team));
      const foe = w.nests.find((n) => n.owner === 1)!;
      const card = nestCardHtml(w, 0, foe, false, team, () => '<img src=x>');
      expect(card).not.toContain('<img');
      expect(card).toContain('&#60;img');
    }
  });
});

describe('HUD domination text (#336)', () => {
  const base: KeyLineState = { sealLeft: 0, watching: false, rate: 0, held: 0, topHeld: 0, total: 3, fought: 0, securing: false };

  it('tells your side what to do about the key nests', () => {
    expect(keyLine({ ...base, sealLeft: 90 })).toBe('Key nests open in 0:03');
    expect(keyLine({ ...base, watching: true, rate: 2 })).toBe('Key nests');
    expect(keyLine({ ...base, rate: 2, held: 2 })).toBe('Key nests: you score on 2 of 3');
    expect(keyLine({ ...base, held: 1, topHeld: 1 })).toBe('Key nests: tied, take another to score');
    expect(keyLine({ ...base, held: 1, topHeld: 2 })).toBe('Key nests: a rival holds more, take theirs');
    expect(keyLine({ ...base, fought: 1 })).toBe('Key nests: contested, clear them to score');
    expect(keyLine({ ...base, securing: true })).toBe('Key nests: securing yours');
    expect(keyLine(base)).toBe('Key nests: take one to score');
  });

  it('names the side about to win and what to do', () => {
    const ds: DominationStatus = { team: 1, face: 1, left: 300, held: 8, need: 10, toBreak: 2, frac: 0.5, keys: false, paused: false };
    const them = { name: 'Magenta', plural: false };
    expect(dominationHtml(ds, them, false, 14)).toBe('<b>Magenta is dominating</b> · take back 2 nests to stop it');
    expect(dominationHtml(ds, { name: 'You', plural: true }, true, 14)).toBe('<b>You are dominating</b> · hold 10 of 14 nests');
    const keys = dominationHtml({ ...ds, keys: true, held: 2, need: 3 }, them, false, 14);
    expect(keys).toContain('about to win');
    expect(keys).toContain('take or contest their key nests (2 of 3)');
  });
});
