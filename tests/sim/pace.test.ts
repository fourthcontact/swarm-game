import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { newRun } from '../../src/campaign/run';
import { nodeSetup } from '../../src/campaign/battle';
import { buildSetup, loadPrefs } from '../../src/game/matchSetup';
import { paceRules } from '../../src/game/playtest';
import { TUTORIAL_RULES } from '../../src/game/tutorial/maps';
import { BEGINNER, Bot } from '../../src/sim/ai/bot';
import { gatherSpot, holdsOff, openingEnd, startRest } from '../../src/sim/ai/bot/pace';
import { Kind, NEUTRAL, TERRAIN, TICK_HZ, WALLS, escalation } from '../../src/sim/constants';
import { PACE } from '../../src/sim/pace';
import { escalationOf, paceOf } from '../../src/sim/playtest';
import '../../src/sim/playtestLoad';
import { RULES_DEFAULT, RULESETS, parseRules, ruleset, type Rules } from '../../src/sim/rules';
import { createWorld } from '../../src/sim/setup';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { step } from '../../src/sim/step';
import { planWall, wallBlock } from '../../src/sim/walls';
import { applyCommand } from '../../src/sim/commands';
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
      runTicks(w, 90 * TICK_HZ);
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

  it('a crystal charges at half its usual rate, all match long; without the pace it is unchanged (#456)', () => {
    /** energy a second from one crystal worth `value` */
    const gain = (rules: Rules, secs: number, value: number) => {
      const run = (held: boolean) => {
        const w = field(rules);
        nest(w, 0, 100, 800, { spawnAcc: -1e9 });
        nest(w, 1, 1500, 100, { spawnAcc: -1e9 });
        w.crystals.push({ x: 600, y: 400, r: 40, value, holder: held ? 0 : -1, last: 0 });
        if (held) spawnUnit(w, 0, Kind.Dot, 600, 400, 600, 400, 4);
        else spawnUnit(w, 0, Kind.Dot, 200, 400, 200, 400, 4);
        w.factions[0].energy = 0;
        at(w, secs);
        runTicks(w, 10 * TICK_HZ);
        return w.factions[0].energy;
      };
      return (run(true) - run(false)) / 10;
    };
    const late = PACE.ending.start + PACE.ending.ramp;
    for (const value of [1, 1.5]) {
      expect(gain(TACTICAL, 60, value)).toBeCloseTo(TERRAIN.crystalEnergy * value, 5);
      expect(gain(SLOW, 60, value)).toBeCloseTo(TERRAIN.crystalEnergy * value * PACE.crystal, 5);
      expect(gain(SLOW, late, value)).toBeCloseTo(TERRAIN.crystalEnergy * value * PACE.crystal, 5);
    }
  });

  it('a wall costs half at the slower pace, and the price the preview shows is the price charged (#456)', () => {
    const build = (rules: Rules) => {
      const w = field({ ...rules, walls: true });
      nest(w, 0, 100, 800, { spawnAcc: -1e9 });
      nest(w, 1, 1500, 100, { spawnAcc: -1e9 });
      const s = [0, 1, 2, 3, 4].map((k) => spawnUnit(w, 0, Kind.Tank, 520, 340 + k * 30, 520, 340 + k * 30, 10));
      const pts = [500, 325, 500, 475];
      const shown = planWall(w, 0, pts, s.length)!.cost;
      // nothing coming in, so what is gone is what was charged
      w.factions[0].mods.energyRate = 0;
      w.factions[0].energy = 100;
      expect(applyCommand(w, { t: 'wall', p: 0, units: s.map((i) => w.uid[i]), pts })).toBeNull();
      runTicks(w, 20 * TICK_HZ);
      expect(w.walls![0].hp).toEqual(Array(5).fill(WALLS.hp));
      return { shown, paid: 100 - w.factions[0].energy };
    };
    const slow = build(SLOW), usual = build(TACTICAL);
    expect(usual.shown).toBeCloseTo(15, 5);
    expect(usual.paid).toBeCloseTo(usual.shown, 5);
    expect(slow.shown).toBeCloseTo(15 * PACE.wall, 5);
    expect(slow.paid).toBeCloseTo(slow.shown, 5);
  });

  it('dots, turrets and dots at a wall hit softer, back to the usual by the end; Nova is as strong as ever', () => {
    const late = PACE.ending.start + PACE.ending.ramp;
    /** damage in three ticks: a Swarmer on a Shield, a capital's turret, a Spear on a drawn wall, and a Nova */
    const hits = (rules: Rules, secs: number) => {
      const w = field(rules);
      nest(w, 1, 1500, 800, { spawnAcc: -1e9 });
      nest(w, 0, 100, 100, { spawnAcc: -1e9 });
      const foe = spawnUnit(w, 1, Kind.Tank, 410, 400, 410, 400, 5);
      spawnUnit(w, 0, Kind.Dot, 400, 400, 400, 400, 5);
      at(w, secs);
      const hp = w.hp[foe];
      runTicks(w, 3);
      const dot = hp - w.hp[foe];
      const v = field(rules);
      nest(v, 0, 300, 300, { capital: true, spawnAcc: -1e9 });
      nest(v, 1, 1500, 800, { spawnAcc: -1e9 });
      const near = spawnUnit(v, 1, Kind.Tank, 370, 300, 370, 300, 5);
      at(v, secs);
      const nhp = v.hp[near];
      runTicks(v, 3);
      const turret = nhp - v.hp[near];
      const u = field(rules);
      nest(u, 0, 100, 100, { spawnAcc: -1e9 });
      nest(u, 1, 1500, 800, { spawnAcc: -1e9 });
      const hurt = spawnUnit(u, 1, Kind.Tank, 700, 400, 700, 400, 5);
      // out of their own reach, inside the Nova's
      const casters = [0, 1, 2, 3, 4, 5].map((k) => spawnUnit(u, 0, Kind.Dot, 640, 390 + k * 4, 640, 390 + k * 4, 5));
      u.factions[0].energy = 100;
      at(u, secs);
      const uhp = u.hp[hurt];
      step(u, [{ t: 'nova', p: 0, units: casters.map((i) => u.uid[i]) }]);
      const nova = uhp - u.hp[hurt];
      const b = field({ ...rules, walls: true });
      nest(b, 0, 100, 100, { spawnAcc: -1e9 });
      nest(b, 1, 1500, 800, { spawnAcc: -1e9 });
      const holders = [0, 1, 2, 3, 4].map((k) => spawnUnit(b, 1, Kind.Tank, 520, 250 + k * 25, 520, 250 + k * 25, 5));
      b.factions[1].energy = 100;
      step(b, [{ t: 'wall', p: 1, units: holders.map((i) => b.uid[i]), pts: [500, 225, 500, 375] }]);
      runTicks(b, 20 * TICK_HZ);
      at(b, secs);
      // it stands still, with its target behind the wall
      spawnUnit(b, 0, Kind.Lancer, 470, 300, 470, 300, 5);
      spawnUnit(b, 1, Kind.Tank, 515, 300, 515, 300, 5);
      const sum = () => b.walls![0].hp.reduce((a, x) => a + x, 0), whole = sum();
      runTicks(b, 3);
      return { dot, turret, wall: whole - sum(), nova };
    };
    const slow = hits(SLOW, 60), usual = hits(TACTICAL, 60);
    for (const h of Object.values(usual)) expect(h).toBeGreaterThan(0);
    expect(slow.dot / usual.dot).toBeCloseTo(PACE.fight, 5);
    expect(slow.turret / usual.turret).toBeCloseTo(PACE.fight, 5);
    expect(slow.wall / usual.wall).toBeCloseTo(PACE.fight, 5);
    expect(slow.nova).toBe(usual.nova);
    expect(hits(SLOW, late)).toEqual(hits(TACTICAL, late));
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

  it('an attack never stands in a rift: one across its gathering spot sends it straight in', () => {
    const spot = (x: number, r: number) => {
      const w = arena(7, 1600, 900, { walls: [], crystals: [], fields: [{ kind: 'rift', x1: x, y1: 100, x2: x, y2: 800, r }] });
      w.rules = { ...SLOW };
      const target = nest(w, 1, 1200, 450);
      const group = Array.from({ length: 20 }, () => spawnUnit(w, 0, Kind.Dot, 200, 450, 200, 450, 60));
      return gatherSpot(w, group, target);
    };
    const at = 1200 - 26 - PACE.bot.gather.out;
    expect(spot(at, 30)).toBeNull();
    // beside it, but under the group's edge
    expect(spot(at - 45, 20)).toBeNull();
    expect(spot(at - 300, 30)).toEqual([at, 450]);
  });

  it('a bot flags Attack for its team only once its dots go in, not as they set off to gather', () => {
    /** the tick bot 0 flags Attack at, and whether its attack was still on its way to gather */
    const flagged = (rules: Rules) => {
      const w = field(rules);
      w.factions[2].active = true;
      w.setTeam(2, 0);
      nest(w, 0, 200, 450, { spawnAcc: -1e9 });
      nest(w, 2, 200, 800, { spawnAcc: -1e9 });
      nest(w, 1, 1200, 450, { spawnAcc: -1e9 });
      for (let k = 0; k < 40; k++) spawnUnit(w, 0, Kind.Dot, 180 + (k % 8) * 6, 430 + (k >> 3) * 6, 200, 450, 60);
      const b = new Bot(0, { difficulty: 2, personality: 'rusher' }, 5);
      w.bots.push(b);
      at(w, 400);
      let gathering = false, went = false;
      runTicks(w, 5 * TICK_HZ, { each: (w) => {
        went ||= b.focus >= 0;
        if (w.pings.length) gathering ||= b.staged.some((s) => !!s.hold);
      } });
      return { went, flags: w.pings.length, gathering };
    };
    expect(flagged(TACTICAL)).toEqual({ went: true, flags: 1, gathering: false });
    expect(flagged(SLOW)).toEqual({ went: true, flags: 0, gathering: false });
  });

  it('dots walk round the end of a wall at the slower pace too', () => {
    /** px a dot against a wall is moved along it in a tick */
    const slide = (rules: Rules) => {
      const w = field({ ...rules, walls: true });
      nest(w, 0, 100, 100, { spawnAcc: -1e9 });
      nest(w, 1, 1500, 800, { spawnAcc: -1e9 });
      const holders = [0, 1, 2, 3, 4].map((k) => spawnUnit(w, 1, Kind.Tank, 520, 250 + k * 25, 520, 250 + k * 25, 5));
      w.factions[1].energy = 100;
      step(w, [{ t: 'wall', p: 1, units: holders.map((i) => w.uid[i]), pts: [500, 225, 500, 375] }]);
      runTicks(w, 20 * TICK_HZ);
      // against the last standing segment, by the wall's open end
      const [ax, ay, bx, by] = w.wallSegs, y = (ay + by) / 2, x = (ax + bx) / 2;
      const s = spawnUnit(w, 0, Kind.Dot, x - 20, y, 700, y, 5), out = [0, 0, 0];
      at(w, 60);
      wallBlock(w, s, x - 20, y, x, y, out);
      expect(out[2]).toBe(1);
      return Math.abs(out[1] - y);
    };
    expect(slide(SLOW) / slide(TACTICAL)).toBeCloseTo(PACE.move, 5);
  });

  it('an attack on a ringed nest goes on in through the wall, rather than rest outside it', () => {
    const w = field({ ...SLOW, walls: true });
    nest(w, 0, 700, 450, { spawnAcc: -1e9 });
    const target = nest(w, 1, 900, 450, { spawnAcc: -1e9 });
    const holders = Array.from({ length: 14 }, (_, k) => spawnUnit(w, 1, Kind.Tank, 900 + 70 * Math.cos(k), 450 + 70 * Math.sin(k), 900 + 70 * Math.cos(k), 450 + 70 * Math.sin(k), 10));
    w.factions[1].energy = 100;
    const pts = Array.from({ length: 17 }, (_, k) => [900 + 70 * Math.cos((k / 16) * 2 * Math.PI), 450 + 70 * Math.sin((k / 16) * 2 * Math.PI)]).flat();
    step(w, [{ t: 'wall', p: 1, units: holders.map((i) => w.uid[i]), pts }]);
    runTicks(w, 20 * TICK_HZ);
    expect(w.walls![0].closed).toBe(true);
    const spears = Array.from({ length: 80 }, (_, k) => spawnUnit(w, 0, Kind.Lancer, 690 + (k % 8) * 6, 430 + (k >> 3) * 6, 700, 450, 60));
    const b = new Bot(0, { difficulty: 2, personality: 'rusher' }, 5);
    w.bots.push(b);
    at(w, 400);
    // near enough that it doesn't gather first
    runTicks(w, 5 * TICK_HZ, { each: () => b.restUntil > 0 });
    expect(b.restUntil).toBeGreaterThan(w.tick);
    expect(b.staged).toEqual([]);
    const sent = spears.filter((s) => w.ox[s] !== 700);
    expect(sent.length).toBeGreaterThan(0);
    for (const s of sent) expect([w.ox[s], w.oy[s]]).toEqual([target.x, target.y]);
    // in before the rest is over
    runTicks(w, b.restUntil - w.tick, { each: (w) => target.control < 1 });
    expect(target.control).toBeLessThan(1);
  });

  it('a few dots on their own damaged nest, or on one a rival part claimed, never tend it slower than nobody would', () => {
    /** control change in 2 s, with `dots` of p0's on the nest */
    const change = (dots: number, o: { owner: number; controller: number }) => {
      const w = field(SLOW);
      nest(w, 0, 100, 100, { spawnAcc: -1e9 });
      nest(w, 1, 1500, 800, { spawnAcc: -1e9 });
      const n = nest(w, o.owner, 700, 450, { control: 0.5, controller: o.controller, spawnAcc: -1e9 });
      for (let k = 0; k < dots; k++) spawnUnit(w, 0, Kind.Dot, 690 + k * 6, 450, 700, 450, 20);
      runTicks(w, 2 * TICK_HZ);
      return Math.abs(n.control - 0.5);
    };
    for (const o of [{ owner: 0, controller: 0 }, { owner: -1, controller: 1 }]) {
      const alone = change(0, o);
      expect(alone).toBeGreaterThan(0.1);
      for (const dots of [1, 4]) expect(change(dots, o)).toBeCloseTo(alone, 2);
    }
  });

  it("a Beginner's attack still reaches a player within its turn", () => {
    for (const dist of [350, 700]) {
      const w = field(SLOW);
      w.factions[0].human = true;
      w.domShare = 2;
      const t = nest(w, 0, 300, 450, { spawnAcc: -1e9 });
      nest(w, 1, 300 + dist, 450, { spawnAcc: -1e9 });
      for (let k = 0; k < 80; k++) spawnUnit(w, 1, Kind.Dot, 280 + dist + (k % 10) * 6, 430 + Math.floor(k / 10) * 6, 300 + dist, 450, 60);
      const b = new Bot(1, { difficulty: BEGINNER, personality: 'expander' }, 5), g = b.d.gentle!;
      w.bots.push(b);
      // as one of its turns begins
      w.tick = g.grace + 4 * (g.turn + g.rest) - 1;
      expect(runTicks(w, g.turn + g.rest, { each: () => t.owner !== 0 })).toBeLessThan(g.turn + g.rest);
      expect(t.owner).not.toBe(0);
    }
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
