import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/sim/ai/bot';
import { assess } from '../../src/sim/ai/bot/assess';
import { FLAG_BOT } from '../../src/sim/ai/bot/config';
import { botFlagsOnTeam, dangerWeigh, flagValue, heedDanger, responders, sendFlags, stressOf } from '../../src/sim/ai/bot/flags';
import { applyCommand, type Command } from '../../src/sim/commands';
import { Kind, NEUTRAL, TICK_HZ } from '../../src/sim/constants';
import { PING_KINDS, updatePings, type PingKind } from '../../src/sim/pings';
import { sanitizeCommand } from '../../src/sim/sanitize';
import { createWorld } from '../../src/sim/setup';
import { removeUnit, spawnUnit, type Nest, type World } from '../../src/sim/world';
import { arena, botMatch, nest, runTicks } from '../helpers';

const K = (k: PingKind) => PING_KINDS.indexOf(k);
const flag = (p: number, k: PingKind, n: Nest): Command => ({ t: 'ping', p, k: K(k), x: n.x, y: n.y, nest: n.id, unit: 0 });

/** `count` idle dots of f in a grid at (x, y). */
function dots(w: World, f: number, x: number, y: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const ux = x + (i % 6) * 10, uy = y + Math.floor(i / 6) * 10;
    spawnUnit(w, f, Kind.Dot, ux, uy, ux, uy, 10);
  }
}

/**
 * Player 0 and bot 1 on team 0, faction 2 on team 1. The bot holds `home`
 * with `mine` dots; the player holds `theirs`, with 6 of 2's dots on it.
 */
function allies(mine: number): { w: World; bot: Bot; home: Nest; theirs: Nest } {
  const w = arena(3, 2400, 1200);
  w.factions[2].active = true;
  w.setTeam(1, 0);
  w.setTeam(2, 1);
  w.factions[0].human = true;
  const home = nest(w, 1, 500, 600, { spawnAcc: -1e9, capital: true });
  const theirs = nest(w, 0, 1300, 600, { spawnAcc: -1e9 });
  nest(w, 2, 2300, 100, { spawnAcc: -1e9 });
  dots(w, 1, 470, 560, mine);
  dots(w, 2, 1290, 640, 6);
  const bot = new Bot(1, { difficulty: 2, personality: 'expander' }, 9);
  w.bots.push(bot);
  return { w, bot, home, theirs };
}

/** p's dots ordered onto nest n */
const sentTo = (w: World, p: number, n: Nest) => {
  let k = 0;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === p && w.ox[i] === n.x && w.oy[i] === n.y) k++;
  return k;
};

/** A Hard bot thinks every 24 ticks, so 30 ticks hold one think. */
const THINK = 30;

