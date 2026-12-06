import { describe, expect, it } from 'vitest';
import { feedStatus, headingTo, selectArmy } from '../../src/game/tutorial/helpers';
import { map, nest, solo } from '../../src/game/tutorial/maps';
import type { StepCtx } from '../../src/game/tutorial';
import { NestType } from '../../src/sim/constants';
import { createWorld } from '../../src/sim/setup';

// The helpers the mission scripts share, now in their own module (#339).
describe('tutorial helpers (#339)', () => {
  const setup = () => solo(map([nest(170, 340, NestType.Hive, 0, 12), nest(480, 300, NestType.Hive, -1, 3)]));
  const ctx = (): StepCtx => ({ w: createWorld(setup()), human: 0, log: [] });
  const mine = (c: StepCtx) => {
    const out: number[] = [];
    for (let i = 0; i < c.w.n; i++) if (c.w.alive[i] && c.w.owner[i] === c.human) out.push(i);
    return out;
  };

  it('map and nest build a small map with a human player', () => {
    const s = setup();
    expect(s.map!.width).toBe(1100);
    expect(s.map!.nests[0]).toMatchObject({ x: 170, y: 340, type: NestType.Hive, level: 1, player: 0, garrison: 12 });
    expect(s.players).toHaveLength(1);
    expect(s.players[0].human).toBe(true);
  });

  it('headingTo reads each dot’s order point', () => {
    const c = ctx();
    const units = mine(c);
    expect(units.length).toBeGreaterThan(0);
    for (const i of units) [c.w.ox[i], c.w.oy[i]] = [170, 340];
    const far = { x: 900, y: 100, r: 20 }, near = { x: 480, y: 300, r: 20 };
    expect(headingTo(c, [far, near])).toEqual([false, false]);
    [c.w.ox[units[0]], c.w.oy[units[0]]] = [485, 305];
    expect(headingTo(c, [far, near])).toEqual([false, true]);
  });

  it('selectArmy boxes the player’s dots', () => {
    const c = ctx();
    const [a] = selectArmy(c);
    expect(a.t).toBe('drag');
    if (a.t !== 'drag') return;
    for (const i of mine(c)) {
      expect(c.w.x[i]).toBeGreaterThan(a.from[0]);
      expect(c.w.y[i]).toBeGreaterThan(a.from[1]);
      expect(c.w.x[i]).toBeLessThan(a.to[0]);
      expect(c.w.y[i]).toBeLessThan(a.to[1]);
    }
    expect(selectArmy({ ...c, human: 5 })).toEqual([]);
  });

  it('feedStatus counts dots near your own nest only', () => {
    const c = ctx();
    expect(feedStatus(c, 1)).toBeNull();
    expect(feedStatus(c, 0)).toMatch(/Dots near your nest: <b>\d+<\/b>, it needs \d+/);
  });
});
