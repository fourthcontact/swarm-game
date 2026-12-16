import { afterEach, describe, expect, it } from 'vitest';
import { castGroup } from '../../src/sim/ai/bot/powers';
import { resolveDamage } from '../../src/sim/combat';
import { applyCommand } from '../../src/sim/commands';
import { Kind, NestType, POWER } from '../../src/sim/constants';
import { groupPick, oneDotCost, orderCost, orderSpend, slotsCost } from '../../src/sim/powerPrice';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, nest } from '../helpers';

// Own-kind pricing (#469): each selection power is a base plus a price per
// dot, and a dot of its own kind (Surge: Swarmers and Raiders, Fortify:
// Shields, Blink: Raiders) has its own price. Each test sets the numbers it
// needs, so it holds whatever constants.ts says.

const power = { ...POWER };
afterEach(() => void Object.assign(POWER, power));

/** n of faction 0's units of `kind` in a row from (x, y), 6 px apart; their slots. */
function row(w: World, n: number, kind: number, x = 200, y = 200): number[] {
  return Array.from({ length: n }, (_, i) => spawnUnit(w, 0, kind, x + i * 6, y, x + i * 6, y, 0));
}
const uids = (w: World, slots: number[]) => slots.map((s) => w.uid[s]);

/** An arena where faction 0 holds a Forge and a Den, so Fortify and Blink are its. */
function field(): World {
  const w = arena(1, 1600, 400);
  nest(w, 0, 60, 60, { type: NestType.Forge });
  nest(w, 0, 60, 340, { type: NestType.Swift });
  return w;
}

describe('Own-kind power prices (#469)', () => {
  it('with the per-dot prices at 0, Fortify and Blink cost their flat price, and Surge one per-dot price', () => {
    Object.assign(POWER, { fortifyPerDot: 0, fortifyPerOwn: 0, blinkPerDot: 0, blinkPerOwn: 0, surgePerOwn: POWER.surgePerDot });
    const w = field();
    const mixed = [...row(w, 30, Kind.Dot), ...row(w, 10, Kind.Tank, 200, 240), ...row(w, 10, Kind.Swift, 200, 280)];
    expect(slotsCost(w, 0, 'fortify', mixed)).toBe(POWER.fortifyCost);
    expect(slotsCost(w, 0, 'blink', mixed)).toBe(POWER.blinkCost);
    expect(POWER.surgePerOwn).toBe(POWER.surgePerDot);
    expect(slotsCost(w, 0, 'surge', mixed)).toBe(POWER.surgeCost + POWER.surgePerDot * 50);
  });

  it('prices a dot of the power’s own kind at its own rate', () => {
    Object.assign(POWER, { fortifyCost: 10, fortifyPerDot: 0.4, fortifyPerOwn: 0.1, blinkCost: 12, blinkPerDot: 0.4, blinkPerOwn: 0.1, surgePerOwn: 0.25 });
    const w = field();
    const shields = row(w, 40, Kind.Tank);
    const dots = row(w, 40, Kind.Dot, 200, 240);
    const raiders = row(w, 40, Kind.Swift, 200, 280);
    expect(slotsCost(w, 0, 'fortify', shields)).toBeCloseTo(14, 9);
    expect(slotsCost(w, 0, 'fortify', dots)).toBeCloseTo(26, 9);
    expect(slotsCost(w, 0, 'fortify', [...shields, ...dots])).toBeCloseTo(30, 9);
    expect(slotsCost(w, 0, 'blink', raiders)).toBeCloseTo(16, 9);
    expect(slotsCost(w, 0, 'blink', shields)).toBeCloseTo(28, 9);
    // Surge's own kinds are Swarmers and Raiders; Shields pay the per-dot price.
    expect(slotsCost(w, 0, 'surge', [...dots, ...raiders])).toBeCloseTo(POWER.surgeCost + 0.25 * 80, 9);
    expect(slotsCost(w, 0, 'surge', shields)).toBeCloseTo(POWER.surgeCost + POWER.surgePerDot * 40, 9);
    // The cheapest one-dot cast is of the power's own kind.
    expect(oneDotCost(w, 0, 'fortify')).toBeCloseTo(10.1, 9);
  });

  it('charges a Fortify by the dots it reaches, and Shields less', () => {
    Object.assign(POWER, { fortifyCost: 10, fortifyPerDot: 0.4, fortifyPerOwn: 0.1 });
    const w = field();
    const shields = row(w, 20, Kind.Tank);
    const dots = row(w, 20, Kind.Dot, 200, 240);
    w.factions[0].energy = 50;
    expect(orderCost(w, 0, 'fortify', uids(w, [...shields, ...dots]))).toBeCloseTo(20, 9);
    expect(applyCommand(w, { t: 'fortify', p: 0, units: uids(w, shields) })).toBeNull();
    expect(w.factions[0].energy).toBeCloseTo(38, 9);
    expect(shields.every((s) => w.fortify[s] > w.tick)).toBe(true);
    expect(dots.some((s) => w.fortify[s] > w.tick)).toBe(false);
  });

  it('short of energy, fortifies the dots it covers, nearest the middle', () => {
    Object.assign(POWER, { fortifyCost: 10, fortifyPerDot: 0.5, fortifyPerOwn: 0.5 });
    const w = field();
    const dots = row(w, 40, Kind.Dot);
    w.factions[0].energy = 20;
    expect(orderSpend(w, 0, 'fortify', uids(w, dots))).toBe(20);
    expect(applyCommand(w, { t: 'fortify', p: 0, units: uids(w, dots) })).toBeNull();
    expect(w.factions[0].energy).toBe(0);
    // 20 dots: the middle of the row, dots 10 to 29.
    expect(new Set(dots.filter((s) => w.fortify[s] > w.tick))).toEqual(new Set(dots.slice(10, 30)));
  });

  it('blinks the whole group or nothing', () => {
    Object.assign(POWER, { blinkCost: 12, blinkPerDot: 0.4, blinkPerOwn: 0.1 });
    const w = field();
    const dots = row(w, 40, Kind.Dot);
    w.factions[0].energy = 27;
    expect(orderSpend(w, 0, 'blink', uids(w, dots))).toBe(0);
    const x0 = w.x[dots[0]];
    expect(applyCommand(w, { t: 'blink', p: 0, units: uids(w, dots), x: 600, y: 200 })).toBe('cost');
    expect(w.factions[0].energy).toBe(27);
    expect(w.x[dots[0]]).toBe(x0);
    w.factions[0].energy = 28;
    expect(applyCommand(w, { t: 'blink', p: 0, units: uids(w, dots), x: 600, y: 200 })).toBeNull();
    expect(w.factions[0].energy).toBeCloseTo(0, 9);
    expect(w.x[dots[0]]).toBeGreaterThan(x0);
  });

  it('picks the nearest dots it can pay for, counting each kind at its price', () => {
    Object.assign(POWER, { fortifyCost: 10, fortifyPerDot: 1, fortifyPerOwn: 0.25 });
    const w = field();
    // Shields at the left end, Swarmers to their right.
    const shields = row(w, 8, Kind.Tank, 200);
    const dots = row(w, 8, Kind.Dot, 248);
    const all = [...shields, ...dots];
    // 13 energy from the left: 8 Shields (2) then one Swarmer (1) is 13.
    const g = groupPick(w, 0, 'fortify', (c) => c <= 13 + 1e-9, all, 0, 200);
    expect(new Set(g)).toEqual(new Set([...shields, dots[0]]));
    expect(groupPick(w, 0, 'fortify', () => true, all, 0, 200)).toBe(all);
    expect(groupPick(w, 0, 'blink', (c) => c <= 13, all, 0, 200)).toEqual([]);
  });

  it('bots cast on the power’s own kind only while it is cheaper', () => {
    const w = field();
    const mixed = [...row(w, 6, Kind.Tank), ...row(w, 20, Kind.Dot, 200, 240)];
    Object.assign(POWER, { fortifyPerDot: 0, fortifyPerOwn: 0 });
    expect(castGroup(w, 'fortify', mixed, 4)).toBe(mixed);
    Object.assign(POWER, { fortifyPerDot: 0.4, fortifyPerOwn: 0.1 });
    expect(castGroup(w, 'fortify', mixed, 4).every((s) => w.kind[s] === Kind.Tank)).toBe(true);
    // Too few Shields to be worth it alone: the whole group.
    expect(castGroup(w, 'fortify', mixed, 8)).toBe(mixed);
  });
});