describe('bots answer flags (#403)', () => {
  it('a bot ally answers Help here with a share of its army, and says yes', () => {
    const { w, theirs } = allies(30);
    expect(applyCommand(w, flag(0, 'help', theirs))).toBeNull();
    runTicks(w, THINK);
    const g = w.pings[0];
    expect(g.yes).toBe(1 << 1);
    expect(g.no).toBe(0);
    const sent = sentTo(w, 1, theirs);
    expect(sent).toBeGreaterThanOrEqual(FLAG_BOT.minSend);
    expect(sent).toBeLessThan(30); // a share, not everything
  });

  it("says no and stays home when it can't spare the dots", () => {
    const { w, theirs } = allies(FLAG_BOT.minSend - 1);
    applyCommand(w, flag(0, 'help', theirs));
    runTicks(w, THINK);
    expect(w.pings[0].no).toBe(1 << 1);
    expect(w.pings[0].yes).toBe(0);
    expect(sentTo(w, 1, theirs)).toBe(0);
  });

  it('a stressed bot ignores the flag: no answer, no dots; once calm it answers', () => {
    const { w, bot, home, theirs } = allies(30);
    dots(w, 2, home.x - 25, home.y - 10, 60);
    w.grid.build(w);
    expect(stressOf(w, assess(bot, w))).toBeGreaterThan(0.6);
    applyCommand(w, flag(0, 'defend', theirs));
    runTicks(w, THINK);
    const g = w.pings[0];
    expect(g.yes | g.no).toBe(0);
    expect(bot.flags.answered).toEqual([]);
    expect(sentTo(w, 1, theirs)).toBe(0);
    // the attackers vanish: on a later think, while the flag lasts, it answers
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 2) removeUnit(w, i);
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 1) (w.ox[i] = w.x[i]), (w.oy[i] = w.y[i]);
    runTicks(w, THINK);
    expect(w.pings[0].id).toBe(g.id);
    expect(w.pings[0].yes | w.pings[0].no).toBe(1 << 1);
  });

  it('stress: a nest at risk, dots fighting, dots on the move', () => {
    const { w, bot, home } = allies(20);
    w.grid.build(w);
    expect(stressOf(w, assess(bot, w))).toBe(0);
    // half its dots fighting
    for (let i = 0, k = 0; i < w.n && k < 10; i++) if (w.owner[i] === 1) (w.engaged[i] = 1), k++;
    expect(stressOf(w, assess(bot, w))).toBeCloseTo(0.5);
    w.engaged.fill(0);
    // all of them marching off: weighted less
    for (let i = 0; i < w.n; i++) if (w.owner[i] === 1) w.ox[i] = 2000;
    expect(stressOf(w, assess(bot, w))).toBeCloseTo(FLAG_BOT.committed);
    // enemies outnumbering it at home: their share of the strength there
    dots(w, 2, home.x, home.y, 40);
    w.grid.build(w);
    expect(stressOf(w, assess(bot, w))).toBeCloseTo(40 / 60);
  });

  it('joins an Attack on a rival nest', () => {
    const { w } = allies(30);
    const rival = nest(w, 2, 1100, 300, { spawnAcc: -1e9 });
    applyCommand(w, flag(0, 'attack', rival));
    runTicks(w, THINK);
    expect(w.pings[0].yes).toBe(1 << 1);
    expect(sentTo(w, 1, rival)).toBeGreaterThanOrEqual(FLAG_BOT.minSend);
  });

  it("a Beginner bot doesn't join an attack on a player's dots outside its turn (#117)", () => {
    const { w } = allies(30);
    w.bots = [new Bot(1, { difficulty: 4, personality: 'expander' }, 9)];
    w.factions[2].human = true;
    let enemy = -1;
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 2) enemy = i;
    // a flag following the player's dots: no nest to read the owner from
    applyCommand(w, { t: 'ping', p: 0, k: K('attack'), x: w.x[enemy], y: w.y[enemy], nest: -1, unit: w.uid[enemy] });
    runTicks(w, 120);
    expect(w.pings[0].unit).toBe(w.uid[enemy]);
    expect(w.pings[0].yes).toBe(0);
  });

  it("answers each flag once, and never an enemy's", () => {
    const { w, theirs } = allies(30);
    applyCommand(w, flag(2, 'help', theirs));
    applyCommand(w, flag(0, 'help', theirs));
    runTicks(w, THINK * 3);
    const [enemy, mine] = w.pings;
    expect(enemy.yes | enemy.no).toBe(0);
    expect(mine.yes).toBe(1 << 1);
    expect(w.bots[0].flags.answered).toEqual([mine.id]);
  });

  it('Going: a neutral nest an ally heads for is worth less, a rival one more (#446)', () => {
    const { w, bot } = allies(0);
    const free = nest(w, -1, 900, 900, { control: 0, controller: -1 });
    const rival = nest(w, 2, 1500, 900, { spawnAcc: -1e9 });
    expect(flagValue(bot, w, free)).toBe(1);
    expect(flagValue(bot, w, rival)).toBe(1);
    applyCommand(w, flag(0, 'going', free));
    applyCommand(w, flag(0, 'going', rival));
    expect(flagValue(bot, w, free)).toBe(FLAG_BOT.going);
    expect(flagValue(bot, w, rival)).toBe(FLAG_BOT.aligned);
  });
});

