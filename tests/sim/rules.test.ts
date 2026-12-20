import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/sim/commands';
import { Kind, OPENING_TICKS } from '../../src/sim/constants';
import { RULES_DEFAULT, RULESETS, parseRules, ruleset, rulesetName, type Rules } from '../../src/sim/rules';
import { createWorld } from '../../src/sim/setup';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { step } from '../../src/sim/step';
import { spawnUnit, type World } from '../../src/sim/world';
import { siegeAt } from '../../src/sim/modes/siege';
import { arena, botMatch, nest, runTicks } from '../helpers';

// Rulesets (#520): each match carries its own rules, and the sim reads them.

const put = (w: World, f: number, k: number, x: number, y: number) => spawnUnit(w, f, k, x, y, x, y, 1000);

/** An arena world playing `rules`. */
function field(rules: Rules, width = 800, height = 600): World {
  const w = arena(7, width, height);
  w.rules = { ...rules };
  return w;
}

describe('rulesets (#520)', () => {
  it('Rush is outriders only; Tactical is everything but unit jobs (#529); a setup without rules plays as before', () => {
    expect(RULESETS.rush).toEqual({ positioning: false, formation: false, siege: false, elbow: false, outriders: true, startPick: false });
    expect(Object.values(RULESETS.tactical).every(Boolean)).toBe(true);
    expect(RULES_DEFAULT).toEqual({ ...RULESETS.tactical, startPick: false });
    expect(rulesetName(ruleset('rush'))).toBe('rush');
    expect(rulesetName(RULES_DEFAULT)).toBeNull();
  });

  it("a setup's rules reach the world, and a snapshot restores them from the setup", () => {
    for (const name of ['rush', 'tactical'] as const) {
      const setup = { ...botMatch(11), opening: OPENING_TICKS, rules: ruleset(name) };
      const w = createWorld(setup);
      expect(w.rules).toEqual(RULESETS[name]);
      expect(w.startUntil > 0).toBe(name === 'tactical');
      for (let t = 0; t < OPENING_TICKS + 60; t++) step(w, []);
      const back = restoreWorld(setup, snapshotWorld(w));
      expect(back.rules).toEqual(RULESETS[name]);
      expect(fullHash(back)).toBe(fullHash(w));
    }
    expect(createWorld(botMatch(11)).rules).toEqual(RULES_DEFAULT);
  });

  it('the start picker stays off in Hold the line, even in Tactical', () => {
    const setup = { seed: 5, size: 'medium' as const, opening: OPENING_TICKS, siege: siegeAt(0.5), rules: ruleset('tactical'), players: [{ faction: 0, team: 0, human: true }] };
    expect(createWorld(setup).startUntil).toBe(0);
  });

  it('elbow room: Rush lets every Swarmer in reach fire on one Shield; Tactical caps them', () => {
    const most = (rules: Rules) => {
      const w = field(rules);
      const t = put(w, 1, Kind.Tank, 300, 300);
      w.hp[t] = 1e6;
      for (let k = 0; k < 12; k++) put(w, 0, Kind.Dot, 300 + Math.cos((k / 12) * Math.PI * 2) * 8, 300 + Math.sin((k / 12) * Math.PI * 2) * 8);
      let top = 0;
      runTicks(w, 6, { each: (w) => {
        let on = 0;
        for (let b = 0; b < w.beamCount; b++) if (w.beams[b * 2 + 1] === t) on++;
        top = Math.max(top, on);
      } });
      return { top, crowd: w.crowd.some((v) => v > 0) };
    };
    expect(most(ruleset('rush'))).toEqual({ top: 12, crowd: false });
    expect(most(ruleset('tactical')).top).toBeLessThanOrEqual(6);
  });

  it('Spear siege: Rush Spears leave an enemy nest alone; Tactical Spears drain it', () => {
    const control = (rules: Rules) => {
      const w = field(rules);
      const n = nest(w, 1, 400, 300, { spawnAcc: -1e9 });
      for (let j = 0; j < 8; j++) put(w, 0, Kind.Lancer, 330, 270 + j * 7);
      runTicks(w, 30);
      return n.control;
    };
    expect(control(ruleset('rush'))).toBe(1);
    expect(control(ruleset('tactical'))).toBeLessThan(1);
  });

  it('formation moves: Rush sends a mixed group in a plain move; Tactical marches it in rows', () => {
    const marching = (rules: Rules) => {
      const w = field(rules, 1600, 900);
      const uids: number[] = [];
      [Kind.Dot, Kind.Tank, Kind.Lancer, Kind.Swift].forEach((k, r) => {
        for (let j = 0; j < 8; j++) uids.push(w.uid[put(w, 0, k, 300 + r * 9, 420 + j * 8)]);
      });
      expect(applyCommand(w, { t: 'move', p: 0, units: uids, x: 1200, y: 450, nest: -1 })).toBeNull();
      let paced = 0;
      for (let i = 0; i < w.n; i++) if (w.alive[i] && w.march[i] > 0) paced++;
      return paced;
    };
    expect(marching(ruleset('rush'))).toBe(0);
    expect(marching(ruleset('tactical'))).toBe(32);
  });

  it('positioning: a Spear up close hits full strength in Rush, less in Tactical', () => {
    const lost = (rules: Rules) => {
      const w = field(rules);
      const t = put(w, 1, Kind.Dot, 310, 300);
      w.hp[t] = 1e6;
      put(w, 0, Kind.Lancer, 300, 300);
      runTicks(w, 10);
      return 1e6 - w.hp[t];
    };
    const rush = lost(ruleset('rush')), tactical = lost(ruleset('tactical'));
    expect(rush).toBeGreaterThan(0);
    expect(tactical).toBeLessThan(rush * 0.8);
  });

  it('parses rules from the wire or a save: the known booleans and nothing else', () => {
    expect(parseRules(JSON.parse(JSON.stringify(ruleset('rush'))))).toEqual(RULESETS.rush);
    expect(parseRules({ ...ruleset('rush'), extra: true })).toBeNull();
    expect(parseRules({ ...ruleset('rush'), elbow: 1 })).toBeNull();
    const { siege: _, ...short } = ruleset('tactical');
    expect(parseRules(short)).toBeNull();
    expect(parseRules('rush')).toBeNull();
    expect(parseRules(null)).toBeNull();
  });

  it('unit jobs (#529): a save without the key reads as off and stays without it; with it, it is kept', () => {
    const { jobs: _, ...old } = ruleset('tactical');
    const back = parseRules(old)!;
    expect(back).toEqual(old);
    expect('jobs' in back).toBe(false);
    expect(parseRules({ ...old, jobs: true })).toEqual({ ...old, jobs: true });
    expect(parseRules({ ...old, jobs: 'yes' })).toBeNull();
    expect(rulesetName({ ...old, jobs: false })).toBe(rulesetName(old));
  });

  it('unit jobs (#529) are off in both presets and by default, until approved', () => {
    expect([RULESETS.rush.jobs, RULESETS.tactical.jobs, RULES_DEFAULT.jobs].map(Boolean)).toEqual([false, false, false]);
  });
});
