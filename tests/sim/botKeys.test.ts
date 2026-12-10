import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/sim/ai/bot';
import { assess } from '../../src/sim/ai/bot/assess';
import { KEY_PLAN } from '../../src/sim/ai/bot/config';
import { contestKeys, holdKeys, keyPush, keyUrgency } from '../../src/sim/ai/bot/domination';
import { Kind } from '../../src/sim/constants';
import type { Command } from '../../src/sim/commands';
import { worldHash } from '../../src/sim/hash';
import { keyScoring, keyTarget } from '../../src/sim/modes/keys';
import { createWorld } from '../../src/sim/setup';
import { applyMode } from '../../src/game/matchSetup';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, nest, runTicks } from '../helpers';

// Bots hold, retake and contest Domination's key nests (#401).

function dots(w: World, f: number, n: number, x: number, y: number) {
  for (let i = 0; i < n; i++) spawnUnit(w, f, Kind.Dot, x + (i % 6) * 7 - 18, y + Math.floor(i / 6) * 7 - 18, x, y, 40);
}

/** Faction `f`'s dots ordered onto a point within `r`. */
function orderedAt(w: World, f: number, x: number, y: number, r = 30): number {
  let k = 0;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === f && (w.ox[i] - x) ** 2 + (w.oy[i] - y) ** 2 <= r * r) k++;
  return k;
}

/**
 * Faction 0's home at (200, 300) with 40 idle dots, and key nest 1 at
 * (`kx`, 300) held by `keyOwner`; the key nests are open. No nest spawns.
 */
function field(keyOwner: number, kx = 900): World {
  const w = arena(5, 1400, 600);
  nest(w, 0, 200, 300, { spawnAcc: -1e9 });
  nest(w, keyOwner, kx, 300, { spawnAcc: -1e9 });
  nest(w, 1, 1250, 300, { spawnAcc: -1e9 });
  w.keys = [1];
  w.keySealUntil = 0;
  w.tick = 4000;
  dots(w, 0, 40, 200, 300);
  return w;
}

/** Run one think's key-nest steps for `bot` and return the moves it issued. */
function plan(w: World, bot: Bot): Extract<Command, { t: 'move' }>[] {
  const moves: Extract<Command, { t: 'move' }>[] = [];
  const issue = bot.issue.bind(bot);
  bot.issue = (ww, c) => {
    if (c.t === 'move') moves.push(c);
    issue(ww, c);
  };
  w.grid.build(w);
  const t = assess(bot, w);
  holdKeys(bot, w, t);
  contestKeys(bot, w, t);
  return moves;
}