/** `count` dots of f at (x, y) walking to (ox, oy). */
function walkers(w: World, f: number, x: number, y: number, count: number, ox: number, oy: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(spawnUnit(w, f, Kind.Dot, x + (i % 6) * 10, y + Math.floor(i / 6) * 10, ox, oy, 10));
  return out;
}

describe('bots say yes more often (#446)', () => {
  it('turns part of a group on its way elsewhere to an Attack flag', () => {
    const { w, home } = allies(4);
    const far = nest(w, -1, 2100, 1100, { control: 0, controller: -1 });
    const rival = nest(w, 2, 1100, 250, { spawnAcc: -1e9 });
    const group = walkers(w, 1, 700, 600, 20, far.x, far.y);
    const uids = group.map((s) => w.uid[s]);
    applyCommand(w, flag(0, 'attack', rival));
    runTicks(w, THINK);
    expect(w.pings[0].yes).toBe(1 << 1);
    const slots = uids.map((u) => w.uidToSlot.get(u)!);
    const turned = slots.filter((s) => w.ox[s] === rival.x && w.oy[s] === rival.y).length;
    expect(turned).toBeGreaterThanOrEqual(FLAG_BOT.minJoin);
    // part of it, not all: the rest keep going
    expect(turned).toBeLessThanOrEqual(20 * FLAG_BOT.peel);
    expect(slots.filter((s) => w.ox[s] === far.x).length).toBeGreaterThanOrEqual(20 - 20 * FLAG_BOT.peel);
    expect(home.owner).toBe(1);
  });

  it("doesn't turn dots about to land, nor those walking home", () => {
    const { w, home } = allies(4);
    const near = nest(w, -1, 815, 600, { control: 0, controller: -1 });
    const rival = nest(w, 2, 1100, 250, { spawnAcc: -1e9 });
    walkers(w, 1, 700, 600, 10, near.x, near.y); // 65–115px from the nest they're taking
    walkers(w, 1, 900, 700, 10, home.x, home.y);
    applyCommand(w, flag(0, 'attack', rival));
    runTicks(w, THINK);
    expect(w.pings[0].yes).toBe(0);
    expect(sentTo(w, 1, rival)).toBe(0);
    expect(sentTo(w, 1, near) + sentTo(w, 1, home)).toBe(20);
  });

  it('an Attack takes fewer dots than a Help', () => {
    // spare dots enough for `minJoin`, not for `minSend`
    for (const [k, yes] of [['attack', true], ['help', false]] as const) {
      const { w, bot } = allies(7);
      (bot as unknown as { p: object }).p = { ...bot.p, reserve: 0 };
      const rival = nest(w, 2, 1100, 300, { spawnAcc: -1e9 });
      applyCommand(w, flag(0, k, k === 'attack' ? rival : w.nests[1]));
      runTicks(w, THINK);
      expect(w.pings[0].yes, k).toBe(yes ? 1 << 1 : 0);
      expect(w.pings[0].no, k).toBe(yes ? 0 : 1 << 1);
    }
  });

  it('waits for dots coming home rather than say no, then says yes', () => {
    const { w, home, theirs } = allies(2);
    walkers(w, 1, home.x + 90, home.y + 40, 18, home.x, home.y);
    applyCommand(w, flag(0, 'help', theirs));
    runTicks(w, THINK);
    // short now: no answer yet, and still in the running
    expect(w.pings[0].yes | w.pings[0].no).toBe(0);
    expect(w.bots[0].flags.answered).toEqual([]);
    runTicks(w, FLAG_BOT.defer * TICK_HZ);
    expect(w.pings[0].yes).toBe(1 << 1);
    expect(sentTo(w, 1, theirs)).toBeGreaterThanOrEqual(FLAG_BOT.minSend);
  });

  it('says no once the wait is up', () => {
    const { w, home, theirs } = allies(2);
    // coming home, but too slowly to help: they stop short
    const slow = walkers(w, 1, home.x + 90, home.y + 40, 18, home.x, home.y);
    applyCommand(w, flag(0, 'help', theirs));
    runTicks(w, (FLAG_BOT.defer + 2) * TICK_HZ, { each: (x) => void slow.forEach((s) => ((x.x[s] = home.x + 90), (x.y[s] = home.y + 40))) });
    expect(w.pings[0].no).toBe(1 << 1);
  });
});

