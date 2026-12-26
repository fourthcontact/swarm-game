import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { newRun } from '../../src/campaign/run';
import { nodeSetup } from '../../src/campaign/battle';
import { buildSetup, loadPrefs } from '../../src/game/matchSetup';
import { paceRules } from '../../src/game/playtest';
import { TUTORIAL_RULES } from '../../src/game/tutorial/maps';
import { Bot } from '../../src/sim/ai/bot';
import { gatherSpot, holdsOff, openingEnd, startRest } from '../../src/sim/ai/bot/pace';
import { Kind, NEUTRAL, TICK_HZ, escalation } from '../../src/sim/constants';
import { PACE } from '../../src/sim/pace';
import { escalationOf, paceOf } from '../../src/sim/playtest';
import '../../src/sim/playtestLoad';
import { RULES_DEFAULT, RULESETS, parseRules, ruleset, type Rules } from '../../src/sim/rules';
import { createWorld } from '../../src/sim/setup';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { step } from '../../src/sim/step';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, botMatch, nest, runTicks } from '../helpers';

// The slower pace (the `pace` rule, src/sim/pace.ts): off unless a setup asks for it.

const SLOW: Rules = { ...ruleset('tactical'), pace: true };
const TACTICAL = ruleset('tactical');
const at = (w: World, secs: number) => void (w.tick = Math.round(secs * TICK_HZ));

function field(rules: Rules): World {
  const w = arena(7, 1600, 900);
  w.rules = { ...rules };
  return w;
}

/** Seconds until 12 Swarmers of faction 0 have knocked a nest of `owner` to unowned. */
function fall(rules: Rules, owner: number, secs = 0): number {
  const w = field(rules);
  const n = nest(w, owner, 400, 400, { spawnAcc: -1e9 });
  // each side has somewhere else to be, so the match goes on
  nest(w, 0, 100, 100, { spawnAcc: -1e9 });
  nest(w, 1, 1500, 800, { spawnAcc: -1e9 });
  for (let k = 0; k < 12; k++) spawnUnit(w, 0, Kind.Dot, 392 + (k % 4) * 5, 395 + (k >> 2) * 5, 400, 400, 30);
  at(w, secs);
  return runTicks(w, 60 * TICK_HZ, { each: (w) => w.nests[n.id].owner !== owner }) / TICK_HZ;
}

