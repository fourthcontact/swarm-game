import { afterEach, describe, expect, it } from 'vitest';
import { modsFor } from '../../src/campaign/rewards';
import { Proxy } from '../../src/proxy/proxy';
import { applyCommand, surgeCost, surgeFits, surgeOrderCost, surgeOrderSpend, surgePick } from '../../src/sim/commands';
import { Kind, POWER, TICK_HZ } from '../../src/sim/constants';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, botMatch, runTicks } from '../helpers';

// Surge priced by its selection (#469): a base plus a price per dot. Short of
// energy, a cast takes the dots the energy covers. Each test sets the numbers
// itself, so it holds whatever constants.ts says.

const power = { ...POWER };
afterEach(() => void Object.assign(POWER, power));
// Own kinds (#469) at the same per-dot price, so these rows of Swarmers price like any dots.
const on = (base = 15, perDot = 0.5) => Object.assign(POWER, { surgeCost: base, surgePerDot: perDot, surgePerOwn: perDot });

/** n of faction 0's Swarmers in a row from (x, y), 6 px apart; their slots. */
function row(w: World, n: number, x = 200, y = 200, f = 0): number[] {
  return Array.from({ length: n }, (_, i) => spawnUnit(w, f, Kind.Dot, x + i * 6, y, x + i * 6, y, 0));
}
const uids = (w: World, slots: number[]) => slots.map((s) => w.uid[s]);
const surged = (w: World, slots: number[]) => slots.filter((s) => w.surge[s] > w.tick);

describe('Surge price by selection (#469)', () => {
  it('is the base plus the per-dot term', () => {
    on();
    const w = arena(1, 800, 400);
    expect(surgeCost(w, 0, 0)).toBe(15);
    expect(surgeCost(w, 0, 1)).toBe(15.5);
    expect(surgeCost(w, 0, 40)).toBe(35);
    expect(surgeCost(w, 0, 100)).toBe(65);
    expect(surgeCost(w, 0, 170)).toBe(100);
  });

  it('is the flat base whatever the selection while the per-dot term is 0', () => {
    on(30, 0);
    const w = arena(1, 800, 400);
    for (const n of [0, 1, 30, 100, 400]) expect(surgeCost(w, 0, n)).toBe(30);
  });

  it('keeps the campaign multipliers: Overdrive costs 30% less at any size', () => {
    on();
    const w = arena(1, 800, 400);
    w.factions[0].mods = modsFor(['overdrive'], []);
    expect(surgeCost(w, 0, 10)).toBeCloseTo(20 * 0.7, 9);
    expect(surgeCost(w, 0, 100)).toBeCloseTo(65 * 0.7, 9);
  });

  it('fits the most dots the energy covers', () => {
    on();
    const w = arena(1, 800, 400);
    expect(surgeFits(w, 0, 100, 65)).toBe(100);
    expect(surgeFits(w, 0, 100, 64.9)).toBe(99);
    expect(surgeFits(w, 0, 100, 40)).toBe(50);
    expect(surgeFits(w, 0, 100, 15.4)).toBe(0);
    w.factions[0].mods = modsFor(['overdrive'], []);
    // 40 energy at 0.7×: (40 / 0.7 − 15) / 0.5 = 84.3
    expect(surgeFits(w, 0, 100, 40)).toBe(84);
    on(30, 0);
    expect(surgeFits(w, 0, 100, 20.9)).toBe(0);
    expect(surgeFits(w, 0, 100, 21)).toBe(100);
  });

  it('charges a covered cast by the dots it reaches', () => {
    on();
    const w = arena(1, 1200, 400);
    const mine = row(w, 100);
    const theirs = row(w, 20, 200, 300, 1);
    // Enemy dots and gone uids in the order are free: 100 of ours cost 65.
    const order = [...uids(w, mine), ...uids(w, theirs), 99999];
    expect(surgeOrderCost(w, 0, order)).toBe(65);
    w.factions[0].energy = 80;
    expect(surgeOrderSpend(w, 0, order)).toBe(65);
    expect(applyCommand(w, { t: 'surge', p: 0, units: order })).toBeNull();
    expect(w.factions[0].energy).toBe(15);
    expect(surged(w, mine).length).toBe(100);
  });

  it('short of energy, surges the dots it covers, nearest the middle, instead of refusing', () => {
    on();
    const w = arena(1, 1200, 400);
    const mine = row(w, 100);
    w.factions[0].energy = 40;
    expect(surgeOrderSpend(w, 0, uids(w, mine))).toBe(40);
    expect(applyCommand(w, { t: 'surge', p: 0, units: uids(w, mine) })).toBeNull();
    expect(w.factions[0].energy).toBe(0);
    // 50 dots: the middle of the row, dots 25 to 74.
    expect(new Set(surged(w, mine))).toEqual(new Set(mine.slice(25, 75)));
  });

  it('refuses a cast that covers no dot', () => {
    on();
    const w = arena(1, 1200, 400);
    const mine = row(w, 10);
    w.factions[0].energy = 15.4;
    expect(surgeOrderSpend(w, 0, uids(w, mine))).toBe(0);
    expect(applyCommand(w, { t: 'surge', p: 0, units: uids(w, mine) })).toBe('cost');
    expect(w.factions[0].energy).toBe(15.4);
    expect(surged(w, mine).length).toBe(0);
  });

  it('picks the dots the energy pays for, nearest the point first', () => {
    on();
    const w = arena(1, 1200, 400);
    const mine = row(w, 100, 200, 200);
    const has = (e: number) => (cost: number) => e >= cost;
    expect(surgePick(w, 0, has(65), mine, 0, 0)).toBe(mine);
    // 40 energy pays for 50 dots; from the right end of the row.
    const g = surgePick(w, 0, has(40), mine, 2000, 200);
    expect(new Set(g)).toEqual(new Set(mine.slice(50)));
    expect(surgePick(w, 0, has(15.4), mine, 0, 0)).toEqual([]);
    // With no per-dot term, it's all or nothing.
    on(30, 0);
    expect(surgePick(w, 0, has(30), mine, 0, 0)).toBe(mine);
    expect(surgePick(w, 0, has(29), mine, 0, 0)).toEqual([]);
  });
});

describe('bots and the proxy still Surge with the per-dot term on (#469)', () => {
  it('bots cast Surge', () => {
    on();
    const w = createWorld(botMatch(3));
    let casts = 0;
    runTicks(w, 5 * 60 * TICK_HZ, { each: (w) => void (casts += w.fx.filter((e) => e.type === 'surge').length) });
    expect(casts).toBeGreaterThan(4);
  });

  it('the proxy casts Surge against a bot', () => {
    on();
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
