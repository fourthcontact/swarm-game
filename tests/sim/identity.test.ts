import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/sim/commands';
import { Kind, NEUTRAL, NestType, POWER, TICK_HZ } from '../../src/sim/constants';
import { step } from '../../src/sim/step';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, nest } from '../helpers';

const field = () => arena(11, 800, 500);
const site = (w: World, type: number, owner: number, x = 400, y = 250) => nest(w, owner, x, y, { type });

function captureTicks(kind: number): number {
  const w = field();
  const n = site(w, NestType.Hive, NEUTRAL);
  spawnUnit(w, 1, Kind.Dot, 790, 490, 790, 490, 4); // keep the match alive
  for (let k = 0; k < 6; k++) spawnUnit(w, 0, kind, 400 + k, 250, 400, 250, 10);
  let t = 0;
  while (n.owner !== 0 && t < 60 * TICK_HZ) {
    step(w, []);
    t++;
  }
  return t;
}

describe('unit identity', () => {
  it('Swifts capture nests much faster than Dots', () => {
    expect(captureTicks(Kind.Swift)).toBeLessThan(captureTicks(Kind.Dot) * 0.6);
  });

  it('units shot from out of their sight turn and fight (retaliation)', () => {
    const w = field();
    for (let k = 0; k < 30; k++) spawnUnit(w, 0, Kind.Dot, 300 + (k % 6) * 6, 220 + Math.floor(k / 6) * 10, 320, 250, 30);
    for (let k = 0; k < 10; k++) spawnUnit(w, 1, Kind.Lancer, 370 + (k % 3) * 5, 230 + k * 4, 372, 250, 10);
    for (let t = 0; t < 20 * TICK_HZ && w.unitCount[1] > 0 && w.unitCount[0] > 0; t++) step(w, []);
    expect(w.unitCount[1]).toBe(0); // the Dots reached and beat the Lancers
  });
});

describe('nest powers', () => {
  it('Lockdown stops an enemy nest from spawning', () => {
    const w = field();
    site(w, NestType.Bastion, 0, 100, 100);
    const target = site(w, NestType.Hive, 1, 600, 250);
    w.factions[0].energy = 100;
    w.grid.build(w);
    applyCommand(w, { t: 'lockdown', p: 0, nest: target.id });
    const before = w.unitCount[1];
    for (let t = 0; t < POWER.lockdownTicks - 5; t++) step(w, []);
    expect(w.unitCount[1]).toBe(before);
    for (let t = 0; t < 4 * TICK_HZ; t++) step(w, []);
    expect(w.unitCount[1]).toBeGreaterThan(before);
  });
});
