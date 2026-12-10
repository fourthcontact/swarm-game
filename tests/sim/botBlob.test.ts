import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/sim/ai/bot';
import { assess } from '../../src/sim/ai/bot/assess';
import { blobScene, checkPush, punish } from '../../src/sim/ai/bot/blob';
import { BLOB_BOT, BLOB_MASS, OPENING } from '../../src/sim/ai/bot/config';
import { applyCommand, type Command } from '../../src/sim/commands';
import { Kind, TICK_HZ } from '../../src/sim/constants';
import { worldHash } from '../../src/sim/hash';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { decodeSnap, fullHash, restoreWorld, serializeWorld } from '../../src/sim/snapshot';
import { spawnUnit, type Nest, type World } from '../../src/sim/world';
import { arena, botMatch, nest, runTicks } from '../helpers';

// The blob plan (#487): a bot that gathers, pushes with the mass, answers a
// wave with its army and pulls back from a push that meets the enemy army.

/** `count` idle dots of f in a grid at (x, y). */
function dots(w: World, f: number, x: number, y: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const ux = x + (i % 10) * 9, uy = y + Math.floor(i / 10) * 9;
    spawnUnit(w, f, Kind.Dot, ux, uy, ux, uy, 10);
  }
}

/** A Hard bot thinks every 24 ticks, so 30 ticks hold one think. */
const THINK = 30;

/**
 * Bot 1 (Hard expander, the blob plan at `mass`) holds `home` with `mine`
 * dots; faction 0 (no orders) holds `theirs`, 600 px away, with 6 dots on it.
 * Past the opening, nests don't spawn. The bot's orders are logged.
 */
function field(mass: number, mine: number): { w: World; bot: Bot; home: Nest; theirs: Nest; log: Command[] } {
  const w = arena(5, 2400, 2000);
  w.tick = OPENING.ticks + 1;
  const home = nest(w, 1, 400, 600, { spawnAcc: -1e9, capital: true });
  const theirs = nest(w, 0, 1000, 600, { spawnAcc: -1e9, capital: true });
  dots(w, 1, 360, 540, mine);
  dots(w, 0, 990, 590, 6);
  const bot = new Bot(1, { difficulty: 2, personality: 'expander', blob: mass }, 9);
  const log: Command[] = [];
  bot.issue = (w2, c) => {
    log.push(c);
    applyCommand(w2, c);
  };
  w.bots.push(bot);
  w.grid.build(w);
  return { w, bot, home, theirs, log };
}

const movesOnto = (log: Command[], n: Nest) => log.filter((c): c is Extract<Command, { t: 'move' }> => c.t === 'move' && c.nest === n.id);
const biggest = (log: Command[], n: Nest) => Math.max(0, ...movesOnto(log, n).map((c) => c.units.length));
/** p's dots whose order point is within r of (x, y) */
const orderedNear = (w: World, p: number, x: number, y: number, r: number) => {
  let k = 0;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === p && (w.ox[i] - x) ** 2 + (w.oy[i] - y) ** 2 <= r * r) k++;
  return k;
};

