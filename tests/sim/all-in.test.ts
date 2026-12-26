// The all-in (#534): late in a walled match one bot at a time stakes every dot
// it has, and nothing calls them back to guard or defend. Also the limits on
// how much of a bot's army its wall guards may tie up.
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/sim/commands';
import { Kind, TICK_HZ } from '../../src/sim/constants';
import { BEGINNER, Bot } from '../../src/sim/ai/bot';
import { allInTurn } from '../../src/sim/ai/bot/allIn';
import { ALL_IN, WALL_BOT } from '../../src/sim/ai/bot/config';
import '../../src/sim/playtestLoad';
import { PING_KINDS } from '../../src/sim/pings';
import { ruleset } from '../../src/sim/rules';
import { createWorld } from '../../src/sim/setup';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { step } from '../../src/sim/step';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, botMatch, nest, runTicks } from '../helpers';

const bot = (f: number) => new Bot(f, { difficulty: 2, personality: 'turtler' }, 3);

/** p0 at home on the left with a walled nest; p1's three nests, lightly held, in a row to the right. */
function field(): { w: World; shields: number[]; dots: number[] } {
  const w = arena(9, 2000, 800);
  w.rules.walls = true;
  w.domShare = 2; // nobody wins by nests here
  for (const f of w.factions) f.energy = 100;
  const home = nest(w, 0, 300, 400, { spawnAcc: -1e9 });
  for (const x of [900, 1300, 1700]) nest(w, 1, x, 400, { spawnAcc: -1e9 });
  const shields: number[] = [];
  for (let k = 0; k < 14; k++) shields.push(spawnUnit(w, 0, Kind.Tank, 240 + (k % 7) * 16, 360 + (k > 6 ? 80 : 0), 240 + (k % 7) * 16, 360 + (k > 6 ? 80 : 0), 10));
  const pts: number[] = [];
  for (let k = 0; k <= 16; k++) pts.push(home.x + 62 * Math.cos((k / 16) * 2 * Math.PI), home.y + 62 * Math.sin((k / 16) * 2 * Math.PI));
  expect(applyCommand(w, { t: 'wall', p: 0, units: shields.map((i) => w.uid[i]), pts })).toBeNull();
  runTicks(w, 10 * TICK_HZ);
  const dots: number[] = [];
  for (let k = 0; k < 60; k++) dots.push(spawnUnit(w, 0, Kind.Dot, 200 + (k % 10) * 7, 480 + Math.floor(k / 10) * 7, 235, 500, 40));
  spawnUnit(w, 1, Kind.Dot, 1700, 400, 1700, 400, 10);
  return { w, shields, dots };
}

/** Move the clock to the start of faction f's next turn. */
function toTurn(w: World, f: number): void {
  for (let slot = Math.ceil(ALL_IN.from / ALL_IN.every); ; slot++) {
    w.tick = slot * ALL_IN.every * TICK_HZ;
    if (allInTurn(w) === f) return;
  }
}

