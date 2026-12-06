import { describe, expect, it } from 'vitest';
import { COST, KIND_NEST } from '../../src/campaign/broods';
import { moves, newRun, retryCost, unlocked, wayOn, type RunState } from '../../src/campaign/run';
import { Kind, NestType } from '../../src/sim/constants';
import { growPreview, healable, unlockFor, waitsOn, woundedCount } from '../../src/ui/campaign/campcosts';

const fresh = (): RunState => newRun('camp-costs', 0, 'wall', 0);

describe('the camp previews Cap +4 on the size bar (#296)', () => {
  it('measures size and the old cap against the new cap', () => {
    const b = { ...fresh().broods[0], size: 12, cap: 16 };
    const g = growPreview(b);
    expect(g.next).toBe(16 + COST.growBy);
    expect(g.capPct).toBeCloseTo((100 * 16) / g.next);
    expect(g.sizePct).toBeCloseTo((100 * 12) / g.next);
    expect(g.sizePct).toBeLessThan(g.capPct);
  });
});

describe('unlock cards name the broods they are for (#296)', () => {
  it('lists broods whose kind the nest type makes, never Swarmers, and none for Nova', () => {
    const run = fresh();
    for (const u of [NestType.Forge, NestType.Spire, NestType.Swift] as const) {
      const want = run.broods.filter((b) => b.kind !== Kind.Dot && KIND_NEST[b.kind] === u).map((b) => b.id);
      expect(unlockFor(run, u).map((b) => b.id)).toEqual(want);
    }
    expect(unlockFor(run, 'nova')).toEqual([]);
    expect(run.broods.some((b) => b.kind === Kind.Tank)).toBe(true); // the wall pack has Shields
    expect(unlockFor(run, NestType.Forge).length).toBeGreaterThan(0);
  });

  it('a brood waits on its nest type only until it is unlocked', () => {
    const run = fresh();
    const shield = run.broods.find((b) => b.kind === Kind.Tank)!;
    const swarm = { ...shield, kind: Kind.Dot };
    expect(waitsOn(run, swarm)).toBeNull();
    if (unlocked(run, NestType.Forge)) run.unlocks.nests &= ~(1 << NestType.Forge);
    expect(waitsOn(run, shield)).toBe(NestType.Forge);
    run.unlocks.nests |= 1 << NestType.Forge;
    expect(waitsOn(run, shield)).toBeNull();
  });
});

describe('the wounded badge (#296)', () => {
  it('counts wounded broods and the heals you can pay for', () => {
    const run = fresh();
    expect(woundedCount(run)).toBe(0);
    expect(healable(run)).toBe(0);
    run.broods[0].wounded = 1;
    run.broods[1].wounded = 2;
    expect(woundedCount(run)).toBe(2);
    run.biomass = COST.heal - 1;
    expect(healable(run)).toBe(0);
    run.biomass = COST.heal;
    expect(healable(run)).toBe(1);
    run.biomass = COST.heal * 5;
    expect(healable(run)).toBe(2);
  });

  it("keeps back a cornered run's retry price (#253)", () => {
    const run = fresh();
    run.broods[0].wounded = 1;
    run.sealed = moves(run).filter((n) => !run.visited.includes(n));
    const keep = Math.min(...run.sealed.map((n) => retryCost(run, n)));
    expect(wayOn(run).reserve).toBe(keep);
    run.biomass = keep + COST.heal - 1;
    expect(healable(run)).toBe(0);
    run.biomass = keep + COST.heal;
    expect(healable(run)).toBe(1);
  });
});
