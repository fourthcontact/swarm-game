import { describe, expect, it } from 'vitest';
import { nodeSetup } from '../../src/campaign/battle';
import { newRun, runRules, type RunState } from '../../src/campaign/run';
import { RULESETS } from '../../src/sim/rules';
import { createWorld } from '../../src/sim/setup';

// Rulesets (#520): a run keeps the ruleset it started with, and every battle plays it, never with the start picker.
describe('campaign rulesets (#520)', () => {
  it('a new run is Tactical unless it asks for Rush; each battle plays the run’s rules', () => {
    const tactical = newRun('rules', 0);
    const rush = newRun('rules', 0, 'swarm', 0, 'standard', 'rush');
    expect([runRules(tactical), runRules(rush)]).toEqual(['tactical', 'rush']);
    for (const run of [tactical, rush]) {
      for (const n of run.nodes) {
        if (n.kind === 'start') continue;
        const want = { ...RULESETS[runRules(run)], startPick: false };
        const setup = nodeSetup(run, n.id);
        expect(setup.rules).toEqual(want);
        if (n.kind === 'conquest') expect(createWorld(setup).startUntil).toBe(0);
      }
    }
    // the same run otherwise: the ruleset changes no map or battle
    expect(rush.nodes).toEqual(tactical.nodes);
  });

  it('a run saved before rulesets is Tactical', () => {
    const old: RunState = newRun('old', 0, 'swarm', 0, 'standard', 'rush');
    delete old.rules;
    expect(runRules(old)).toBe('tactical');
  });
});
