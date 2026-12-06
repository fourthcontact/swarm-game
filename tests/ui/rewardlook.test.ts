import { describe, expect, it } from 'vitest';
import { Kind } from '../../src/sim/constants';
import { POWER_LABEL, REWARD, REWARDS, STRAIN_SLOTS } from '../../src/campaign/rewards';
import { newRun, type RunState } from '../../src/campaign/run';
import { effectParts, recruitLoss, rewardWhere } from '../../src/ui/campaign/rewardlook';

const fresh = (): RunState => newRun('reward-look', 0, 'wall', 0);

describe('reward cards show effects as chips (#297)', () => {
  it('gives every reward a chip or a line, and never loses text', () => {
    for (const r of REWARDS) {
      const p = effectParts(r);
      expect(p.up.length + p.down.length > 0 || p.rest.length > 0, r.id).toBe(true);
      for (const c of [...p.up, ...p.down, p.rest]) expect(c, r.id).not.toMatch(/^\s|\s$/);
      // The pieces add back up to the whole text (less a variant's power lead), and the cost is the last drawback.
      const lead = r.power ? `${POWER_LABEL[r.power]}: ` : '';
      const body = (r.text.startsWith(lead) ? r.text.slice(lead.length) : r.text).toLowerCase();
      const down = r.cost ? p.down.slice(0, -1) : p.down;
      if (r.cost) expect(p.down.at(-1), r.id).toBe(r.cost);
      const pieces = [...p.up, ...down, p.rest].filter(Boolean);
      for (const piece of pieces) expect(body, r.id).toContain(piece.toLowerCase());
      expect(pieces.reduce((n, x) => n + x.length, 0) + 2 * (pieces.length - 1), r.id).toBe(body.length);
    }
  });

  it('splits signed amounts into gains and drawbacks', () => {
    expect(effectParts(REWARD['lean'])).toEqual({ up: ['+20% speed'], down: ['−10% HP'], rest: '' });
    expect(effectParts(REWARD['plated'])).toEqual({ up: ['+30% HP'], down: [], rest: '' });
    expect(effectParts(REWARD['supply']).up).toEqual(['+1 supply per nest held']);
  });

  it('drops a variant’s power lead, since the emblem names the power', () => {
    expect(effectParts(REWARD['wide'])).toEqual({ up: ['+35% radius'], down: ['−25% damage'], rest: '' });
    const implode = effectParts(REWARD['implode']);
    expect(implode.rest).toBe('Pulls enemies in instead of throwing them out');
    expect(implode.down).toEqual(['−25% damage']);
  });

  it('shows every pact as gains against a cost', () => {
    for (const r of REWARDS.filter((x) => x.family === 'pact')) {
      const p = effectParts(r);
      expect(p.up.length, r.id).toBeGreaterThan(0);
      expect(p.down, r.id).toContain(r.cost);
      expect(p.rest, r.id).toBe('');
    }
  });

  it('keeps prose with no signed amount as one line', () => {
    expect(effectParts(REWARD['piercing'])).toEqual({ up: [], down: [], rest: REWARD['piercing'].text });
  });
});

describe('reward cards show where a reward goes (#297)', () => {
  it('sends a strain to the broods of its kind, marking a full one', () => {
    const run = fresh();
    const shields = run.broods.filter((b) => b.kind === Kind.Tank);
    expect(shields.length).toBeGreaterThan(0);
    let w = rewardWhere(run, REWARD['plated']);
    expect(w.to === 'broods' && w.homes.map((h) => h.brood.id)).toEqual(shields.map((b) => b.id));
    shields[0].strains = ['bulwark', 'spikes'].slice(0, STRAIN_SLOTS);
    w = rewardWhere(run, REWARD['plated']);
    expect(w.to === 'broods' && w.homes.find((h) => h.brood.id === shields[0].id)?.full).toBe(true);
  });

  it('has no home for a strain of a kind you have no brood of', () => {
    const run = fresh();
    run.broods = run.broods.filter((b) => b.kind !== Kind.Swift);
    const w = rewardWhere(run, REWARD['fleet']);
    expect(w).toEqual({ to: 'broods', homes: [] });
  });

  it('names the variant a power variant replaces', () => {
    const run = fresh();
    expect(rewardWhere(run, REWARD['mend'])).toEqual({ to: 'power', power: 'surge' });
    run.perks.push('overdrive');
    expect(rewardWhere(run, REWARD['mend'])).toEqual({ to: 'power', power: 'surge', replaces: 'overdrive' });
  });

  it('sends perks and pacts to the whole run', () => {
    expect(rewardWhere(fresh(), REWARD['supply'])).toEqual({ to: 'run' });
    expect(rewardWhere(fresh(), REWARD['glass'])).toEqual({ to: 'run' });
  });
});

describe('a recruit swap shows what leaves (#297)', () => {
  it('lists strains, wins and whether the brood was fielded or wounded', () => {
    const run = fresh();
    const b = run.broods[0];
    b.strains = ['frenzy'];
    b.wins = 3;
    b.wounded = 1;
    run.fielded = [b.id];
    expect(recruitLoss(run, b)).toEqual({ strains: ['Frenzy'], wins: 3, fielded: true, wounded: true });
    run.fielded = [];
    b.strains = [];
    b.wounded = 0;
    expect(recruitLoss(run, b)).toEqual({ strains: [], wins: 3, fielded: false, wounded: false });
  });
});
