import { describe, expect, it } from 'vitest';
import { applyCommand, type Command } from '../../src/sim/commands';
import { DT, EVENTS, Kind, TICK_HZ } from '../../src/sim/constants';
import { ECHO, echoOf, initEchoes, omenVotes } from '../../src/sim/echoes';
import { initEvents } from '../../src/sim/events';
import type { EventParams } from '../../src/sim/mapgen';
import { worldHash } from '../../src/sim/hash';
import { Rng } from '../../src/sim/rng';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { step } from '../../src/sim/step';
import { spawnUnit, type World } from '../../src/sim/world';
import { seatToBot } from '../../src/sim/seats';
import { arena as field, nest, runTicks } from '../helpers';
import { echoOrder, onOmenSpot } from '../../src/game/view/echo';
import { wipe } from '../rig';

/**
 * Echoes (#443): a player knocked out in play drifts on as a wisp and, with
 * the other Echoes, votes on where the next random-branch supply drop lands.
 */

const NONE: EventParams = { swarm: null, drop: null, colossus: [], regrow: 0 };
/** four drop spots along the top, and a fifth by faction 3's home */
const SPOTS: [number, number][] = [[200, 150], [500, 150], [800, 150], [1100, 150], [1100, 650]];
const echo = (p: number, x: number, y: number): Command => ({ t: 'echo', p, x, y });

/**
 * Factions 0..3, each its own team; 0 and 1 are human, 2 and 3 bots in name
 * (no Bot runs). Everyone holds a nest on the bottom edge but faction 0, who
 * is out: knocked out in play. The clock stands just before Omens may open,
 * with a drop due well after that.
 */
function arena(o: { echoes?: boolean } = {}): World {
  const w = field(5, 1200, 800);
  for (const f of [2, 3]) {
    w.factions[f].active = true;
    w.setTeam(f, f);
  }
  w.factions[0].human = w.factions[1].human = true;
  w.factions[2].human = w.factions[3].human = false;
  for (const f of [1, 2, 3]) nest(w, f, 100 + f * 330, 760, { spawnAcc: -1e9 });
  initEvents(w, { params: { ...NONE, drop: { first: 9999, every: 9999 } }, swarmSpawns: [[600, 790]], dropSpots: SPOTS, colossusPaths: [] });
  if (o.echoes !== false) initEchoes(w);
  w.factions[0].eliminated = true;
  w.tick = ECHO.from - 10;
  w.events!.nextDrop = ECHO.from + ECHO.lead + 30;
  return w;
}

/** Run to the tick the drop lands; the new drop's spot index. */
function toDrop(w: World, each?: (w: World) => void): number {
  const ev = w.events!;
  runTicks(w, ev.nextDrop - w.tick, { each });
  const d = ev.drops[ev.drops.length - 1];
  return SPOTS.findIndex(([x, y]) => x === d.x && y === d.y);
}

/** Give the Echoes a stream whose first roll is (or isn't) a near-weakest drop. */
function rollFor(w: World, near: boolean): void {
  for (let s = 1; ; s++) {
    if (new Rng(s).next() < EVENTS.dropNearWeakest === near) return void (w.echoes!.rng = new Rng(s));
  }
}

/** omen fx seen by openOmen */
let omenFx = 0;

/** Run until the Omen opens; its offered spot indices. */
function openOmen(w: World): number[] {
  omenFx = 0;
  runTicks(w, w.events!.nextDrop - ECHO.lead - w.tick, { each: (w) => void (omenFx += w.fx.filter((e) => e.type === 'omen').length) });
  return w.echoes!.omen!.spots;
}

/** Park faction p's wisp on spot j at once, as if its player had sent it there. */
function park(w: World, p: number, j: number): void {
  const e = echoOf(w, p)!;
  e.x = e.tx = SPOTS[j][0];
  e.y = e.ty = SPOTS[j][1];
  e.steered = true;
}

