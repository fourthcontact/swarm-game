// Which matches play walls, retype, Convert and the slower pace (#456).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nodeSetup } from '../../src/campaign/battle';
import { newRun } from '../../src/campaign/run';
import { buildSetup, loadPrefs, MATCH_MODES, matchRules, quickSetup, savePrefs } from '../../src/game/matchSetup';
import { replay } from '../../src/game/replay/replay';
import type { Recording } from '../../src/game/replay/recording';
import { MISSIONS } from '../../src/game/tutorial/missions';
import { randomSetup } from '../../src/ui/menu';
import { worldHash } from '../../src/sim/hash';
import '../../src/sim/playtestLoad';
import { OPTIONAL_KEYS, parseRules, RULES_DEFAULT, RULESETS, type Rules } from '../../src/sim/rules';
import { createWorld } from '../../src/sim/setup';
import { botMatch, runTicks } from '../helpers';

const MAPS = { gaps: true, varied: true };
const ALL = { walls: true, retype: true, convert: true, pace: true, small: true, ...MAPS };
const { pace: _, ...NO_PACE } = ALL;
const extras = (r: Rules | undefined) => OPTIONAL_KEYS.filter((k) => k in r!);

describe('the rules a match gets (#456)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('every Tactical skirmish has them all, Hold the line all but the pace, and Rush only the varied maps and finer paths', () => {
    for (const mode of MATCH_MODES) {
      expect(buildSetup({ ...loadPrefs(), rules: 'tactical', mode }, 'x').rules).toEqual({ ...RULESETS.tactical, ...(mode === 'hold' ? NO_PACE : ALL) });
      expect(buildSetup({ ...loadPrefs(), rules: 'rush', mode }, 'x').rules).toEqual({ ...RULESETS.rush, ...MAPS });
    }
  });

  it('quick matches and the menu’s suggested ones follow the ruleset picked last', () => {
    let saved: string | null = null;
    vi.stubGlobal('localStorage', { getItem: () => saved, setItem: (_k: string, v: string) => void (saved = v) });
    for (const rules of ['rush', 'tactical'] as const) {
      savePrefs({ ...loadPrefs(), rules });
      for (const s of [randomSetup(1), quickSetup('ffa'), quickSetup('easy1v1')]) expect(s.rules).toEqual(matchRules(rules, 'conquest'));
    }
  });

  it('the old flags do nothing', () => {
    vi.stubGlobal('location', { search: '?walls&pace&convert' });
    expect(buildSetup({ ...loadPrefs(), rules: 'rush' }, 'x').rules).toEqual({ ...RULESETS.rush, ...MAPS });
    vi.stubGlobal('location', { search: '' });
    expect(extras(buildSetup({ ...loadPrefs(), rules: 'tactical' }, 'x').rules)).toHaveLength(7);
  });

  it('the presets, the campaign and the tutorial have none', () => {
    for (const r of [RULESETS.rush, RULESETS.tactical, RULES_DEFAULT]) expect(extras(r)).toEqual([]);
    for (const m of MISSIONS) expect(extras(m.setup().rules), m.id).toEqual([]);
    for (const rules of ['rush', 'tactical'] as const) {
      const run = newRun('extras', 0, 'swarm', 0, 'standard', rules);
      for (const n of run.nodes) if (n.kind !== 'start') expect(extras(nodeSetup(run, n.id).rules), n.kind).toEqual([]);
    }
  });

  it('a recording of what players get now plays back the same, on the same varied map', () => {
    for (const rules of [matchRules('rush', 'conquest'), matchRules('tactical', 'conquest')]) {
      const setup = { ...botMatch(4), rules }, w = createWorld(setup);
      runTicks(w, 900);
      const rec = JSON.parse(JSON.stringify({ setup, log: [], end: { tick: w.tick, hash: worldHash(w) } })) as Recording;
      expect(replay(rec).ok).toBe(true);
    }
  });

  it('an older Tactical save or replay keeps the rules it was recorded with', () => {
    const { quickMarch: _q, ...older } = RULESETS.tactical;
    expect(parseRules(older)).toEqual({ ...RULESETS.tactical, quickMarch: false });
    for (const rules of [RULESETS.tactical, { ...RULESETS.tactical, walls: true, retype: true }]) {
      expect(parseRules(JSON.parse(JSON.stringify(rules)))).toEqual(rules);
      const setup = { ...botMatch(4), rules: { ...rules } };
      const w = createWorld(setup);
      runTicks(w, 300);
      const rec = JSON.parse(JSON.stringify({ setup, log: [], end: { tick: w.tick, hash: worldHash(w) } })) as Recording;
      const back = replay(rec);
      expect(back.ok).toBe(true);
      expect(back.world.rules).toEqual(rules);
    }
  });
});
