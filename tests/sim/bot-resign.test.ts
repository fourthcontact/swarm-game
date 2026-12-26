import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Bot } from '../../src/sim/ai/bot';
import { answerConcede, askedOf, outlook } from '../../src/sim/ai/bot/resign';
import { applyCommand } from '../../src/sim/commands';
import { Kind, TICK_HZ } from '../../src/sim/constants';
import { PACE } from '../../src/sim/pace';
import '../../src/sim/playtestLoad';
import { ruleset } from '../../src/sim/rules';
import { sanitizeCommand } from '../../src/sim/sanitize';
import { seatToBot } from '../../src/sim/seats';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { spawnUnit, World } from '../../src/sim/world';
import { botMatch, nest } from '../helpers';

// Bots with no way back resign (the slower pace, src/sim/ai/bot/resign.ts).

const R = PACE.bot.resign;
const saved = { ...R };
// The same rule on shorter clocks, so nobody steps through minutes of waiting (CI time).
beforeEach(() => void Object.assign(R, { from: 20, hold: 8, ask: 12, again: 12 }));
afterEach(() => void Object.assign(R, saved));

/** One seat per team entry; `humans` are players' seats, the rest bots. Seat f holds nests[f] nests and dots[f] dots, too far apart to fight. */
function match(teams: number[], humans: number[], nests: number[], dots: number[], pace = true): World {
  const w = new World(teams.length, 4000, 3000);
  w.rules = { ...ruleset('tactical'), ...(pace ? { pace: true } : {}) };
  teams.forEach((t, f) => {
    w.factions[f].active = true;
    w.factions[f].human = humans.includes(f);
    w.setTeam(f, t);
    for (let k = 0; k < nests[f]; k++) nest(w, f, 150 + k * 300, 200 + f * 800, { spawnAcc: -1e9 });
    for (let k = 0; k < dots[f]; k++) spawnUnit(w, f, Kind.Dot, 150 + (k % 10) * 7, 200 + f * 800 + Math.floor(k / 10) * 7, 150, 200 + f * 800, 60);
    // powerless, and passive once placed: only the resigning is tested
    if (!humans.includes(f)) w.bots.push(new Bot(f, { difficulty: 2, personality: 'turtler' }, 1));
  });
  // nobody holds enough to win
  w.domShare = 2;
  w.tick = R.from * TICK_HZ;
  return w;
}

/** Step `secs`, or until `done`; bots only judge, they give no orders. */
function run(w: World, secs: number, done: (w: World) => boolean = () => false): number {
  for (const b of w.bots) {
    const issue = b.issue;
    b.issue = (v, c) => (c.t === 'resign' ? issue.call(b, v, c) : undefined);
  }
  const from = w.tick;
  while (w.tick - from < secs * TICK_HZ && !w.over && !done(w)) step(w, []);
  return (w.tick - from) / TICK_HZ;
}

