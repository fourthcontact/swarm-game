import { describe, expect, it } from 'vitest';
import { MISSIONS } from '../../src/game/tutorial';
import { Bot } from '../../src/sim/ai/bot';
import { applyCommand, barrageLaunch } from '../../src/sim/commands';
import { Kind, LEVEL, NestType, POWER, VARIANTS } from '../../src/sim/constants';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, nest } from '../helpers';

// Barrage balance (#41): launched from a nest in range, damage budget, bots dodge.

const field = () => arena(11, 1400, 600);

/** A nest that never spawns, so only the test's units are on the field. */
const site = (w: World, type: number, owner: number, x: number, y: number) => nest(w, owner, x, y, { type, spawnAcc: -1e9 });

/** A packed blob of side-1 Swarmers at (x, y); returns their slots. */
function blob(w: World, n: number, x: number, y: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(spawnUnit(w, 1, Kind.Dot, x + (i % 8) * 6 - 21, y + Math.floor(i / 8) * 6 - 21, x, y, 0));
  return out;
}

function strike(w: World, x: number, y: number): number {
  const before = w.unitCount[1];
  w.factions[0].energy = 100;
  w.grid.build(w);
  applyCommand(w, { t: 'barrage', p: 0, x, y });
  const impact = w.barrages[0]?.impact ?? w.tick;
  while (w.tick < impact + 2) step(w, []);
  return before - w.unitCount[1];
}

