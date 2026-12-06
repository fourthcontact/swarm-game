import { describe, expect, it } from 'vitest';
import { BROOD_PROD, LONE_WOLF } from '../../src/campaign/battle';
import { COST, MAX_FIELDED, MILITIA, MIN_SIZE, VETERAN_WINS, type BattleReport } from '../../src/campaign/broods';
import { moves, needsBattle, newRun, resolveTurn, retryCost, RUN_DIFFICULTY, type RunDifficulty, type RunState } from '../../src/campaign/run';
import { armyMeter, fieldRules, fightLabel, healHere, METER_FULL, retryLine, tile, togglePick } from '../../src/ui/campaign/fielding';

const LOSS: BattleReport = { won: false, survivors: [0, 0, 0, 0], nests: 0, seconds: 120 };

/** A fresh run and its first open battle. */
function firstFight(difficulty: RunDifficulty = 'standard'): { run: RunState; id: number } {
  const run = newRun('fielding', 0, 'swarm', 0, difficulty);
  const id = moves(run).find((n) => needsBattle(run, n));
  if (id === undefined) throw new Error('no battle next to the start');
  return { run, id };
}

/** A run with `n` broods, all fit. */
function withBroods(n: number): { run: RunState; id: number } {
  const f = firstFight();
  while (f.run.broods.length < n) {
    const b = f.run.broods[0];
    f.run.broods.push({ ...b, id: 100 + f.run.broods.length, name: `Extra ${f.run.broods.length}`, strains: [] });
  }
  return f;
}

describe('the brood pick shows the stakes on the broods (#295)', () => {
  it('a tile shows what a loss leaves, and a skull when a loss would kill it', () => {
    const { run } = firstFight();
    const b = run.broods[0];
    const keep = RUN_DIFFICULTY.standard.lossKeep;
    b.size = 12;
    expect(tile(run, b).loss).toBe(Math.floor(12 * keep));
    // The smallest size that survives halving, and one below it.
    b.size = Math.ceil(MIN_SIZE / keep);
    expect(tile(run, b).loss).toBe(MIN_SIZE);
    b.size -= 1;
    expect(tile(run, b).loss).toBe('dies');
  });

  it('the skull agrees with a real loss', () => {
    const { run, id } = firstFight();
    const b = run.broods[0];
    b.size = MIN_SIZE + 1;
    expect(tile(run, b).loss).toBe('dies');
    resolveTurn(run, id, LOSS, [b.id], 0);
    expect(run.broods.some((o) => o.id === b.id)).toBe(false);
  });

  it('flags the win that would make a veteran', () => {
    const { run } = firstFight();
    const b = run.broods[0];
    b.wins = VETERAN_WINS - 1;
    expect(tile(run, b).vetNext).toBe(true);
    b.wins = VETERAN_WINS;
    expect(tile(run, b).vetNext).toBe(false);
  });

  it('Lone wolf tiles show the size it really fights at', () => {
    const { run } = firstFight();
    run.perks.push('lone-wolf');
    const b = run.broods[0];
    expect(tile(run, b).fights).toBe(b.size * LONE_WOLF);
    expect(fieldRules(run)[0]).toMatch(/Lone wolf/);
  });
});

describe('the army meter (#295)', () => {
  it('counts the picked dots and the spawn bonus past the reference', () => {
    const { run } = withBroods(3);
    for (const b of run.broods) b.size = 12;
    const ids = run.broods.map((b) => b.id);
    const two = armyMeter(run, ids.slice(0, 2));
    expect(two.dots).toBe(24);
    expect(two.bonus).toBe(0);
    for (const b of run.broods) b.size = 20;
    const three = armyMeter(run, ids);
    expect(three.dots).toBe(60);
    expect(three.bonus).toBe(Math.round(BROOD_PROD.per * (60 - BROOD_PROD.ref) * 100));
    expect(three.mark).toBeCloseTo(BROOD_PROD.ref / METER_FULL);
    expect(three.fill).toBeCloseTo(60 / METER_FULL);
  });

  it('the bar is full where the bonus stops growing', () => {
    expect(BROOD_PROD.per * (METER_FULL - BROOD_PROD.ref)).toBeCloseTo(BROOD_PROD.max - 1);
  });

  it('with nothing fit, the meter shows the militia', () => {
    const { run } = firstFight();
    for (const b of run.broods) b.wounded = 1;
    expect(armyMeter(run, []).dots).toBe(MILITIA.count);
  });
});