describe('bots resign at the slower pace', () => {
  it('a bot far behind asks the player, after its hold, and resigns on a yes: the player wins', () => {
    const w = match([0, 1], [0], [4, 1], [120, 4]);
    expect(outlook(w, 1)).toBeLessThan(R.share);
    const secs = run(w, 200, (w) => !!askedOf(w, 0));
    expect(secs).toBeGreaterThanOrEqual(R.hold);
    expect(secs).toBeLessThan(R.hold + 5);
    expect(w.factions[1].eliminated).toBe(false);
    expect(applyCommand(w, { t: 'concede', p: 0, team: 1, ok: true })).toBeNull();
    expect(askedOf(w, 0)).toBeNull();
    run(w, 5);
    expect([w.factions[1].resigned, w.over, w.winnerTeam]).toEqual([true, true, 0]);
  });

  it('a no stands: it plays on and never asks again', () => {
    const w = match([0, 1], [0], [4, 1], [120, 4]);
    run(w, 200, (w) => !!askedOf(w, 0));
    expect(applyCommand(w, { t: 'concede', p: 0, team: 1, ok: false })).toBeNull();
    expect(run(w, 60, (w) => !!askedOf(w, 0) || w.factions[1].eliminated)).toBeGreaterThanOrEqual(60);
  });

  it('a yes given before it recovered is asked for again', () => {
    const w = match([0, 1], [0], [4, 1], [120, 4]);
    run(w, 200, (w) => !!askedOf(w, 0));
    applyCommand(w, { t: 'concede', p: 0, team: 1, ok: true });
    const more = Array.from({ length: 150 }, (_, k) => spawnUnit(w, 1, Kind.Dot, 150 + (k % 15) * 7, 1100 + Math.floor(k / 15) * 7, 150, 1100, 60));
    run(w, 5);
    expect(w.factions[1].resigned).toBe(false);
    for (const i of more) if (w.alive[i]) w.hp[i] = -1, w.dmg[i] = 1;
    run(w, 200, (w) => !!askedOf(w, 0));
    expect([w.factions[1].resigned, askedOf(w, 0)?.team]).toEqual([false, 1]);
  });

  it('unanswered, it plays on and asks again later', () => {
    const w = match([0, 1], [0], [4, 1], [120, 4]);
    run(w, 200, (w) => !!askedOf(w, 0));
    expect(run(w, 200, (w) => !askedOf(w, 0))).toBeCloseTo(R.ask, 0);
    expect(w.factions[1].eliminated).toBe(false);
    const wait = run(w, 200, (w) => !!askedOf(w, 0));
    expect(wait).toBeGreaterThanOrEqual(R.again - 2);
    expect(wait).toBeLessThan(R.again + 5);
  });

  it('every player still standing against it has to agree; one who is out, or whose seat a bot plays, is not asked', () => {
    const asked = (setup: (w: World) => void) => {
      const w = match([0, 1, 2], [0, 2], [4, 1, 4], [120, 4, 120]);
      setup(w);
      run(w, 200, (w) => !!askedOf(w, 0));
      return w;
    };
    const w = asked(() => {});
    expect(askedOf(w, 2)?.team).toBe(1);
    applyCommand(w, { t: 'concede', p: 0, team: 1, ok: true });
    run(w, 5);
    expect(w.factions[1].resigned).toBe(false);
    applyCommand(w, { t: 'concede', p: 2, team: 1, ok: true });
    run(w, 5);
    // the two players fight on
    expect([w.factions[1].resigned, w.over]).toEqual([true, false]);
    const away = asked((w) => void seatToBot(w, 2, { difficulty: 0, personality: 'expander' }));
    expect(askedOf(away, 2)).toBeNull();
    applyCommand(away, { t: 'concede', p: 0, team: 1, ok: true });
    run(away, 5);
    expect(away.factions[1].resigned).toBe(true);
  });

  it('with no player against it, it just resigns, and the others play on', () => {
    const w = match([0, 1, 2], [], [4, 1, 4], [120, 4, 120]);
    run(w, R.hold + 10);
    expect(w.factions.slice(0, 3).map((f) => f.resigned)).toEqual([false, true, false]);
    expect(w.over).toBe(false);
  });

  it("a side of bots judges itself and leaves as one, and a side with a player's seat never resigns", () => {
    // seat 2 alone is hopeless, but its side isn't
    const strong = match([0, 1, 1], [], [4, 4, 1], [120, 100, 4]);
    run(strong, R.hold + 20);
    expect(strong.factions.some((f) => f.resigned)).toBe(false);
    const weak = match([0, 1, 1], [], [4, 1, 1], [160, 4, 4]);
    run(weak, R.hold + 20);
    expect([weak.factions[1].resigned, weak.factions[2].resigned, weak.winnerTeam]).toEqual([true, true, 0]);
    // the player's ally, and a dropped player's own seat
    const ally = match([0, 1, 1], [1], [4, 1, 1], [160, 4, 4]);
    seatToBot(ally, 1, { difficulty: 0, personality: 'expander' });
    run(ally, R.hold + 20);
    expect(ally.factions.some((f) => f.resigned)).toBe(false);
  });

  it('only after a while, only far behind, and not without the pace', () => {
    const early = match([0, 1], [], [4, 1], [120, 4]);
    early.tick = 30;
    expect(run(early, 200, (w) => w.over)).toBeGreaterThan(R.from + R.hold - 5);
    for (const w of [match([0, 1], [], [4, 3], [120, 90]), match([0, 1], [], [4, 1], [120, 4], false)]) {
      run(w, R.hold + 20);
      expect([w.over, w.concedes]).toEqual([false, undefined]);
    }
  });

  it('counts its nests at the rate they really make dots: a Brutal bot makes more', () => {
    const w = match([0, 1], [], [4, 3], [120, 4]);
    const plain = outlook(w, 1), army = 4 / 120;
    w.factions[1].prodMult = 1.5;
    expect(outlook(w, 1)).toBeGreaterThan(plain);
    // the army's share of it stays as it was
    expect(outlook(w, 1)).toBeLessThan(plain * 1.5);
    expect(plain).toBeGreaterThan(army);
    const spawn = w.factions[1].mods.spawnRate;
    w.factions[1].prodMult = 1;
    w.factions[1].mods.spawnRate = spawn * 1.5;
    expect(outlook(w, 1)).toBeGreaterThan(plain);
  });

  it('an answer nobody asked for does nothing, and a garbled one is dropped', () => {
    const w = match([0, 1], [0], [4, 1], [120, 4]);
    expect(applyCommand(w, { t: 'concede', p: 0, team: 1, ok: true })).toBe('needless');
    run(w, 200, (w) => !!askedOf(w, 0));
    expect(answerConcede(w, 1, 1, true)).toBe(false);
    for (const bad of [{ team: -1, ok: true }, { team: 1.5, ok: true }, { team: 99, ok: true }, { team: 1, ok: 1 }, { team: 1 }]) expect(sanitizeCommand(w, { t: 'concede', p: 0, ...bad })).toBeNull();
  });

  it('a snapshot taken while it asks plays on like the original', () => {
    const setup = { ...botMatch(5), rules: { ...ruleset('tactical'), pace: true } };
    // asks as soon as it can, whatever its strength
    Object.assign(R, { share: 100, from: 0, hold: 5 });
    setup.players = setup.players.map((p, i) => (i ? p : { faction: p.faction, team: p.team, human: true }));
    const w = createWorld(setup);
    while (!askedOf(w, 0)) step(w, []);
    const v = restoreWorld(setup, snapshotWorld(w));
    expect(fullHash(v)).toBe(fullHash(w));
    const yes = { t: 'concede' as const, p: 0, team: askedOf(w, 0)!.team, ok: true };
    for (const x of [w, v]) for (let k = 0; k < 300; k++) step(x, k ? [] : [yes]);
    expect(w.factions[yes.team].resigned).toBe(true);
    expect(fullHash(v)).toBe(fullHash(w));
  });
});