describe('the all-in', () => {
  it('gives each stretch of the late match to one side still in, and only as it starts', () => {
    const { w } = field();
    w.tick = 60 * TICK_HZ;
    expect(allInTurn(w)).toBe(-1);
    const seen = new Set<number>();
    for (let k = 0; k < 40; k++) {
      w.tick = (Math.ceil(ALL_IN.from / ALL_IN.every) + k) * ALL_IN.every * TICK_HZ;
      seen.add(allInTurn(w));
      w.tick += ALL_IN.start * TICK_HZ;
      expect(allInTurn(w)).toBe(-1);
    }
    expect([...seen].sort()).toEqual([0, 1]);
  });

  it('sends every dot, wall Shields too, and goes on from nest to nest', () => {
    const { w, shields, dots } = field();
    expect(shields.some((s) => w.wallHold[s])).toBe(true);
    const b = bot(0);
    w.bots = [b];
    toTurn(w, 0);
    runTicks(w, TICK_HZ, { each: () => !!b.allIn });
    expect(b.allIn!.size).toBe(shields.length + dots.length);
    expect(shields.every((s) => !w.wallHold[s])).toBe(true);
    runTicks(w, 150 * TICK_HZ);
    // p1 is out, so the match is won
    expect(w.nests.filter((n) => n.owner === 1)).toEqual([]);
    expect(w.winnerTeam).toBe(0);
  });

  it('no dot of it is called home when its own nest is attacked', () => {
    const { w } = field();
    const b = bot(0);
    w.bots = [b];
    toTurn(w, 0);
    runTicks(w, 40 * TICK_HZ, { each: () => !!b.allIn && !b.allIn.muster });
    const out = new Set(b.allIn!.uids);
    for (let k = 0; k < 20; k++) spawnUnit(w, 1, Kind.Dot, 300, 340 + k * 5, 300, 400, 20);
    const issue = b.issue.bind(b);
    b.issue = (w, c) => {
      if ('units' in c && c.t !== 'surge' && c.t !== 'nova' && c.t !== 'fortify' && c.units.some((u) => out.has(u))) expect(c.t === 'move' && c.x > 500).toBe(true);
      issue(w, c);
    };
    runTicks(w, 10 * TICK_HZ, { each: () => !b.allIn });
  });

  it("an ally's Attack flag turns none of it aside", () => {
    const { w } = field();
    w.factions[2].active = true;
    w.factions[2].human = true;
    w.setTeam(2, 0);
    nest(w, 2, 300, 700, { spawnAcc: -1e9 });
    // near the way to its target, but held too well to be one
    const other = nest(w, 1, 800, 700, { spawnAcc: -1e9 });
    for (let k = 0; k < 20; k++) spawnUnit(w, 1, Kind.Dot, 780 + (k % 5) * 8, 690 + Math.floor(k / 5) * 8, 800, 700, 20);
    const b = new Bot(0, { difficulty: 3, personality: 'rusher' }, 3);
    w.bots = [b];
    toTurn(w, 0);
    runTicks(w, 60 * TICK_HZ, { each: () => !!b.allIn && !b.allIn.muster });
    const slots = b.allIn!.uids.map((u) => w.uidToSlot.get(u)!);
    expect(b.allIn!.target).not.toBe(other.id);
    runTicks(w, 3 * TICK_HZ);
    expect(applyCommand(w, { t: 'ping', p: 2, k: PING_KINDS.indexOf('attack'), x: other.x, y: other.y, nest: other.id, unit: 0 })).toBeNull();
    runTicks(w, TICK_HZ);
    expect(b.allIn).not.toBeNull();
    // orders spread a little round the nest
    expect(slots.filter((s) => Math.hypot(w.ox[s] - other.x, w.oy[s] - other.y) < 150)).toEqual([]);
  });

  it('one bot at a time, and none without walls or with a gentle bot', () => {
    const { w } = field();
    for (let k = 0; k < 60; k++) spawnUnit(w, 1, Kind.Dot, 1700 + (k % 10) * 6, 420 + Math.floor(k / 10) * 6, 1700, 430, 40);
    const a = bot(0), c = bot(1);
    w.bots = [a, c];
    toTurn(w, 1);
    a.allIn = { uids: Array.from({ length: w.n }, (_, i) => i).filter((i) => w.owner[i] === 0).map((i) => w.uid[i]), size: 74, target: 1, muster: w.tick + 600, x: 300, y: 400, until: 0 };
    runTicks(w, 2 * TICK_HZ);
    expect(c.allIn).toBeNull();
    const plain = field().w;
    plain.rules.walls = false;
    const p = bot(0);
    plain.bots = [p];
    toTurn(plain, 0);
    runTicks(plain, ALL_IN.start * TICK_HZ, { each: () => void expect(p.allIn).toBeNull() });
    const soft = field().w;
    const g = new Bot(0, { difficulty: BEGINNER, personality: 'turtler' }, 3);
    expect(g.d.gentle).toBeTruthy();
    soft.bots = [g];
    toTurn(soft, 0);
    runTicks(soft, ALL_IN.start * TICK_HZ, { each: () => void expect(g.allIn).toBeNull() });
  });

  it('survives a snapshot: a restored match plays on bit for bit', () => {
    const setup = { ...botMatch(8205), rules: { ...ruleset('tactical'), startPick: false, walls: true } };
    const w = createWorld(setup);
    w.domShare = 2;
    runTicks(w, 300 * TICK_HZ);
    w.tick = ALL_IN.from * TICK_HZ;
    runTicks(w, 200 * TICK_HZ, { each: (w) => w.bots.some((b) => b.allIn && !b.allIn.muster) });
    expect(w.bots.some((b) => b.allIn)).toBe(true);
    const r = restoreWorld(setup, snapshotWorld(w));
    for (let k = 0; k < 20 * TICK_HZ; k++) (step(w, []), step(r, []));
    expect(fullHash(r)).toBe(fullHash(w));
  }, 120_000);
});

describe('wall guards', () => {
  const guards = (w: World) => (w.guards?.length ?? 0) / 5;

  it('are a small share of the army, however many enemies are at the wall', () => {
    const { w } = field();
    for (let k = 0; k < 40; k++) spawnUnit(w, 1, Kind.Tank, 420 + (k % 5) * 14, 330 + Math.floor(k / 5) * 14, 420 + (k % 5) * 14, 330 + Math.floor(k / 5) * 14, 10);
    w.bots = [bot(0)];
    let most = 0;
    runTicks(w, 4 * TICK_HZ, { each: (w) => void (most = Math.max(most, guards(w))) });
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(Math.max(WALL_BOT.guardFloor, Math.floor(75 * WALL_BOT.guardShare)));
  });

  it('are not posted against a neighbour minding its own wall', () => {
    const { w } = field();
    const s: number[] = [];
    for (let k = 0; k < 6; k++) s.push(spawnUnit(w, 1, Kind.Tank, 470, 325 + k * 30, 470, 325 + k * 30, 10));
    expect(applyCommand(w, { t: 'wall', p: 1, units: s.map((i) => w.uid[i]), pts: [470, 325, 470, 475] })).toBeNull();
    runTicks(w, 8 * TICK_HZ);
    expect(s.filter((i) => w.wallHold[i]).length).toBeGreaterThan(3);
    for (const i of s) if (!w.wallHold[i]) (w.hp[i] = 0), (w.alive[i] = 0);
    for (const L of w.walls!) L.hit.fill(-1e6);
    w.bots = [bot(0)];
    runTicks(w, 2 * TICK_HZ, { each: (w) => void expect(guards(w)).toBe(0) });
  });
});