describe('key-nest plan (#401)', () => {
  it('holds a key nest it owns with a garrison, bigger when enemies gather near it', () => {
    const quiet = field(0, 500);
    plan(quiet, new Bot(0, { difficulty: 3, personality: 'expander' }, 1));
    const calm = orderedAt(quiet, 0, 500, 300);
    expect(calm).toBeGreaterThanOrEqual(8);

    const threatened = field(0, 500);
    dots(threatened, 1, 12, 700, 300); // 200 px out: near, not yet on it
    plan(threatened, new Bot(0, { difficulty: 3, personality: 'expander' }, 1));
    expect(orderedAt(threatened, 0, 500, 300)).toBeGreaterThan(calm + 4);

    // Without the plan nobody is kept there.
    const old = field(0, 500);
    plan(old, new Bot(0, { difficulty: 3, personality: 'expander', keyPlan: false }, 1));
    expect(orderedAt(old, 0, 500, 300)).toBe(0);
  });

  it('keeps no garrison while the key nests are sealed, or outside Domination', () => {
    const sealed = field(0, 500);
    sealed.keySealUntil = sealed.tick + 100;
    expect(plan(sealed, new Bot(0, { difficulty: 3, personality: 'turtler' }, 1))).toEqual([]);
    const skirmish = field(0, 500);
    skirmish.keys = [];
    expect(plan(skirmish, new Bot(0, { difficulty: 3, personality: 'turtler' }, 1))).toEqual([]);
  });

  it('urgency grows with an enemy scoring on key nests, and holds while we contest it', () => {
    const w = field(1);
    dots(w, 1, 4, 900, 300);
    expect(keyScoring(w, 1)).toBe(true);
    const low = keyUrgency(w, 0, { floor: 0.4, take: 0.3 });
    w.keyScore[1] = Math.round(keyTarget(w) * 0.8);
    const high = keyUrgency(w, 0, { floor: 0.4, take: 0.3 });
    expect(low).toBeCloseTo(0.4);
    expect(high).toBeCloseTo(0.88);
    expect(keyUrgency(w, 1, { floor: 0.4, take: 0.3 })).toBe(0); // nobody else scores
    // Our dots on it stop its score, but the urgency stays until it changes hands.
    dots(w, 0, 6, 900, 300);
    runTicks(w, 2);
    expect(w.nests[1].contested).toBe(true);
    expect(keyScoring(w, 1)).toBe(false);
    expect(keyUrgency(w, 0, { floor: 0.4, take: 0.3 })).toBeCloseTo(0.88);
  });

  it('retakes a key nest an enemy scores on before going for easier nests', () => {
    const play = (keyPlan?: false) => {
      const w = field(1);
      dots(w, 1, 6, 900, 300);
      // Empty nests near home: what a bot without the plan takes first.
      for (const [x, y] of [[380, 150], [380, 450], [420, 300]]) nest(w, -1, x, y, { control: 0, controller: -1 });
      // Since groups pack into the nests they take (#481), the easy nests fall fast enough that a
      // bot without the plan still beats a race from 0.49; from 0.6 it loses it.
      w.keyScore[1] = Math.round(keyTarget(w) * 0.6);
      w.bots.push(new Bot(0, { difficulty: 3, personality: 'expander', keyPlan }, 1));
      runTicks(w, 60 * 30, { each: (ww) => ww.nests[1].owner === 0 && ww.nests[1].control >= 1 });
      return w;
    };
    const w = play();
    expect(w.over).toBe(false);
    expect(w.nests[1].owner).toBe(0);
    const old = play(false);
    expect(old.over && old.winnerTeam).toBe(1);
  });

  it('contests a key nest it cannot take when the enemy nears the win, and holds off when it is far', () => {
    const near = field(1);
    dots(near, 1, 50, 900, 300); // more than it can beat
    near.keyScore[1] = Math.round(keyTarget(near) * 0.85);
    plan(near, new Bot(0, { difficulty: 3, personality: 'expander' }, 1));
    expect(orderedAt(near, 0, 900, 300)).toBeGreaterThan(20);

    const far = field(1);
    dots(far, 1, 50, 900, 300);
    far.keyScore[1] = 0;
    plan(far, new Bot(0, { difficulty: 3, personality: 'expander' }, 1));
    expect(orderedAt(far, 0, 900, 300)).toBe(0);
  });

  it('allied bots strike the same key nest and keep no garrison, or spread out with KEY_PLAN.split', () => {
    const play = () => {
      const w = arena(5, 1400, 900);
      w.factions[2].active = true;
      w.setTeam(2, 0);
      nest(w, 0, 200, 250, { spawnAcc: -1e9 });
      nest(w, 2, 200, 650, { spawnAcc: -1e9 });
      nest(w, 1, 900, 250, { spawnAcc: -1e9 });
      nest(w, 1, 900, 650, { spawnAcc: -1e9 });
      nest(w, 0, 450, 450, { spawnAcc: -1e9 });
      w.keys = [2, 3, 4];
      w.keySealUntil = 0;
      w.tick = 4000;
      dots(w, 0, 40, 200, 250);
      dots(w, 2, 40, 200, 650);
      dots(w, 1, 4, 900, 250);
      dots(w, 1, 4, 900, 650);
      w.keyScore[1] = Math.round(keyTarget(w) * 0.6);
      const a = new Bot(0, { difficulty: 3, personality: 'expander' }, 1);
      const b = new Bot(2, { difficulty: 3, personality: 'expander' }, 1);
      w.bots.push(a, b);
      return [...plan(w, a), ...plan(w, b)].map((c) => c.nest);
    };
    const together = play();
    expect(together.length).toBe(2);
    expect(new Set(together).size).toBe(1);
    expect(together).not.toContain(4); // the key nest faction 0 holds gets no garrison
    KEY_PLAN.split = true;
    try {
      expect(new Set(play())).toEqual(new Set([2, 3]));
    } finally {
      KEY_PLAN.split = false;
    }
  });

  it('marks the key nest to contest for the attack, and weighs it more as the enemy nears the win', () => {
    const w = field(1);
    dots(w, 1, 50, 900, 300);
    const bot = new Bot(0, { difficulty: 3, personality: 'expander' }, 1);
    w.grid.build(w);
    const t = assess(bot, w);
    contestKeys(bot, w, t);
    expect(t.keyFocus).toBe(1);
    const low = keyPush(bot, t, 1, 1.5);
    t.keyUrgency = 1;
    const high = keyPush(bot, t, 1, 1.5);
    expect(high[0]).toBeGreaterThan(low[0]);
    expect(high[1]).toBeLessThan(low[1]);
    expect(keyPush(new Bot(0, { difficulty: 4, personality: 'expander' }, 1), t, 1, 1.5)).toEqual([1, 1.5]); // Beginner: no plan
  });

  it('a Domination bot match plays out the same twice', () => {
    const play = () => {
      const w = createWorld(applyMode({ seed: 41, size: 'small', players: [0, 1, 2, 3].map((f) => ({ faction: f, team: f % 2, human: false, bot: { difficulty: 3, personality: 'rusher' as const } })) }, 'domination'));
      runTicks(w, 150 * 30);
      return worldHash(w);
    };
    expect(play()).toBe(play());
  });
});
