// Bots leave home (#456). In a recorded match three Normal
// bots held one nest each all game: a ring against a wild nest's guards held
// one's army, and Shields counted as one dot each against defenders counted by weight.
import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/sim/ai/bot';
import { assess } from '../../src/sim/ai/bot/assess';
import { takeObjective } from '../../src/sim/ai/bot/objectives';
import { gatherSpot } from '../../src/sim/ai/bot/pace';
import { muster, worth } from '../../src/sim/ai/bot/strength';
import { PERSONALITIES } from '../../src/sim/ai/bot/config';
import type { Command } from '../../src/sim/commands';
import { Kind, NEUTRAL } from '../../src/sim/constants';
import '../../src/sim/playtestLoad';
import { ruleset, type Rules } from '../../src/sim/rules';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, nest, runTicks } from '../helpers';

const RUSH = ruleset('rush');
const TACTICAL = ruleset('tactical');
const SLOW: Rules = { ...TACTICAL, pace: true };
const ALL: Rules = { ...SLOW, walls: true, retype: true, convert: true };

const crowd = (w: World, f: number, kind: number, n: number, x: number, y: number, wild = 0) =>
  Array.from({ length: n }, (_, k) => {
    const px = x + (k % 6) * 9, py = y + Math.floor(k / 6) * 9, s = spawnUnit(w, f, kind, px, py, px, py, 10);
    w.wild[s] = wild;
    return s;
  });

/** A bot of faction 0 at home on (300, 400), and a rival far away. */
function field(rules: Rules): { w: World; bot: Bot } {
  const w = arena(9, 1800, 800);
  w.rules = { ...rules };
  nest(w, 0, 300, 400, { spawnAcc: -1e9 });
  nest(w, 1, 1700, 400, { spawnAcc: -1e9 });
  w.factions[0].energy = 100;
  const bot = new Bot(0, { difficulty: 1, personality: 'opportunist' }, 3);
  return { w, bot };
}

