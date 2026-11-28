import { describe, expect, it } from 'vitest';
import { COST, MILITIA, MAX_FIELDED, MIN_SIZE, WIN_GROWTH, type BattleReport } from '../src/campaign/broods';
import { LONE_WOLF } from '../src/campaign/battle';
import { moves, needsBattle, newRun, resolveTurn, retryCost, type RunDifficulty, type RunState } from '../src/campaign/run';
import { fieldRules, fightButton, pickRow } from '../src/ui/fielding';

const LOSS: BattleReport = { won: false, survivors: [0, 0, 0, 0], nests: 0, seconds: 120 };

/** A fresh run and its first open battle. */
function firstFight(difficulty: RunDifficulty = 'standard'): { run: RunState; id: number } {
  const run = newRun('fielding', 0, 'swarm', 0, difficulty);
  const id = moves(run).find((n) => needsBattle(run, n));
  if (id === undefined) throw new Error('no battle next to the start');
  return { run, id };
}

/** A run with at least `n` broods, all fit. */
function withBroods(n: number): { run: RunState; id: number } {
  const f = firstFight();
  while (f.run.broods.length < n) {
    const b = f.run.broods[0];
    f.run.broods.push({ ...b, id: 100 + f.run.broods.length, name: `Extra ${f.run.broods.length}`, strains: [] });
  }
  return f;
}

describe('the brood pick says what fielding means (#295)', () => {
  it('rules name the cap, the win growth and the loss', () => {
    const { run } = firstFight();
    const [many, win, lose] = fieldRules(run);
    expect(many).toBe(`Field up to <b>${MAX_FIELDED}</b> broods. They are your starting army.`);
    expect(win).toContain(`and ${WIN_GROWTH} more, up to its cap`);
    expect(lose).toBe(`<b>Lose:</b> each is halved and wounded, and sits out the next battle. One left below ${MIN_SIZE} dies.`);
  });

  it('Lone wolf fields one, at its size', () => {
    const { run } = firstFight();
    run.perks.push('lone-wolf');
    expect(fieldRules(run)[0]).toBe(`Lone wolf: field <b>one</b> brood. It fights at ${LONE_WOLF}× size, as veterans.`);
  });

  it('Gentle says what share a loss keeps', () => {
    const { run } = firstFight('gentle');
    expect(fieldRules(run)[2]).toMatch(/cut to 75%/);
  });

  it('a brood wounded by a real loss says why and for how long', () => {
    const { run, id } = firstFight();
    const b = run.broods[0];
    resolveTurn(run, id, LOSS, [b.id], 0);
    expect(b.wounded).toBe(1);
    const row = pickRow(run, b, new Set());
    expect(row.hurt).toBe(true);
    run.biomass = COST.heal;
    expect(pickRow(run, b, new Set()).why).toBe(`Wounded in a lost battle: sits out the next battle, or heal it at camp for ${COST.heal} biomass.`);
    // Only offers healing it can pay for.
    run.biomass = COST.heal - 1;
    expect(pickRow(run, b, new Set()).why).toBe('Wounded in a lost battle: sits out the next battle.');
    b.wounded = 2;
    expect(pickRow(run, b, new Set()).why).toMatch(/sits out 2 battles/);
  });

  it('at the cap, an unpicked fit brood says why it cannot go', () => {
    const { run } = withBroods(MAX_FIELDED + 1);
    const picked = new Set(run.broods.slice(0, MAX_FIELDED).map((b) => b.id));
    const extra = pickRow(run, run.broods[MAX_FIELDED], picked);
    expect(extra).toEqual({ on: false, hurt: false, full: true, why: `Up to ${MAX_FIELDED} broods: untick one to field this one.` });
    const inPick = pickRow(run, run.broods[0], picked);
    expect(inPick).toEqual({ on: true, hurt: false, full: false, why: '' });
  });

  it('Fight is blocked, with a note, when fit broods exist but none is picked', () => {
    const { run, id } = firstFight();
    expect(fightButton(run, id, 0)).toEqual({ label: 'Fight', enabled: false, note: 'Pick at least one brood to fight.' });
    expect(fightButton(run, id, 2)).toEqual({ label: 'Fight with 2 broods', enabled: true, note: '' });
    expect(fightButton(run, id, 1).label).toBe('Fight with 1 brood');
  });

  it('with every brood wounded, the militia fights and says so', () => {
    const { run, id } = firstFight();
    for (const b of run.broods) b.wounded = 1;
    const f = fightButton(run, id, 0);
    expect(f.enabled).toBe(true);
    expect(f.label).toBe('Fight with the militia');
    expect(f.note).toContain(`A militia of ${MILITIA.count} Swarmers`);
  });

  it('on a sealed node, the label carries the retry price', () => {
    const { run, id } = firstFight();
    resolveTurn(run, id, LOSS, [run.broods[0].id], 0);
    expect(run.sealed).toContain(id);
    expect(fightButton(run, id, 1).label).toBe(`Fight with 1 brood · ${retryCost(run, id)} biomass`);
  });
});