describe('picking (#295)', () => {
  it('a full pick swaps out the latest pick instead of refusing', () => {
    const { run } = withBroods(MAX_FIELDED + 1);
    const ids = run.broods.map((b) => b.id);
    let picked = ids.slice(0, MAX_FIELDED);
    picked = togglePick(run, picked, ids[MAX_FIELDED]);
    expect(picked).toEqual([...ids.slice(0, MAX_FIELDED - 1), ids[MAX_FIELDED]]);
    picked = togglePick(run, picked, ids[0]);
    expect(picked).not.toContain(ids[0]);
  });

  it('Lone wolf picks are a radio', () => {
    const { run } = withBroods(2);
    run.perks.push('lone-wolf');
    const [a, b] = run.broods.map((o) => o.id);
    expect(togglePick(run, [a], b)).toEqual([b]);
  });

  it('a wounded brood cannot be picked', () => {
    const { run } = withBroods(2);
    run.broods[1].wounded = 1;
    expect(togglePick(run, [], run.broods[1].id)).toEqual([]);
  });

  it('with nothing picked, Fight says what to do', () => {
    const { run, id } = firstFight();
    expect(fightLabel(run, id, 0)).toEqual({ label: 'Pick a brood', enabled: false });
    expect(fightLabel(run, id, 2)).toEqual({ label: 'Fight with 2 broods', enabled: true });
  });

  it('with every brood wounded, the militia fights', () => {
    const { run, id } = firstFight();
    for (const b of run.broods) b.wounded = 1;
    expect(fightLabel(run, id, 0)).toEqual({ label: 'Fight with the militia', enabled: true });
  });

  it('on a sealed node, Fight carries the retry price', () => {
    const { run, id } = firstFight();
    resolveTurn(run, id, LOSS, [run.broods[0].id], 0);
    expect(run.sealed).toContain(id);
    expect(fightLabel(run, id, 1).label).toBe(`Fight with 1 brood · ${retryCost(run, id)} biomass`);
  });
});

describe('healing from the pick (#295)', () => {
  it('is offered only when you can pay', () => {
    const { run, id } = firstFight();
    const b = run.broods[0];
    expect(healHere(run, b, id)).toBe(0);
    b.wounded = 1;
    run.biomass = COST.heal;
    expect(healHere(run, b, id)).toBe(COST.heal);
    run.biomass = COST.heal - 1;
    expect(healHere(run, b, id)).toBe(0);
  });

  it("never spends what a sealed node's retry needs", () => {
    const { run, id } = firstFight();
    resolveTurn(run, id, LOSS, [run.broods[0].id], 0);
    const b = run.broods.find((o) => o.wounded)!;
    run.biomass = retryCost(run, id) + COST.heal - 1;
    expect(healHere(run, b, id)).toBe(0);
    run.biomass += 1;
    expect(healHere(run, b, id)).toBe(COST.heal);
  });
});

describe('the loss line (#295)', () => {
  it('is loud only when retries are nearly gone', () => {
    const { run, id } = firstFight();
    expect(retryLine(run, id).urgent).toBe(false);
    expect(retryLine(run, id).text).toBe(`Lose: sealed · retry ${retryCost(run, id)} biomass`);
    run.retried = RUN_DIFFICULTY.standard.retries - 1;
    expect(retryLine(run, id).urgent).toBe(true);
    run.retried = RUN_DIFFICULTY.standard.retries;
    expect(retryLine(run, id)).toEqual({ text: 'Lose: sealed for good', urgent: true });
  });
});