describe('Echoes (#443)', () => {
  it('a human knocked out in play gets an Echo; one who resigned, a bot, or anyone still in does not', () => {
    const w = arena();
    w.factions[1].eliminated = w.factions[1].resigned = true;
    w.factions[2].eliminated = true;
    step(w, []);
    expect(w.echoes!.echoes.map((e) => e.p)).toEqual([0]);
    expect(w.fx.some((e) => e.type === 'echoRise' && e.f === 0)).toBe(true);
    expect(applyCommand(w, echo(0, 300, 300))).toBeNull();
    for (const p of [1, 2, 3]) expect(applyCommand(w, echo(p, 300, 300))).toBe('invalid');
  });

  it('a seat a bot took over after its player dropped gets no Echo (#164)', () => {
    const w = arena();
    seatToBot(w, 0, { difficulty: 0, personality: 'expander' });
    runTicks(w, 5);
    expect(w.echoes!.echoes).toEqual([]);
  });

  it('a wisp its player never steered does not vote, even parked on a spot', () => {
    const w = arena();
    rollFor(w, false);
    const spots = openOmen(w);
    park(w, 0, spots[2]);
    echoOf(w, 0)!.steered = false;
    expect(omenVotes(w)).toEqual([0, 0, 0]);
    expect(toDrop(w)).toBe(spots[0]);
  });

  it('is off unless the room turns it on: no Echo, and the command does nothing', () => {
    const w = arena({ echoes: false });
    step(w, []);
    expect(w.echoes).toBeNull();
    expect(applyCommand(w, echo(0, 300, 300))).toBe('invalid');
  });

  it('a wisp drifts toward where it is sent at its own speed, and stops there', () => {
    const w = arena();
    step(w, []);
    const e = echoOf(w, 0)!;
    expect([e.x, e.y]).toEqual([600, 400]);
    step(w, [echo(0, 600, 100)]);
    expect(e.y).toBeCloseTo(400 - ECHO.speed * DT, 6);
    runTicks(w, 5 * TICK_HZ);
    expect([e.x, e.y]).toEqual([600, 100]);
  });

  it('an Omen offers distinct spots, never the last one used, ECHO.lead before the drop', () => {
    const w = arena();
    rollFor(w, false);
    w.events!.dropCount = 2;
    const spots = openOmen(w);
    expect(spots).toHaveLength(ECHO.spots);
    expect(new Set(spots).size).toBe(ECHO.spots);
    expect(spots).not.toContain(2);
    expect(omenFx).toBe(ECHO.spots);
    expect(w.events!.nextDrop - w.tick).toBe(ECHO.lead);
  });

  it('the drop lands on the spot the Echoes vote for, whatever spot comes first', () => {
    for (const choice of [0, 1, 2]) {
      const w = arena();
      rollFor(w, false);
      const spots = openOmen(w);
      park(w, 0, spots[choice]);
      expect(omenVotes(w)).toEqual(spots.map((_, i) => (i === choice ? 1 : 0)));
      expect(toDrop(w)).toBe(spots[choice]);
      expect(w.echoes!.omen).toBeNull();
    }
  });

  it('with no vote, the first spot offered; a wisp off every spot does not vote', () => {
    const w = arena();
    rollFor(w, false);
    const spots = openOmen(w);
    const e = echoOf(w, 0)!;
    e.x = e.tx = SPOTS[spots[1]][0] + ECHO.voteRadius + 5;
    e.y = e.ty = SPOTS[spots[1]][1];
    expect(omenVotes(w)).toEqual([0, 0, 0]);
    expect(toDrop(w)).toBe(spots[0]);
  });

  it('one shared vote: the most Echoes win, ties go to the first offered, and stacking adds nothing', () => {
    const out = (wisps: number[]) => {
      const w = arena();
      // two more humans, out like faction 0
      for (const p of [4, 5]) {
        w.factions[p].active = w.factions[p].human = w.factions[p].eliminated = true;
        w.setTeam(p, p);
      }
      rollFor(w, false);
      const spots = openOmen(w);
      wisps.forEach((i, k) => park(w, [0, 4, 5][k], spots[i]));
      return [toDrop(w), spots] as const;
    };
    const [two, s] = out([2, 1, 2]);
    expect(two).toBe(s[2]);
    // a tie: one each on the second and third, one off the board
    const [tie, s2] = out([2, 1]);
    expect(tie).toBe(s2[1]);
    // three Echoes on one spot land the drop exactly where one does
    const [one, s3] = out([1]);
    const [three, s4] = out([1, 1, 1]);
    expect(s4).toEqual(s3);
    expect(three).toBe(one);
  });

  it('a near-weakest drop offers nothing, ignores wisps, and lands by the weakest player', () => {
    const w = arena();
    // factions 1 and 2 have dots; 3 has none
    for (const f of [1, 2]) spawnUnit(w, f, Kind.Tank, 100 + f * 330, 700, 100 + f * 330, 700, 4);
    rollFor(w, true);
    expect(openOmen(w)).toEqual([]);
    expect(omenFx).toBe(0);
    park(w, 0, 0);
    // faction 3 (no army) is weakest; its home is nearest SPOTS[4]
    expect(toDrop(w)).toBe(4);
  });

  it('no Omen before minute six, or while a side is holding for a win', () => {
    const early = arena();
    early.events!.nextDrop = ECHO.from - 40;
    rollFor(early, false);
    runTicks(early, early.events!.nextDrop - early.tick + 1);
    expect(early.fx.some((e) => e.type === 'omen')).toBe(false);
    expect(early.echoes!.omen).toBeNull();

    const held = arena();
    rollFor(held, false);
    held.domTicks[1] = 1;
    runTicks(held, held.events!.nextDrop - ECHO.lead - held.tick, { each: (w) => void (w.domTicks[1] = 1) });
    expect(held.echoes!.omen).toBeNull();
  });

  it('a hold that starts after the Omen opened closes it, and the drop rolls as without Echoes', () => {
    const run = (echoes: boolean, hold: boolean) => {
      const w = arena({ echoes });
      if (echoes) rollFor(w, false);
      const spots = echoes ? openOmen(w) : [];
      if (echoes) park(w, 0, spots[2]);
      let closed = 0;
      const at = toDrop(w, (w) => {
        if (hold) w.domTicks[1] = 1;
        closed += w.fx.filter((e) => e.type === 'omenClose').length;
      });
      return { at, closed, omen: w.echoes?.omen ?? null };
    };
    const held = run(true, true);
    expect(held.closed).toBe(1);
    expect(held.omen).toBeNull();
    // the same drop as a match with Echoes off and the same hold
    expect(held.at).toBe(run(false, true).at);
  });
});

