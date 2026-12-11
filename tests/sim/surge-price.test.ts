import { afterEach, describe, expect, it } from 'vitest';
import { modsFor } from '../../src/campaign/rewards';
import { Proxy } from '../../src/proxy/proxy';
import { applyCommand, surgeCost, surgeOrderCost, surgePick } from '../../src/sim/commands';
import { Kind, POWER, TICK_HZ } from '../../src/sim/constants';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, botMatch, runTicks } from '../helpers';

// Surge priced by its selection (#469). Each test sets the per-dot term
// itself, so it holds whatever numbers constants.ts proposes.

const power = { ...POWER };
afterEach(() => void Object.assign(POWER, power));
const on = (perDot = 0.25, free = 30) => Object.assign(POWER, { surgeCost: 30, surgePerDot: perDot, surgeFree: free });

/** n of faction 0's Swarmers in a row from (x, y), 6 px apart; their slots. */
function row(w: World, n: number, x = 200, y = 200, f = 0): number[] {
  return Array.from({ length: n }, (_, i) => spawnUnit(w, f, Kind.Dot, x + i * 6, y, x + i * 6, y, 0));
}
const uids = (w: World, slots: number[]) => slots.map((s) => w.uid[s]);

describe('Surge price by selection (#469)', () => {
  it('is the flat price whatever the selection while the per-dot term is 0', () => {
    Object.assign(POWER, { surgePerDot: 0 });
    const w = arena(1, 800, 400);
    for (const n of [0, 1, 30, 100, 400]) expect(surgeCost(w, 0, n)).toBe(POWER.surgeCost);
  });

  it('adds the per-dot term past the free dots, rounded', () => {
    on(0.25, 30);
    const w = arena(1, 800, 400);
    expect(surgeCost(w, 0, 0)).toBe(30);
    expect(surgeCost(w, 0, 30)).toBe(30);
    expect(surgeCost(w, 0, 40)).toBe(33); // 30 + round(2.5)
    expect(surgeCost(w, 0, 100)).toBe(48); // 30 + round(17.5)
    expect(surgeCost(w, 0, 160)).toBe(63); // 30 + round(32.5)
  });

  it('keeps the campaign multipliers: Overdrive costs 30% less at any size', () => {
    on(0.25, 30);
    const w = arena(1, 800, 400);
    w.factions[0].mods = modsFor(['overdrive'], []);
    expect(surgeCost(w, 0, 10)).toBeCloseTo(30 * 0.7, 9);
    expect(surgeCost(w, 0, 100)).toBeCloseTo(48 * 0.7, 9);
  });

  it('charges a cast by the dots it reaches, and refuses one the energy does not cover', () => {
    on(0.25, 30);
    const w = arena(1, 1200, 400);
    const mine = row(w, 100);
    const theirs = row(w, 20, 200, 300, 1);
    // Enemy dots and gone uids in the order are free: 100 of ours cost 48.
    expect(surgeOrderCost(w, 0, [...uids(w, mine), ...uids(w, theirs), 99999])).toBe(48);
    w.factions[0].energy = 40;
    expect(applyCommand(w, { t: 'surge', p: 0, units: uids(w, mine) })).toBe('cost');
    expect(w.factions[0].energy).toBe(40);
    expect(mine.some((s) => w.surge[s] > w.tick)).toBe(false);
    // A subgroup the energy covers goes through and pays its own price.
    expect(applyCommand(w, { t: 'surge', p: 0, units: uids(w, mine.slice(0, 40)) })).toBeNull();
    expect(w.factions[0].energy).toBe(40 - 33);
    expect(mine.filter((s) => w.surge[s] > w.tick).length).toBe(40);
  });

  it('picks the dots the energy pays for, nearest the point first', () => {
    on(0.25, 30);
    const w = arena(1, 1200, 400);
    const mine = row(w, 100, 200, 200);
    const has = (e: number) => (cost: number) => e >= cost;
    expect(surgePick(w, 0, has(48), mine, 0, 0)).toBe(mine);
    // 40 energy pays for 71 dots (30 + round(10.25)); from the right end of the row.
    const g = surgePick(w, 0, has(40), mine, 2000, 200);
    expect(g.length).toBe(71);
    expect(new Set(g)).toEqual(new Set(mine.slice(29)));
    expect(surgePick(w, 0, has(29), mine, 0, 0)).toEqual([]);
    // Off, it's all or nothing as before.
    Object.assign(POWER, { surgePerDot: 0 });
    expect(surgePick(w, 0, has(30), mine, 0, 0)).toBe(mine);
    expect(surgePick(w, 0, has(29), mine, 0, 0)).toEqual([]);
  });
});

describe('bots and the proxy still Surge with the per-dot term on (#469)', () => {
  it('bots cast Surge', () => {
    on(0.5, 20);
    const w = createWorld(botMatch(3));
    let casts = 0;
    runTicks(w, 5 * 60 * TICK_HZ, { each: (w) => void (casts += w.fx.filter((e) => e.type === 'surge').length) });
    expect(casts).toBeGreaterThan(4);
  });

  it('the proxy casts Surge against a bot', () => {
    on(0.5, 20);
    const w = createWorld({
      seed: 1,
      size: 'small',
      players: [
        { faction: 0, team: 0, human: true },
        { faction: 1, team: 1, human: false, bot: { difficulty: 2, personality: 'rusher' } },
      ],
    });
    const p = new Proxy(0, { skill: 1 });
    let surges = 0, priced = 0;
    while (w.tick < 6 * 60 * TICK_HZ && !w.over) {
      const cmds = p.think(w);
      for (const c of cmds) {
        if (c.t !== 'surge') continue;
        surges++;
        // Every order is one its energy covers when sent.
        if (surgeOrderCost(w, 0, c.units) <= w.factions[0].energy) priced++;
      }
      step(w, cmds);
    }
    expect(surges).toBeGreaterThan(0);
    expect(priced).toBe(surges);
  });
});