/**
 * Bot `b`'s thinks over `secs` seconds, calling only the flag step, with
 * flags expiring between: the ticks at which it sent each flag.
 */
function flagsOver(w: World, bots: Bot[], secs: number): { tick: number; p: number; k: number; nest: number }[] {
  const out: { tick: number; p: number; k: number; nest: number }[] = [];
  const start = w.tick;
  for (let tick = start; tick < start + secs * TICK_HZ; tick += 24) {
    w.tick = tick;
    w.grid.build(w);
    updatePings(w);
    for (const b of bots) {
      const seq = w.pingSeq;
      const t = assess(b, w);
      sendFlags(b, w, t, t.used.size);
      if (w.pingSeq !== seq) {
        const g = w.pings[w.pings.length - 1];
        out.push({ tick, p: g.p, k: g.k, nest: g.nest });
      }
      expect(botFlagsOnTeam(w, 0)).toBeLessThanOrEqual(FLAG_BOT.teamCap);
    }
  }
  return out;
}

/** Bot faction f holds a nest at (x, 600) with no dots, and 20 of faction 2's dots stand on it. */
function besieged(w: World, f: number, x: number): Nest {
  const n = nest(w, f, x, 600, { spawnAcc: -1e9 });
  dots(w, 2, x - 25, 580, 20);
  return n;
}

describe('bots flag for help (#403)', () => {
  /** Player 0 with dots at (1500, 300); bots 1.. on its team; enemy 2 elsewhere. */
  function team(bots: number[]): { w: World; list: Bot[] } {
    const w = arena(4, 2400, 1200);
    w.factions[0].human = true;
    for (const f of [2, ...bots]) w.factions[f].active = true;
    w.setTeam(2, 1);
    for (const f of bots) w.setTeam(f, 0);
    nest(w, 0, 1500, 300, { spawnAcc: -1e9 });
    nest(w, 2, 2300, 1100, { spawnAcc: -1e9 });
    dots(w, 0, 1480, 300, 10);
    const list = bots.map((f) => new Bot(f, { difficulty: 2, personality: 'turtler' }, 5));
    w.bots.push(...list);
    w.tick = 100;
    return { w, list };
  }

  it('asks for help on a nest it cannot hold, and stays under the rate limit', () => {
    const { w, list } = team([1]);
    const n = besieged(w, 1, 900);
    const sent = flagsOver(w, list, 180);
    expect(sent[0]).toEqual({ tick: 100, p: 1, k: K('help'), nest: n.id });
    // the same nest: once per FLAG_BOT.repeat at most
    for (let k = 1; k < sent.length; k++) expect(sent[k].tick - sent[k - 1].tick).toBeGreaterThanOrEqual(FLAG_BOT.repeat * TICK_HZ);
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.length).toBeLessThanOrEqual(1 + 180 / FLAG_BOT.repeat);
  });

  it('two nests in trouble: one flag per cooldown, one live flag at a time', () => {
    const { w, list } = team([1]);
    besieged(w, 1, 900);
    besieged(w, 1, 1300);
    const sent = flagsOver(w, list, 120);
    expect(new Set(sent.map((s) => s.nest)).size).toBe(2);
    for (let k = 1; k < sent.length; k++) expect(sent[k].tick - sent[k - 1].tick).toBeGreaterThanOrEqual(FLAG_BOT.cooldown * TICK_HZ);
  });

  it('caps live flags per team when many bots are in trouble', () => {
    const { w, list } = team([1, 3, 4, 5]);
    list.forEach((b, i) => besieged(w, b.faction, 300 + i * 450));
    const sent = flagsOver(w, list, 60);
    // the cap is checked on every send inside flagsOver; and it did bind
    expect(sent.filter((s) => s.tick === 100)).toHaveLength(FLAG_BOT.teamCap);
  });

  it('stays quiet with no ally to see it', () => {
    const { w, list } = team([1]);
    w.setTeam(0, 3);
    besieged(w, 1, 900);
    expect(flagsOver(w, list, 60)).toEqual([]);
  });

  it('flags Attack on a rival nest when it launches a big attack', () => {
    const { w } = allies(40);
    const rival = nest(w, 2, 900, 300, { spawnAcc: -1e9 });
    let k = -1;
    runTicks(w, 20 * TICK_HZ, { each: (x) => void (x.pings.some((g) => g.p === 1) && (k = x.pings.find((g) => g.p === 1)!.k)) });
    expect(k).toBe(K('attack'));
    expect(w.bots[0].flags.flagged).toContain(rival.id);
  });

  it('bots flag each other in a 2v2, under the limits', () => {
    const setup = botMatch(11, 4);
    setup.players.forEach((p, i) => (p.team = i < 2 ? 0 : 1));
    const w = createWorld(setup);
    const last = new Map<number, number>();
    const seen = new Set<number>();
    let flags = 0, answers = 0;
    runTicks(w, 6 * 60 * TICK_HZ, {
      each: (x) => {
        for (const g of x.pings) {
          if (g.yes | g.no) answers += seen.has(-g.id) ? 0 : (seen.add(-g.id), 1);
          if (seen.has(g.id) || g.k === 0) continue;
          seen.add(g.id);
          flags++;
          const prev = last.get(g.p);
          if (prev !== undefined) expect(x.tick - prev).toBeGreaterThanOrEqual(FLAG_BOT.cooldown * TICK_HZ);
          last.set(g.p, x.tick);
        }
        for (const team of [0, 1]) expect(botFlagsOnTeam(x, team)).toBeLessThanOrEqual(FLAG_BOT.teamCap);
        for (let f = 0; f < 4; f++) expect(x.pings.filter((g) => g.p === f && g.k !== 0).length).toBeLessThanOrEqual(1);
      },
    });
    expect(flags).toBeGreaterThan(0);
    expect(answers).toBeGreaterThan(0);
  });
});