describe('bots expand', () => {
  it('Normal bots hold several nests by minute 5, and hardly any is still on one', () => {
    // The settings of the recorded match, on four maps where 5 of these 16 bots had one nest and they
    // averaged 4.7. Fixed, one has none and they average 5.8; over 40 maps, 11% stuck became 3%.
    const held: number[] = [];
    for (const g of [3, 7, 16, 37]) {
      const w = createWorld({
        seed: 5200 + g * 7, size: 'medium', terrain: 'standard', events: 'normal', rules: ALL,
        players: [0, 1, 2, 3].map((i) => ({ faction: i, team: i, human: false, bot: { difficulty: 1, personality: PERSONALITIES[(i + g) % 4] } })),
      });
      while (!w.over && w.tick < 300 * 30) {
        step(w, []);
        w.fx = [];
        w.deaths = [];
      }
      for (let f = 0; f < 4; f++) held.push(w.nests.filter((n) => n.owner === f).length);
    }
    expect(held.reduce((a, b) => a + b, 0) / held.length).toBeGreaterThan(5);
    expect(held.filter((n) => n <= 1).length).toBeLessThanOrEqual(3);
  }, 120_000);

  it("a wild nest's guards next door are no reason to wall, a rival's party or a wild swarm there is", () => {
    const walls = (who: number, wild = 0): number => {
      const { w, bot } = field({ ...TACTICAL, walls: true });
      crowd(w, 0, Kind.Tank, 14, 270, 380);
      crowd(w, who, Kind.Tank, 5, 370, 400, wild);
      w.bots = [bot];
      let drawn = 0;
      const issue = bot.issue.bind(bot);
      bot.issue = (v: World, c: Command) => (c.t === 'wall' && drawn++, issue(v, c));
      runTicks(w, 12 * 30);
      return drawn;
    };
    expect(walls(NEUTRAL)).toBe(0);
    expect(walls(NEUTRAL, 1)).toBeGreaterThan(0);
    expect(walls(1)).toBeGreaterThan(0);
  });

  it('weighs its Shields as it weighs the guards: 12 go for a wild Forge held by 4, in every mode', () => {
    const goes = (rules: Rules): boolean => {
      const { w, bot } = field(rules);
      const n = nest(w, NEUTRAL, 600, 400, { spawnAcc: -1e9 });
      crowd(w, NEUTRAL, Kind.Tank, 4, 590, 395);
      crowd(w, 0, Kind.Tank, 12, 280, 390);
      w.bots = [bot];
      let sent = false;
      const issue = bot.issue.bind(bot);
      bot.issue = (v: World, c: Command) => (c.t === 'move' && c.nest === n.id && (sent = true), issue(v, c));
      runTicks(w, 10 * 30);
      return sent;
    };
    for (const rules of [SLOW, TACTICAL, RUSH]) expect(goes(rules)).toBe(true);
  });

  it('saves up for the nest next door, not a long walk to a weaker one, in every mode', () => {
    const goes = (rules: Rules, dots: number, far: number): number[] => {
      const { w, bot } = field(rules);
      const near = nest(w, NEUTRAL, 450, 400, { spawnAcc: -1e9 }), weak = nest(w, NEUTRAL, far, 400, { spawnAcc: -1e9 });
      crowd(w, NEUTRAL, Kind.Tank, 3, 440, 395);
      crowd(w, NEUTRAL, Kind.Tank, 2, far - 10, 395);
      crowd(w, 0, Kind.Dot, dots, 270, 380);
      w.bots = [bot];
      const sent = new Set<number>();
      const issue = bot.issue.bind(bot);
      bot.issue = (v: World, c: Command) => (c.t === 'move' && [near.id, weak.id].includes(c.nest) && sent.add(c.nest === near.id ? 1 : 2), issue(v, c));
      runTicks(w, 3 * 30);
      return [...sent];
    };
    // 16 Swarmers can't take the near nest (3 Shields) yet, but could take the weak one
    for (const rules of [SLOW, TACTICAL, RUSH]) expect(goes(rules, 16, 900)).toEqual([]);
    // one about as near is still worth taking first
    expect(goes(SLOW, 16, 100)).toEqual([2]);
    // and once it has the dots, it takes the near one
    expect(goes(SLOW, 40, 900)).toContain(1);
  });

  it('a dot is worth its weight, and never less than one', () => {
    for (const [kind, want] of [[Kind.Tank, 3], [Kind.Dot, 1], [Kind.Swift, 1]] as const) {
      const { w, bot } = field(SLOW);
      crowd(w, 0, kind, 8, 280, 390);
      expect(worth(w, assess(bot, w))).toBeCloseTo(want);
    }
  });

  it('a mixed army sends the strength it means to, though its nearest dots are the light ones', () => {
    const { w, bot } = field(SLOW);
    const shields = crowd(w, 0, Kind.Tank, 12, 240, 390), dots = crowd(w, 0, Kind.Dot, 12, 320, 390);
    const t = assess(bot, w);
    // twelve Swarmers come first, then six Shields make up the rest of 30
    const group = muster(w, t, 900, 400, 30, []);
    expect(group.slice(0, 12).sort((a, b) => a - b)).toEqual(dots);
    expect(group.length).toBe(18);
    expect(group.slice(12).every((s) => shields.includes(s) && t.used.has(s))).toBe(true);
    // those picked already count toward it
    expect(muster(w, assess(bot, w), 900, 400, 13, shields.slice(0, 4)).length).toBe(5);
  });

  it('a few Shields worth a dozen Swarmers still gather in the open before a rival', () => {
    const { w } = field(SLOW);
    const group = crowd(w, 0, Kind.Tank, 4, 280, 390);
    expect(gatherSpot(w, group, w.nests[1])).not.toBeNull();
    expect(gatherSpot(w, group.slice(1), w.nests[1])).toBeNull();
  });

  it('sends nobody for a crystal with a full bank', () => {
    const squads = (rules: Rules, energy: number): number => {
      const { w, bot } = field(rules);
      w.crystals.push({ x: 450, y: 400, r: 26, holder: -1 } as World['crystals'][number]);
      crowd(w, 0, Kind.Dot, 30, 280, 390);
      w.factions[0].energy = energy;
      let sent = 0;
      bot.issue = () => void sent++;
      for (let k = 0; k < 20; k++) takeObjective(bot, w, { ...assess(bot, w), hx: 300, hy: 400 });
      return sent;
    };
    expect(squads(SLOW, 100)).toBe(0);
    expect(squads(SLOW, 40)).toBeGreaterThan(0);
    expect(squads(RUSH, 100)).toBe(0);
    expect(squads(RUSH, 40)).toBeGreaterThan(0);
  });
});