describe('the blob plan (#487)', () => {
  it('pushes a rival it outweighs with most of the army in one order', () => {
    const blob = field(1, 120);
    runTicks(blob.w, THINK);
    // The home reserve stays (expander: 18%); the rest goes as one group.
    expect(biggest(blob.log, blob.theirs)).toBeGreaterThanOrEqual(90);
    expect(movesOnto(blob.log, blob.theirs)).toHaveLength(1);
    // Without the plan, a group sized to the 6 defenders goes.
    const plain = field(0, 120);
    runTicks(plain.w, THINK);
    const size = biggest(plain.log, plain.theirs);
    expect(size).toBeGreaterThan(0);
    expect(size).toBeLessThan(50);
    // Domination (a match with key nests): off unless switched on.
    for (const on of [false, true]) {
      BLOB_BOT.domination = on;
      try {
        const dom = field(1, 120);
        dom.w.keys = [dom.home.id];
        runTicks(dom.w, THINK);
        if (on) expect(biggest(dom.log, dom.theirs)).toBeGreaterThanOrEqual(90);
        else expect(biggest(dom.log, dom.theirs)).toBeLessThan(50);
      } finally {
        BLOB_BOT.domination = false;
      }
    }
  });

  it("doesn't dive a rival's nest while its army outweighs ours", () => {
    for (const mass of [0, 1]) {
      const f = field(mass, 120);
      // The enemy army stands off its nest: the nest itself still looks weakly held.
      dots(f.w, 0, 1200, 300, 150);
      f.w.grid.build(f.w);
      runTicks(f.w, THINK);
      if (mass) expect(movesOnto(f.log, f.theirs)).toEqual([]);
      else expect(movesOnto(f.log, f.theirs).length).toBeGreaterThan(0);
    }
  });

  it('waits for a big army before pushing a rival off its border', () => {
    // One nest's supply cap is small: count the whole `gather` here.
    const cap = BLOB_BOT.gatherCap;
    BLOB_BOT.gatherCap = 100;
    try {
      // Their army is too big to count as a straggler to finish, too small to stop a push.
      const f = field(1, 60);
      dots(f.w, 0, 1800, 1700, 30);
      runTicks(f.w, THINK);
      expect(movesOnto(f.log, f.theirs)).toEqual([]);
      const big = field(1, BLOB_BOT.gather);
      dots(big.w, 0, 1800, 1700, 30);
      runTicks(big.w, THINK);
      expect(movesOnto(big.log, big.theirs)).toHaveLength(1);
    } finally {
      BLOB_BOT.gatherCap = cap;
    }
  });

  it('a wave on its ground draws dots from the whole army, not only those within reach', () => {
    for (const mass of [0, 1]) {
      const f = field(mass, 60);
      // A rear nest 900 px from the army, with a wave of 20 on it.
      const rear = nest(f.w, 1, 400, 1500, { spawnAcc: -1e9 });
      dots(f.w, 0, 380, 1450, 20);
      f.w.grid.build(f.w);
      runTicks(f.w, THINK);
      const answer = orderedNear(f.w, 1, rear.x, rear.y, rear.r + BLOB_BOT.waveNear);
      if (mass) expect(answer).toBeGreaterThanOrEqual(Math.ceil(20 * BLOB_BOT.defend + 4));
      else expect(answer).toBe(0);
    }
  });

  it('pulls a push back to the front when the enemy army arrives, and Surges a push on contact', () => {
    const f = field(1, 0);
    // 40 of ours ordered onto their nest, standing at it.
    dots(f.w, 1, 960, 560, 40);
    for (let i = 0; i < f.w.n; i++) if (f.w.owner[i] === 1) (f.w.ox[i] = f.theirs.x), (f.w.oy[i] = f.theirs.y);
    f.w.factions[1].energy = 100;
    f.w.grid.build(f.w);
    const think = () => {
      const t = assess(f.bot, f.w);
      blobScene(f.bot, f.w, t);
      checkPush(f.bot, f.w, t);
    };
    f.bot.blob!.goal = f.theirs.id;
    f.bot.blob!.from = 40;
    f.bot.blob!.def = 6;
    // Fighting the garrison: no pull-back, and a Surge on the line.
    for (let i = 0; i < f.w.n; i++) if (f.w.owner[i] === 1) f.w.engaged[i] = 1;
    think();
    expect(f.log.map((c) => c.t)).toEqual(['surge']);
    expect(f.bot.blob!.goal).toBe(f.theirs.id);
    think();
    expect(f.log.map((c) => c.t)).toEqual(['surge']); // once per push
    // Their army arrives: back to the front nest, and no new push for a while.
    dots(f.w, 0, 1050, 700, 80);
    f.w.grid.build(f.w);
    think();
    const back = f.log.at(-1)!;
    expect(back.t === 'move' && back.nest === f.home.id && back.units.length === 40).toBe(true);
    expect(f.bot.blob!.goal).toBe(-1);
    expect(f.bot.blob!.until).toBe(f.w.tick + BLOB_BOT.regroup);
  });

  it('answers one wave seen from two nests once, and leaves a push and a staged attack alone', () => {
    const f = field(1, 0);
    // Two rear nests 220 px apart, a wave of 20 between them, 60 spare dots far off.
    nest(f.w, 1, 300, 1500, { spawnAcc: -1e9 });
    nest(f.w, 1, 520, 1500, { spawnAcc: -1e9 });
    dots(f.w, 0, 370, 1480, 20);
    dots(f.w, 1, 200, 900, 60);
    // 30 more pushing their nest, and 30 staged at a mouth: both nearer the wave than the spare dots.
    dots(f.w, 1, 360, 1200, 30);
    for (let i = 0; i < f.w.n; i++) if (f.w.owner[i] === 1 && f.w.y[i] >= 1200 && f.w.y[i] < 1300) (f.w.ox[i] = f.theirs.x), (f.w.oy[i] = f.theirs.y);
    const pushed = new Set<number>();
    for (let i = 0; i < f.w.n; i++) if (f.w.owner[i] === 1 && f.w.ox[i] === f.theirs.x) pushed.add(f.w.uid[i]);
    dots(f.w, 1, 600, 1300, 30);
    const staged: number[] = [];
    for (let i = 0; i < f.w.n; i++) if (f.w.owner[i] === 1 && f.w.y[i] >= 1300 && f.w.y[i] < 1400) staged.push(f.w.uid[i]);
    f.bot.staged = [{ uids: staged, size: 30, target: f.theirs.id, x: 600, y: 1300, until: f.w.tick + 900 }];
    f.bot.blob!.goal = f.theirs.id;
    f.w.grid.build(f.w);
    const t = assess(f.bot, f.w);
    blobScene(f.bot, f.w, t);
    punish(f.bot, f.w, t);
    const sent = f.log.flatMap((c) => (c.t === 'move' ? c.units : []));
    expect(sent.length).toBe(Math.ceil(20 * BLOB_BOT.defend + 4));
    expect(sent.filter((u) => pushed.has(u) || staged.includes(u))).toEqual([]);
    // The staged push is still the plan's push.
    checkPush(f.bot, f.w, t);
    expect(f.bot.blob!.goal).toBe(f.theirs.id);
  });

  it("leaves our key nests' garrisons in place (Domination)", () => {
    const f = field(1, 0);
    const rear = nest(f.w, 1, 400, 1500, { spawnAcc: -1e9 });
    dots(f.w, 0, 380, 1450, 20);
    // The only spare dots sit on a key nest of ours.
    const key = nest(f.w, 1, 1400, 1500, { spawnAcc: -1e9 });
    dots(f.w, 1, 1360, 1487, 30);
    f.w.keys = [key.id];
    f.w.grid.build(f.w);
    const t = assess(f.bot, f.w);
    blobScene(f.bot, f.w, t);
    punish(f.bot, f.w, t);
    expect(f.log).toEqual([]);
    // Not a key nest: the same dots answer the wave, sent to the nest it's on.
    f.w.keys = [];
    punish(f.bot, f.w, t);
    const sent = f.log.at(-1)!;
    expect(sent.t === 'move' && sent.nest === rear.id && sent.units.length === Math.ceil(20 * BLOB_BOT.defend + 4)).toBe(true);
  });

  it('Beginner, gentle and passive bots never play it; a plain bot keeps its snapshot as it was', () => {
    const was = [...BLOB_MASS];
    BLOB_MASS.fill(1);
    try {
      expect(new Bot(0, { difficulty: 4, personality: 'rusher' }, 1).mass).toBe(0);
      expect(new Bot(0, { difficulty: 4, personality: 'rusher', blob: 1 }, 1).blob).toBeNull();
      expect(new Bot(0, { difficulty: 2, personality: 'rusher', passive: true }, 1).mass).toBe(0);
      expect(new Bot(0, { difficulty: 2, personality: 'rusher' }, 1).mass).toBe(1);
    } finally {
      BLOB_MASS.splice(0, BLOB_MASS.length, ...was);
    }
    const plain = new Bot(0, { difficulty: 2, personality: 'rusher', blob: 0 }, 1);
    expect(plain.blob).toBeNull();
    expect('blob' in plain.exportState()).toBe(false);
  });

  it('is deterministic, and a restored world plays on exactly like the original', () => {
    const setup = (): MatchSetup => {
      const s = botMatch(31);
      return { ...s, players: s.players.map((p) => ({ ...p, bot: { ...p.bot!, blob: 1 } })) };
    };
    const a = createWorld(setup()), b = createWorld(setup());
    runTicks(a, 150 * TICK_HZ);
    runTicks(b, 150 * TICK_HZ);
    expect(worldHash(a)).toBe(worldHash(b));
    expect(a.bots.every((bot) => bot.blob)).toBe(true);
    const copy = restoreWorld(setup(), decodeSnap(serializeWorld(a)));
    expect(fullHash(copy)).toBe(fullHash(a));
    runTicks(a, 60 * TICK_HZ);
    runTicks(copy, 60 * TICK_HZ);
    expect(fullHash(copy)).toBe(fullHash(a));
  });
});