describe('Fortify cover (#469)', () => {
  /** A Swarmer of faction f at (x, y) hit for 10, beside a Shield of faction 0 at (200, 200). */
  function hit(o: { fortified?: boolean; x?: number; f?: number } = {}) {
    const w = arena(1, 600, 400);
    const shield = spawnUnit(w, 0, Kind.Tank, 200, 200, 200, 200, 0);
    if (o.fortified ?? true) w.fortify[shield] = w.tick + 60;
    if ((o.f ?? 0) === 1) w.setTeam(1, 0);
    const dot = spawnUnit(w, o.f ?? 0, Kind.Dot, o.x ?? 220, 200, o.x ?? 220, 200, 0);
    const hp0 = [w.hp[shield], w.hp[dot]];
    w.dmg[dot] = 10;
    w.lastHit[dot] = 1;
    w.grid.build(w);
    resolveDamage(w);
    return { shield: hp0[0] - w.hp[shield], dot: hp0[1] - w.hp[dot] };
  }

  it('is off at a share of 0', () => {
    POWER.fortifyCover = 0;
    expect(hit()).toEqual({ shield: 0, dot: 10 });
  });

  it('passes a share of a nearby dot’s damage to the fortified Shield, which takes it with its armour', () => {
    Object.assign(POWER, { fortifyCover: 0.5, fortifyCoverRadius: 32 });
    const r = hit();
    expect(r.dot).toBeCloseTo(5, 9);
    expect(r.shield).toBeCloseTo(5 * POWER.fortifyArmor, 9);
  });

  it('covers only its own player’s dots, near it, while fortified', () => {
    Object.assign(POWER, { fortifyCover: 0.5, fortifyCoverRadius: 32 });
    expect(hit({ x: 240 })).toEqual({ shield: 0, dot: 10 });
    expect(hit({ fortified: false })).toEqual({ shield: 0, dot: 10 });
    expect(hit({ f: 1 })).toEqual({ shield: 0, dot: 10 });
  });
});