describe('one teammate answers (#403)', () => {
  /** Bot 1 flags Help on its nest; bots 3 (near) and 4 (far) are its allies, faction 2 the enemy. */
  function trio(nearDots: number): { w: World; flagged: Nest; near: Nest; far: Nest } {
    const w = arena(5, 2400, 1200);
    for (const f of [2, 3, 4]) w.factions[f].active = true;
    w.setTeam(0, 2);
    w.setTeam(2, 1);
    for (const f of [3, 4]) w.setTeam(f, 0);
    w.setTeam(1, 0);
    const flagged = nest(w, 1, 600, 600, { spawnAcc: -1e9 });
    const near = nest(w, 3, 1000, 600, { spawnAcc: -1e9 });
    const far = nest(w, 4, 1700, 600, { spawnAcc: -1e9 });
    nest(w, 2, 2300, 100, { spawnAcc: -1e9 });
    dots(w, 3, 980, 560, nearDots);
    dots(w, 4, 1680, 560, 30);
    dots(w, 2, 590, 640, 6);
    w.bots.push(new Bot(3, { difficulty: 3, personality: 'expander' }, 1), new Bot(4, { difficulty: 3, personality: 'expander' }, 2));
    applyCommand(w, flag(1, 'help', flagged));
    return { w, flagged, near, far };
  }

  it('a help flag gets one responder: the closer bot', () => {
    const { w, flagged } = trio(30);
    expect(responders(w, w.pings[0])).toEqual([3, 4]);
    runTicks(w, THINK * 2);
    const g = w.pings[0];
    expect(g.yes).toBe(1 << 3);
    expect(g.no).toBe(0);
    expect(sentTo(w, 3, flagged)).toBeGreaterThan(0);
    expect(sentTo(w, 4, flagged)).toBe(0);
  });

  it('when the closer one says no, the next steps in', () => {
    const { w, flagged } = trio(FLAG_BOT.minSend - 2);
    runTicks(w, THINK * 2);
    const g = w.pings[0];
    expect(g.no).toBe(1 << 3);
    expect(g.yes).toBe(1 << 4);
    expect(sentTo(w, 4, flagged)).toBeGreaterThan(0);
  });
});