describe('Echoes keep the sim deterministic (#443)', () => {
  const setup = (echoes: boolean): MatchSetup => ({
    seed: 77,
    size: 'small',
    events: 'wild',
    ...(echoes ? { echoes: true } : {}),
    players: [
      { faction: 0, team: 0, human: true },
      { faction: 1, team: 1, human: false, bot: { difficulty: 2, personality: 'rusher' } },
      { faction: 2, team: 2, human: false, bot: { difficulty: 2, personality: 'expander' } },
    ],
  });

  it('on, with nobody out, a match hashes exactly as with it off', () => {
    const a = createWorld(setup(false)), b = createWorld(setup(true));
    expect(b.echoes).not.toBeNull();
    for (let t = 0; t < 4 * 60 * TICK_HZ; t++) {
      step(a, []);
      step(b, []);
      if (t % TICK_HZ === 0) expect(worldHash(b), `tick ${t}`).toBe(worldHash(a));
    }
  });

  it('a snapshot taken with an Omen open plays on the same', () => {
    const w = createWorld(setup(true));
    runTicks(w, 30 * TICK_HZ);
    wipe(w, 0);
    w.factions[0].eliminated = true;
    w.tick = ECHO.from - 5;
    w.events!.nextDrop = ECHO.from + ECHO.lead + 5;
    rollFor(w, false);
    runTicks(w, w.events!.nextDrop - ECHO.lead - w.tick + 2);
    expect(w.echoes!.omen!.spots.length).toBeGreaterThan(0);
    step(w, [echo(0, ...(w.events!.spec.dropSpots[w.echoes!.omen!.spots[1]] as [number, number]))]);
    const copy = restoreWorld(setup(true), snapshotWorld(w));
    expect(fullHash(copy)).toBe(fullHash(w));
    for (let t = 0; t < ECHO.lead + 60; t++) {
      step(w, []);
      step(copy, []);
    }
    expect(fullHash(copy)).toBe(fullHash(w));
    expect(w.events!.drops.length).toBeGreaterThan(0);
  });
});

describe('Echoes on the client (#443)', () => {
  it('a click near an Omen spot snaps onto it and counts as on it; one elsewhere moves the wisp there', () => {
    const w = arena();
    rollFor(w, false);
    const [j] = openOmen(w);
    const [x, y] = SPOTS[j];
    expect(onOmenSpot(w, x + 30, y + 20, 40)).toBe(true);
    expect(echoOrder(w, 0, true, x + 30, y + 20, 40)).toEqual({ t: 'echo', p: 0, x, y });
    expect(onOmenSpot(w, 600, 500, 40)).toBe(false);
    expect(echoOrder(w, 0, true, 600, 500, 40)).toEqual({ t: 'echo', p: 0, x: 600, y: 500 });
  });

  it('no order for a player who is still in, nor once the watching ends', () => {
    const w = arena();
    runTicks(w, 2);
    expect(echoOrder(w, 1, true, 600, 500, 0)).toBeNull();
    expect(echoOrder(w, 0, false, 600, 500, 0)).toBeNull();
  });
});
