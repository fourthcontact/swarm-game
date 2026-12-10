import { afterEach, describe, expect, it } from 'vitest';
import { applyCommand, novaRadius } from '../../src/sim/commands';
import { Kind, NEUTRAL, NestType, POWER, TRAITS } from '../../src/sim/constants';
import { step } from '../../src/sim/step';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, nest } from '../helpers';

// Area damage that scales with army density (#459). Each test sets the
// lever it checks, so it holds whatever numbers constants.ts proposes.

const power = { ...POWER };
const pierce = { ...TRAITS.pierce };
afterEach(() => {
  Object.assign(POWER, power);
  Object.assign(TRAITS.pierce, pierce);
});

/** n side-1 Shields in a square at (x, y), `gap` apart, too tough to die, holding still. */
function block(w: World, n: number, x: number, y: number, gap: number): number[] {
  const out: number[] = [];
  const side = Math.ceil(Math.sqrt(n));
  for (let i = 0; i < n; i++) {
    const ux = x + ((i % side) - (side - 1) / 2) * gap, uy = y + (Math.floor(i / side) - (side - 1) / 2) * gap;
    const s = spawnUnit(w, 1, Kind.Tank, ux, uy, ux, uy, 0);
    w.hp[s] = 1e6;
    out.push(s);
  }
  return out;
}

const lost = (w: World, slots: number[]) => slots.reduce((a, s) => a + (1e6 - w.hp[s]), 0);

describe('Barrage budget per unit hit (#459)', () => {
  /** Total damage one strike deals to a block, and how many units it covered. */
  function strike(n: number, gap: number, owner = 0) {
    const w = arena(11, 1400, 600);
    nest(w, 0, 300, 300, { type: NestType.Spire, spawnAcc: -1e9 });
    spawnUnit(w, 0, Kind.Dot, 50, 50, 50, 50, 0); // keeps side 0 in play
    const slots = block(w, n, 600, 300, gap);
    const r = POWER.barrageRadius;
    if (owner === 0) {
      w.factions[0].energy = 100;
      w.grid.build(w);
      applyCommand(w, { t: 'barrage', p: 0, x: 600, y: 300 });
    } else w.barrages.push({ x: 600, y: 300, owner, impact: w.tick + 5, r, x0: 300, y0: 300, t0: w.tick });
    const impact = w.barrages[0].impact;
    while (w.tick < impact + 2) step(w, []);
    const under = slots.filter((s) => (w.x[s] - 600) ** 2 + (w.y[s] - 300) ** 2 <= r * r).length;
    return { dealt: lost(w, slots), under };
  }

  it('off (0): a strike spreads the fixed budget', () => {
    POWER.barragePerHit = 0;
    expect(strike(64, 10).dealt).toBeCloseTo(POWER.barrageBudget, 6);
  });

  it('on: the budget grows with every unit under the shell', () => {
    POWER.barragePerHit = 6;
    const { dealt, under } = strike(64, 10);
    expect(under).toBeGreaterThan(30);
    expect(dealt).toBeCloseTo(POWER.barrageBudget + 6 * under, 6);
  });

  it('on: the same army packed tighter loses more to one shell', () => {
    POWER.barragePerHit = 6;
    expect(strike(64, 10).dealt).toBeGreaterThan(strike(64, 20).dealt * 1.3);
  });

  it("the heart's neutral lobs keep their fixed budget", () => {
    POWER.barragePerHit = 0;
    const off = strike(64, 10, NEUTRAL).dealt;
    POWER.barragePerHit = 6;
    expect(strike(64, 10, NEUTRAL).dealt).toBe(off);
  });
});

describe('Spear splash cap (#459)', () => {
  /** Enemies one Spear shot splashes (besides its target) in a tight knot. */
  function splashed(): number {
    const w = arena(5, 1000, 600);
    const lance = spawnUnit(w, 0, Kind.Lancer, 400, 300, 400, 300, 0);
    w.hp[lance] = 1e6;
    // A target 40 px off with eight more packed inside the splash radius around it.
    const knot = block(w, 9, 440, 300, 6);
    // One shot: stop at the first tick that lands.
    const hurt = () => knot.filter((s) => w.hp[s] < 1e6).length;
    for (let t = 0; t < 60 && hurt() === 0; t++) step(w, []);
    return hurt() - 1;
  }

  it('a higher cap lets the splash reach more of a dense knot', () => {
    TRAITS.pierce.extra = 2;
    expect(splashed()).toBe(2);
    TRAITS.pierce.extra = 6;
    expect(splashed()).toBe(6);
  });
});

describe('Nova reach (#459)', () => {
  it('base + growth per sqrt(dot), up to the max', () => {
    Object.assign(POWER, { novaRadiusBase: 70, novaRadiusGrowth: 5, novaRadiusMax: 140 });
    expect(novaRadius(4)).toBe(80);
    expect(novaRadius(100)).toBe(120);
    expect(novaRadius(400)).toBe(140);
  });

  it("a lower cap and growth shrink a big blob's Nova, not a small group's", () => {
    POWER.novaRadiusBase = 70;
    POWER.novaRadiusGrowth = 4;
    POWER.novaRadiusMax = 105;
    expect(novaRadius(4)).toBe(78);
    expect(novaRadius(100)).toBe(105);
    expect(novaRadius(400, 1.35)).toBeCloseTo(105 * 1.35);
  });

  it('the cast uses it: an enemy 112 px out is hit by 100 dots, not under the lower cap', () => {
    Object.assign(POWER, { novaRadiusBase: 70, novaRadiusGrowth: 5, novaRadiusMax: 140 });
    const hit = () => {
      const w = arena(3, 1000, 1000);
      const units: number[] = [];
      for (let i = 0; i < 100; i++) units.push(w.uid[spawnUnit(w, 0, Kind.Dot, 500 + (i % 10) * 7 - 31.5, 500 + Math.floor(i / 10) * 7 - 31.5, 500, 500, 60)]);
      const e = spawnUnit(w, 1, Kind.Tank, 612, 500, 612, 500, 0);
      w.hp[e] = 1e6;
      w.factions[0].energy = 100;
      w.grid.build(w);
      applyCommand(w, { t: 'nova', p: 0, units });
      step(w, []);
      return w.hp[e] < 1e6;
    };
    expect(hit()).toBe(true);
    POWER.novaRadiusMax = 105;
    expect(hit()).toBe(false);
  });
});