describe('a human answers a flag (#439)', () => {
  /** `allies`, with a human (3) on team 0 too, beside the flagger (0) and the bot (1). */
  function withMate(mine: number) {
    const a = allies(mine);
    a.w.factions[3].active = true;
    a.w.factions[3].human = true;
    a.w.setTeam(3, 0);
    return a;
  }

  it("a bot stands down once a human said yes", () => {
    const { w, bot, theirs } = withMate(30);
    applyCommand(w, flag(0, 'help', theirs));
    expect(applyCommand(w, { t: 'ack', p: 3, id: w.pings[0].id, ok: true })).toBeNull();
    runTicks(w, THINK);
    expect(w.pings[0]).toMatchObject({ yes: 1 << 3, no: 0 });
    expect(sentTo(w, 1, theirs)).toBe(0);
    expect(bot.flags.answered).toContain(w.pings[0].id);
  });

  it("still comes when the fight there is big", () => {
    const { w, theirs } = withMate(60);
    dots(w, 2, theirs.x + 20, theirs.y - 40, FLAG_BOT.more + 4);
    applyCommand(w, flag(0, 'help', theirs));
    applyCommand(w, { t: 'ack', p: 3, id: w.pings[0].id, ok: true });
    runTicks(w, THINK);
    expect(w.pings[0].yes & (1 << 1)).toBe(1 << 1);
  });

  it("a human's no leaves it to the bot", () => {
    const { w, theirs } = withMate(30);
    applyCommand(w, flag(0, 'help', theirs));
    applyCommand(w, { t: 'ack', p: 3, id: w.pings[0].id, ok: false });
    runTicks(w, THINK);
    expect(w.pings[0].yes).toBe(1 << 1);
    expect(sentTo(w, 1, theirs)).toBeGreaterThanOrEqual(FLAG_BOT.minSend);
  });
});