describe('Barrage (#41)', () => {
  it('needs a Spire held, and costs energy', () => {
    const w = arena(11, 800, 500);
    spawnUnit(w, 1, Kind.Dot, 790, 490, 790, 490, 4);
    w.factions[0].energy = 100;
    w.grid.build(w);
    applyCommand(w, { t: 'barrage', p: 0, x: 400, y: 250 });
    expect(w.barrages.length).toBe(0); // no Spire held
    nest(w, 0, 100, 100, { type: NestType.Spire });
    applyCommand(w, { t: 'barrage', p: 0, x: 400, y: 250 });
    expect(w.barrages.length).toBe(1);
    expect(w.factions[0].energy).toBe(100 - POWER.barrageCost);
  });

  it('lands after its delay and only hurts enemies', () => {
    const w = arena(11, 800, 500);
    nest(w, 0, 300, 275, { type: NestType.Spire });
    w.factions[0].energy = 100;
    // 50 apart: both inside the blast, but beyond each other's notice range.
    const enemy = spawnUnit(w, 1, Kind.Tank, 600, 250, 600, 250, 4);
    const friend = spawnUnit(w, 0, Kind.Tank, 600, 300, 600, 300, 4);
    const hp0 = w.hp[enemy], friendHp = w.hp[friend];
    w.grid.build(w);
    applyCommand(w, { t: 'barrage', p: 0, x: 600, y: 275 });
    while (w.tick < w.barrages[0].impact - 2) step(w, []);
    expect(w.hp[enemy]).toBe(hp0); // telegraph only
    for (let t = 0; t < 4; t++) step(w, []);
    expect(w.hp[enemy]).toBeLessThan(hp0 - POWER.barrageDamage * 0.5);
    expect(w.hp[friend]).toBe(friendHp);
  });

  it('a level-3 Spire makes it wider', () => {
    const radius = (level: number) => {
      const w = arena(9, 800, 500);
      nest(w, 0, 100, 100, { type: NestType.Spire, level });
      w.factions[0].energy = 100;
      applyCommand(w, { t: 'barrage', p: 0, x: 400, y: 250 });
      return w.barrages[0].r;
    };
    expect(radius(2)).toBe(POWER.barrageRadius);
    expect(radius(3)).toBeCloseTo(POWER.barrageRadius * LEVEL.powerBoost);
  });

  it('is refused out of range of every nest you own, and costs nothing', () => {
    const w = field();
    site(w, NestType.Spire, 0, 100, 300);
    w.factions[0].energy = 100;
    applyCommand(w, { t: 'barrage', p: 0, x: 100 + POWER.barrageRange + 20, y: 300 });
    expect(w.barrages.length).toBe(0);
    expect(w.factions[0].energy).toBe(100);
  });

  it('launches from the nearest nest you own, any type', () => {
    const w = field();
    site(w, NestType.Spire, 0, 100, 300);
    const hive = site(w, NestType.Hive, 0, 700, 300);
    site(w, NestType.Hive, 1, 1000, 300); // an enemy nest never counts
    w.factions[0].energy = 100;
    expect(barrageLaunch(w, 0, 1000, 300)).toBe(hive);
    applyCommand(w, { t: 'barrage', p: 0, x: 1000, y: 300 });
    expect(w.barrages[0]).toMatchObject({ x0: 700, y0: 300 });
  });

  it('flies at a fixed speed: a longer shot gives more warning', () => {
    const w = field();
    site(w, NestType.Spire, 0, 100, 300);
    for (const x of [150, 300, 450]) {
      w.factions[0].energy = 100;
      applyCommand(w, { t: 'barrage', p: 0, x, y: 300 });
    }
    const [near, mid, far] = w.barrages.map((b) => b.impact - b.t0);
    expect(mid).toBeGreaterThan(near);
    // Fixed speed: each extra 150 px costs the same extra ticks (to rounding).
    expect(Math.abs(far - mid - (mid - near))).toBeLessThanOrEqual(1);
  });

  it('still wipes a small group, but only takes a slice of a packed blob', () => {
    const small = field();
    site(small, NestType.Spire, 0, 300, 300);
    spawnUnit(small, 0, Kind.Dot, 50, 50, 50, 50, 0); // keep side 0 alive
    blob(small, 8, 600, 300);
    expect(strike(small, 600, 300)).toBe(8);

    const big = field();
    site(big, NestType.Spire, 0, 300, 300);
    spawnUnit(big, 0, Kind.Dot, 50, 50, 50, 50, 0);
    blob(big, 60, 600, 300);
    const killed = strike(big, 600, 300);
    expect(killed).toBeGreaterThan(8);
    expect(killed).toBeLessThan(60 / 2);
  });

  it('Hard bots move out from under it; Easy bots do not', () => {
    const run = (difficulty: number) => {
      const w = field();
      site(w, NestType.Spire, 0, 300, 300);
      site(w, NestType.Hive, 1, 1300, 300);
      spawnUnit(w, 0, Kind.Dot, 50, 50, 50, 50, 0);
      w.bots.push(new Bot(1, { difficulty, personality: 'turtler' }, 7));
      blob(w, 12, 600, 300);
      return strike(w, 600, 300);
    };
    expect(run(0)).toBe(12);
    expect(run(3)).toBeLessThan(4);
  });

  it('tutorial "Nest powers" (#146): the Den is in reach once the Spire is taken', () => {
    const m = MISSIONS.find((x) => x.id === 'nestpowers')!;
    const w = createWorld(m.setup());
    const spire = w.nests.find((n) => n.type === NestType.Spire)!;
    spire.owner = 0;
    const den = w.nests.find((n) => n.type === NestType.Swift)!;
    expect(barrageLaunch(w, 0, den.x, den.y)).not.toBeNull();
  });

  it('Cluster (#125): each shell lands on a different knot of enemies, the aim point where none is left', () => {
    const w = field();
    site(w, NestType.Spire, 0, 300, 300);
    w.factions[0].mods.cluster = true;
    // Two knots either side of the aim point, nobody on it.
    const knots = [blob(w, 16, 640, 300), blob(w, 16, 760, 300)];
    w.factions[0].energy = 100;
    w.grid.build(w);
    applyCommand(w, { t: 'barrage', p: 0, x: 700, y: 300 });
    expect(w.barrages.length).toBe(3);
    const r = POWER.barrageRadius * VARIANTS.cluster.r;
    const hits = (b: { x: number; y: number }, k: number[]) => k.filter((j) => (w.x[j] - b.x) ** 2 + (w.y[j] - b.y) ** 2 <= r * r).length;
    const [a, b, c] = w.barrages;
    expect(hits(a, knots[0]) * hits(b, knots[1]) + hits(a, knots[1]) * hits(b, knots[0])).toBeGreaterThan(0);
    expect(c.impact - b.impact).toBe(VARIANTS.cluster.stagger);
  });
});