describe('the slower pace', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is off everywhere by default', () => {
    for (const r of [RULESETS.rush, RULESETS.tactical, RULES_DEFAULT, TUTORIAL_RULES, buildSetup({ ...loadPrefs(), rules: 'tactical' }, 'x').rules!]) expect('pace' in r).toBe(false);
    const w = field(TACTICAL);
    for (const secs of [0, 100, 400, 1200, 3000]) {
      at(w, secs);
      expect([paceOf(w), escalationOf(w), w.domShareOf(0)]).toEqual([null, escalation(w.tick), w.domShare]);
    }
  });

  it('?pace turns it on for Tactical skirmishes only: not Rush, Hold the line or the campaign', () => {
    vi.stubGlobal('location', { search: '?debug&pace' });
    const rules = (p: object) => buildSetup({ ...loadPrefs(), ...p }, 'x').rules;
    expect(rules({ rules: 'tactical' })).toEqual(SLOW);
    expect(rules({ rules: 'rush' })).toEqual(RULESETS.rush);
    expect(rules({ rules: 'tactical', mode: 'hold' })).toEqual(RULESETS.tactical);
    const run = newRun('pace', 0, 'swarm', 0);
    expect(nodeSetup(run, run.nodes.find((n) => n.kind === 'conquest')!.id).rules!.pace).toBeUndefined();
    vi.stubGlobal('location', { search: '' });
    expect(rules({ rules: 'tactical' })).toEqual(RULESETS.tactical);
    expect(paceRules(ruleset('rush'), true)).toEqual(RULESETS.rush);
  });

  it('works with ?walls and without it, each flag bringing only its own rules', () => {
    const at = (search: string) => {
      vi.stubGlobal('location', { search });
      return buildSetup({ ...loadPrefs(), rules: 'tactical' }, 'x').rules;
    };
    expect(at('?pace&walls')).toEqual({ ...TACTICAL, walls: true, retype: true, pace: true });
    expect(at('?walls')).toEqual({ ...TACTICAL, walls: true, retype: true });
    expect(at('?pace')).toEqual(SLOW);
    const both = { ...botMatch(5), rules: { ...SLOW, walls: true, retype: true } };
    const play = () => {
      const w = createWorld(both);
      runTicks(w, 300 * TICK_HZ);
      return fullHash(w);
    };
    expect(play()).toBe(play());
  });

  it('comes through the wire and saves as an optional boolean, kept only when on', () => {
    expect(parseRules(JSON.parse(JSON.stringify(SLOW)))).toEqual(SLOW);
    expect(parseRules({ ...TACTICAL, pace: false })).toEqual(RULESETS.tactical);
    expect(parseRules({ ...TACTICAL, pace: 1 })).toBeNull();
    expect(parseRules({ ...SLOW, extra: true })).toBeNull();
  });

  it('nests take longer to fall, a rival\'s and a neutral one alike, until the ending is over', () => {
    for (const owner of [1, NEUTRAL]) {
      expect(fall(SLOW, owner) / fall(TACTICAL, owner)).toBeCloseTo(1 / PACE.capture, 1);
      const late = PACE.ending.start + PACE.ending.ramp;
      expect(fall(SLOW, owner, late)).toBe(fall(TACTICAL, owner, late));
    }
  });

  it('dots walk slower alone and in formation, nests spawn slower and energy comes slower, most of it back by the end', () => {
    const late = PACE.ending.start + PACE.ending.ramp;
    /** px 24 dots cover in 10 s, a nest's progress on its first dot in a tick, energy gained in 20 s */
    const rates = (rules: Rules, secs: number) => {
      const w = field(rules);
      nest(w, 0, 100, 800, { spawnAcc: -1e9 });
      nest(w, 1, 1500, 100, { spawnAcc: -1e9 });
      const s = Array.from({ length: 24 }, (_, k) => spawnUnit(w, 0, Kind.Dot, 200 + (k % 6) * 7, 400 + Math.floor(k / 6) * 7, 218, 410, 30));
      const lone = spawnUnit(w, 0, Kind.Dot, 200, 600, 1400, 600, 4);
      at(w, secs);
      const x0 = s.reduce((a, i) => a + w.x[i], 0), l0 = w.x[lone];
      step(w, [{ t: 'move', p: 0, units: s.map((i) => w.uid[i]), x: 1300, y: 410, nest: -1 }]);
      runTicks(w, 10 * TICK_HZ);
      const group = (s.reduce((a, i) => a + w.x[i], 0) - x0) / s.length, alone = w.x[lone] - l0;
      const v = field(rules);
      nest(v, 0, 300, 300);
      nest(v, 1, 1500, 800, { spawnAcc: -1e9 });
      v.factions[0].energy = 0;
      at(v, secs);
      // before any dot: a fuller army slows its nests
      step(v, []);
      const made = v.nests[0].spawnAcc;
      runTicks(v, 20 * TICK_HZ);
      const energy = v.factions[0].energy;
      return { group, alone, energy, made };
    };
    const slow = rates(SLOW, 60), usual = rates(TACTICAL, 60);
    expect(slow.group / usual.group).toBeCloseTo(PACE.move, 1);
    expect(slow.alone / usual.alone).toBeCloseTo(PACE.move, 1);
    expect(slow.energy / usual.energy).toBeCloseTo(PACE.energy, 1);
    expect(slow.made / usual.made).toBeCloseTo(PACE.spawn, 5);
    const w = field(SLOW), p = paceOf(w)!;
    at(w, late);
    expect([p.move(w), p.spawn(w), p.energy(w), p.capture(w)]).toEqual([PACE.ending.move, PACE.ending.spawn, PACE.ending.spawn, 1]);
  });

  it('escalation comes later, and the ending lowers the share of nests that wins', () => {
    const w = field(SLOW);
    for (let k = 0; k < 20; k++) nest(w, k % 2, 100 + 60 * k, 100);
    const { start, ramp, share, least } = PACE.ending;
    at(w, PACE.escalation.start);
    expect(escalationOf(w)).toBe(0);
    at(w, PACE.escalation.start + PACE.escalation.ramp);
    expect(escalationOf(w)).toBe(1);
    at(w, start);
    expect(w.domNeed(0)).toBe(14);
    at(w, start + ramp);
    expect(w.domShareOf(0)).toBeCloseTo(0.7 - share);
    // a low share stops where only one side can hold it, and one already lower stays
    w.domShare = 0.6;
    expect(w.domShareOf(0)).toBe(least);
    w.domShare = 0.5;
    expect(w.domShareOf(0)).toBe(0.5);
    // Domination is won on key nests, on its own clock
    w.domShare = 0.7;
    w.keys = [0];
    expect(w.domShareOf(0)).toBe(0.7);
  });

  it('a bot leaves rivals alone in its opening and while it rests, but never one about to win', () => {
    // the opening is off by default: every rival is fair game from GO
    expect(holdsOff(new Bot(0, { difficulty: 2, personality: 'rusher' }, 5), field(SLOW), nest(field(SLOW), 1, 900, 100))).toBe(false);
    const { opening } = PACE.bot;
    onTestFinished(() => void (PACE.bot.opening = opening));
    PACE.bot.opening = { secs: 180, spread: 60 };
    const w = field(SLOW);
    const mine = nest(w, 0, 100, 100), theirs = nest(w, 1, 900, 100), free = nest(w, NEUTRAL, 500, 100);
    const b = new Bot(0, { difficulty: 2, personality: 'rusher' }, 5);
    expect([mine, theirs, free].map((n) => holdsOff(b, w, n))).toEqual([true, true, false]);
    at(w, PACE.bot.opening.secs + PACE.bot.opening.spread);
    expect(holdsOff(b, w, theirs)).toBe(false);
    startRest(b, w, free);
    expect(holdsOff(b, w, theirs)).toBe(false);
    startRest(b, w, theirs);
    expect(holdsOff(b, w, theirs)).toBe(true);
    // nor one that is ahead
    const extra = nest(w, 1, 900, 300);
    expect(holdsOff(b, w, theirs)).toBe(false);
    extra.owner = NEUTRAL;
    w.domTicks[1] = 1;
    expect(holdsOff(b, w, theirs)).toBe(false);
    w.domTicks[1] = 0;
    w.tick += PACE.bot.rest * TICK_HZ;
    expect(holdsOff(b, w, theirs)).toBe(false);
    // the bots' openings end at different times
    const ends = [0, 1, 2, 3].map((f) => openingEnd(w, f));
    expect(new Set(ends).size).toBe(4);
    for (const e of ends) expect(e).toBeGreaterThanOrEqual(PACE.bot.opening.secs * TICK_HZ);
  });

  it('a big attack stands outside its target before it goes in; a small one goes straight there', () => {
    /** seconds the attack's nearest dot stands in the band outside the ring where it gathers */
    const stands = (rules: Rules, dots: number) => {
      const w = field(rules);
      nest(w, 0, 200, 450, { spawnAcc: -1e9 });
      const target = nest(w, 1, 1200, 450, { spawnAcc: -1e9 });
      for (let k = 0; k < dots; k++) spawnUnit(w, 0, Kind.Dot, 180 + (k % 8) * 6, 430 + (k >> 3) * 6, 200, 450, 60);
      w.bots.push(new Bot(0, { difficulty: 2, personality: 'rusher' }, 5));
      at(w, 400);
      let still = 0, last = Infinity;
      runTicks(w, 90 * TICK_HZ, { each: (w) => {
        let d = Infinity;
        for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0) d = Math.min(d, Math.hypot(w.x[i] - target.x, w.y[i] - target.y) - target.r);
        if (d > 80 && d < 260 && Math.abs(last - d) < 0.5) still++;
        last = d;
        return d < 40;
      } });
      return still / TICK_HZ;
    };
    expect(stands(SLOW, 40)).toBeGreaterThan(PACE.bot.gather.secs - 1);
    expect(stands(TACTICAL, 40)).toBeLessThan(1);
    const w = field(SLOW);
    const target = nest(w, 1, 1200, 450);
    const group = Array.from({ length: PACE.bot.gather.min }, () => spawnUnit(w, 0, Kind.Dot, 200, 450, 200, 450, 60));
    expect(gatherSpot(w, group, target)).toEqual([1200 - 26 - PACE.bot.gather.out, 450]);
    expect(gatherSpot(w, group.slice(1), target)).toBeNull();
  });

  it('a snapshot mid-rest and mid-gathering plays on like the original', () => {
    const setup = { ...botMatch(11), rules: SLOW };
    const w = createWorld(setup);
    // on to a moment when one bot rests while another attack gathers
    runTicks(w, 8 * 60 * TICK_HZ, { each: (w) => w.bots.some((b) => b.restUntil > w.tick) && w.bots.some((b) => b.staged.some((s) => s.hold !== undefined)) });
    expect(w.bots.some((b) => b.staged.some((s) => s.hold !== undefined))).toBe(true);
    const back = restoreWorld(setup, snapshotWorld(w));
    for (let t = 0; t < 40 * TICK_HZ; t++) (step(w, []), step(back, []));
    expect(fullHash(back)).toBe(fullHash(w));
  });

  it('with the flag off, bots save no new state', () => {
    const w = createWorld({ ...botMatch(11), rules: TACTICAL });
    runTicks(w, 200 * TICK_HZ);
    for (const b of w.bots) expect('rest' in b.exportState()).toBe(false);
  });
});