describe('bots heed Danger flags (#451)', () => {
  /** The bot of `allies` with `count` dots at home, and two free nests: one near home, one farther. */
  function targets(count: number): { w: World; near: Nest; far: Nest } {
    const { w } = allies(count);
    const near = nest(w, -1, 500, 300, { spawnAcc: -1e9 });
    const far = nest(w, -1, 950, 1050, { spawnAcc: -1e9 });
    return { w, near, far };
  }

  it('without a flag it takes the nearer nest', () => {
    const { w, near, far } = targets(20);
    runTicks(w, THINK);
    expect(sentTo(w, 1, near)).toBeGreaterThan(0);
    expect(sentTo(w, 1, far)).toBe(0);
  });

  it("avoids a target by an ally's Danger flag, and says nothing", () => {
    const { w, near, far } = targets(20);
    applyCommand(w, flag(0, 'danger', near));
    runTicks(w, THINK);
    expect(sentTo(w, 1, near)).toBe(0);
    expect(sentTo(w, 1, far)).toBeGreaterThan(0);
    expect(w.pings[0]).toMatchObject({ yes: 0, no: 0 });
  });

  it('goes anyway when its dots clearly outnumber what is there', () => {
    const { w, near } = targets(60);
    applyCommand(w, flag(0, 'danger', near));
    runTicks(w, THINK);
    expect(sentTo(w, 1, near)).toBeGreaterThan(0);
  });

  it("ignores an enemy's Danger flag", () => {
    const { w, near } = targets(20);
    applyCommand(w, flag(2, 'danger', near));
    runTicks(w, THINK);
    expect(sentTo(w, 1, near)).toBeGreaterThan(0);
  });

  it('weighs a target lower when the way there from its nearest nest passes the flag', () => {
    const { w, bot } = allies(0);
    const far = nest(w, -1, 1500, 600, { spawnAcc: -1e9 });
    const side = nest(w, -1, 500, 1100, { spawnAcc: -1e9 });
    applyCommand(w, { t: 'ping', p: 0, k: K('danger'), x: 1000, y: 650, nest: -1, unit: 0 });
    w.grid.build(w);
    const t = assess(bot, w);
    heedDanger(bot, w, t);
    expect(t.danger).toHaveLength(1);
    expect(dangerWeigh(t, far, 5)).toEqual([FLAG_BOT.avoid, 0]);
    expect(dangerWeigh(t, side, 5)).toEqual([1, 0]);
    // enough dots: as good as ever, but the enemies there (at least `dangerMin`) count toward the attack
    expect(dangerWeigh(t, far, 100)).toEqual([1, FLAG_BOT.dangerMin]);
    // from a nest of its own past the flag, the way to `far` is clear
    nest(w, 1, 1500, 300, { spawnAcc: -1e9 });
    const t2 = assess(bot, w);
    heedDanger(bot, w, t2);
    expect(dangerWeigh(t2, far, 5)).toEqual([1, 0]);
  });

  it('a busy bot misses a Danger flag', () => {
    const { w, bot, home } = allies(20);
    for (let i = 0; i < w.n; i++) if (w.owner[i] === 1) w.engaged[i] = 1;
    applyCommand(w, flag(0, 'danger', home));
    w.grid.build(w);
    const t = assess(bot, w);
    heedDanger(bot, w, t);
    expect(t.danger).toEqual([]);
    expect(t.guarded).toBe(0);
  });

  it('keeps a guard at its nest an ally flagged as Danger', () => {
    const { w, home } = allies(0);
    dots(w, 1, 880, 600, 24);
    applyCommand(w, flag(0, 'danger', home));
    runTicks(w, THINK);
    expect(sentTo(w, 1, home)).toBeGreaterThanOrEqual(FLAG_BOT.guard);
    expect(w.pings[0]).toMatchObject({ yes: 0, no: 0 });
  });

  it('guards the nest nearest the flag first', () => {
    const { w, bot, home } = allies(0);
    // `home` is at the edge of the flag's reach; `front`, by it, holds the dots
    const front = nest(w, 1, 760, 600, { spawnAcc: -1e9 });
    dots(w, 1, front.x - 20, front.y - 10, 12);
    applyCommand(w, { t: 'ping', p: 0, k: K('danger'), x: 800, y: 600, nest: -1, unit: 0 });
    w.grid.build(w);
    const t = assess(bot, w);
    heedDanger(bot, w, t);
    expect(t.guarded).toBe(FLAG_BOT.guard);
    expect(sentTo(w, 1, home)).toBe(0);
  });

  it('adds no guard at a nest already under attack', () => {
    const { w, bot, home } = allies(0);
    dots(w, 1, 880, 600, 24);
    dots(w, 2, home.x + 10, home.y, 3);
    applyCommand(w, flag(0, 'danger', home));
    w.grid.build(w);
    const t = assess(bot, w);
    heedDanger(bot, w, t);
    expect(t.danger).toHaveLength(1);
    expect(t.guarded).toBe(0);
  });

  it('keeps no guard without the flag', () => {
    const { w, home } = allies(0);
    dots(w, 1, 880, 600, 24);
    runTicks(w, THINK);
    expect(sentTo(w, 1, home)).toBe(0);
  });
});

describe('the ack command (#403)', () => {
  function three(): World {
    const w = arena(1, 1200, 800);
    w.factions[2].active = true;
    w.setTeam(1, 0);
    w.setTeam(2, 1);
    for (const f of [0, 1, 2]) nest(w, f, 100 + f * 400, 760, { spawnAcc: -1e9 });
    return w;
  }
  const ack = (p: number, id: number, ok: boolean): Command => ({ t: 'ack', p, id, ok });

  it('an ally answers, once (#439); the flagger and enemies cannot', () => {
    const w = three();
    applyCommand(w, { t: 'ping', p: 0, k: K('help'), x: 100, y: 100, nest: -1, unit: 0 });
    const id = w.pings[0].id;
    expect(applyCommand(w, ack(1, id, false))).toBeNull();
    expect(w.pings[0]).toMatchObject({ yes: 0, no: 2 });
    // no second answer, either way: one per player per flag
    expect(applyCommand(w, ack(1, id, true))).toBe('target');
    expect(applyCommand(w, ack(1, id, false))).toBe('target');
    expect(w.pings[0]).toMatchObject({ yes: 0, no: 2 });
    expect(applyCommand(w, ack(0, id, true))).toBe('target');
    expect(applyCommand(w, ack(2, id, true))).toBe('target');
    expect(applyCommand(w, ack(1, id + 1, true))).toBe('target');
  });

  it('only a flag that asks takes an answer: not a plain ping, an emote or a Danger (#439)', () => {
    const w = three();
    applyCommand(w, { t: 'ping', p: 0, k: 0, x: 100, y: 100, nest: -1, unit: 0 });
    applyCommand(w, { t: 'ping', p: 0, k: PING_KINDS.length, x: 100, y: 100, nest: -1, unit: 0 });
    applyCommand(w, { t: 'ping', p: 0, k: K('danger'), x: 100, y: 100, nest: -1, unit: 0 });
    expect(w.pings).toHaveLength(3);
    for (const g of w.pings) expect(applyCommand(w, ack(1, g.id, true))).toBe('target');
  });

  it("a player who is out can't answer, so can't steer a bot (#406, #439)", () => {
    const w = three();
    applyCommand(w, { t: 'ping', p: 0, k: K('help'), x: 100, y: 100, nest: -1, unit: 0 });
    w.factions[1].eliminated = true;
    expect(applyCommand(w, ack(1, w.pings[0].id, true))).toBe('invalid');
    expect(w.pings[0].yes).toBe(0);
  });

  it('the answer goes with the flag (#439)', () => {
    const w = three();
    applyCommand(w, { t: 'ping', p: 0, k: K('help'), x: 100, y: 100, nest: -1, unit: 0 });
    const id = w.pings[0].id;
    expect(applyCommand(w, ack(1, id, true))).toBeNull();
    w.tick = w.pings[0].until;
    updatePings(w);
    expect(w.pings).toEqual([]);
    expect(applyCommand(w, ack(1, id, true))).toBe('target');
    // a new flag takes a new answer
    applyCommand(w, { t: 'ping', p: 0, k: K('help'), x: 100, y: 100, nest: -1, unit: 0 });
    expect(applyCommand(w, ack(1, w.pings[0].id, true))).toBeNull();
  });

  it('is sanitized', () => {
    const w = three();
    expect(sanitizeCommand(w, { t: 'ack', p: 1, id: 3, ok: true })).toEqual({ t: 'ack', p: 1, id: 3, ok: true });
    expect(sanitizeCommand(w, { t: 'ack', p: 1, id: 0, ok: true })).toBeNull();
    expect(sanitizeCommand(w, { t: 'ack', p: 1, id: 2.5, ok: true })).toBeNull();
    expect(sanitizeCommand(w, { t: 'ack', p: 1, id: 3, ok: 1 })).toBeNull();
    expect(sanitizeCommand(w, { t: 'ack', p: NEUTRAL, id: 3, ok: true })).toBeNull();
  });

  it("a bot's flag memory survives a snapshot", () => {
    const { w, theirs } = allies(30);
    applyCommand(w, flag(0, 'help', theirs));
    runTicks(w, THINK);
    const before = w.bots[0].flags;
    expect(before.answered.length).toBe(1);
    // arena worlds have no MatchSetup, so copy the bot state through export/import directly
    const b = new Bot(1, w.bots[0].cfg, 9);
    b.importState(JSON.parse(JSON.stringify(w.bots[0].exportState())));
    expect(b.flags).toEqual(before);
    expect(b.flags).not.toBe(before);
  });
});
