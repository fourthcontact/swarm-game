import { describe, expect, it } from 'vitest';
import { applyCommand, type Command } from '../../src/sim/commands';
import { DT, EVENTS, Kind, TICK_HZ } from '../../src/sim/constants';
import { ECHO, echoOf, echoPick, gleanDeath, initEchoes, spotOf } from '../../src/sim/echoes';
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
import { echoOrder, echoTarget, onSocket } from '../../src/game/view/echo';
import { wipe } from '../rig';

/**
 * Echoes (#443): a player knocked out in play drifts on as a wisp. Parked on
 * a drop spot it votes there (Attune), and dots dying near it bring the next
 * drop sooner (Gleaning).
 */

const NONE: EventParams = { swarm: null, drop: null, colossus: [], regrow: 0 };
/** four drop spots along the top, and a fifth by faction 3's home */
const SPOTS: [number, number][] = [[200, 150], [500, 150], [800, 150], [1100, 150], [1100, 650]];
const echo = (p: number, x: number, y: number): Command => ({ t: 'echo', p, x, y });

/**
 * Factions 0..3, each its own team; 0 and 1 are human, 2 and 3 bots in name
 * (no Bot runs). Everyone holds a nest on the bottom edge but faction 0, who
 * is out: knocked out in play. The clock stands just before drops may be
 * swayed, with a drop due a second after that.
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
  w.events!.nextDrop = ECHO.from + 30;
  return w;
}

/** Run to the tick the drop lands; the new drop's spot index. */
function toDrop(w: World, each?: (w: World) => void): number {
  const ev = w.events!;
  const n = ev.drops.length;
  runTicks(w, ev.nextDrop - w.tick, { each });
  expect(ev.drops.length).toBe(n + 1);
  const d = ev.drops[ev.drops.length - 1];
  return SPOTS.findIndex(([x, y]) => x === d.x && y === d.y);
}

/** Give the events a stream whose next drop is (or isn't) a near-weakest one: spawnDrop draws a spot, then the branch. */
function rollFor(w: World, near: boolean): void {
  for (let s = 1; ; s++) {
    const r = new Rng(s);
    r.int(SPOTS.length);
    if (r.next() < EVENTS.dropNearWeakest === near) return void (w.events!.rng = new Rng(s));
  }
}

/** Park faction p's wisp on spot j at once, as if its player had sent it there. */
function park(w: World, p: number, j: number): void {
  const e = echoOf(w, p)!;
  e.x = e.tx = SPOTS[j][0];
  e.y = e.ty = SPOTS[j][1];
  e.steered = true;
}

/** Humans 4.. out like faction 0, on the given teams. */
function more(w: World, teams: number[]): number[] {
  return teams.map((t, k) => {
    const p = 4 + k;
    w.factions[p].active = w.factions[p].human = w.factions[p].eliminated = true;
    w.setTeam(p, t);
    return p;
  });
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

  it('the wisp rises a moment after its player falls, at the last nest they held', () => {
    const w = arena();
    w.tick = 30 * TICK_HZ - 1;
    // a second passes: the sim notes where faction 1's nest is
    runTicks(w, 2);
    wipe(w, 1);
    const f = w.factions[1];
    f.eliminated = true;
    f.eliminatedTick = w.tick;
    runTicks(w, ECHO.rise - 1);
    expect(echoOf(w, 1)).toBeNull();
    runTicks(w, 1);
    expect(echoOf(w, 1)).toMatchObject({ x: 430, y: 760 });
    // with no nest ever seen, the middle of the map
    expect(echoOf(w, 0)).toMatchObject({ x: 600, y: 400 });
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

  it('Attune: a random-branch drop lands on the spot the wisp is parked on', () => {
    // (spot 0 counts as the last used before any drop, as in spawnDrop)
    for (const j of [1, 2, 4]) {
      const w = arena();
      rollFor(w, false);
      step(w, []);
      park(w, 0, j);
      let attuned = 0;
      expect(toDrop(w, (w) => void (attuned += w.fx.filter((e) => e.type === 'attuned' && e.f === 0).length))).toBe(j);
      expect(attuned).toBe(1);
    }
  });

  it('a wisp its player never steered, one off every spot, or one on the spot just used does not vote', () => {
    const w = arena();
    step(w, []);
    const e = echoOf(w, 0)!;
    park(w, 0, 2);
    e.steered = false;
    expect(spotOf(w, e)).toBe(-1);
    park(w, 0, 2);
    e.x += ECHO.voteRadius + 1;
    expect(spotOf(w, e)).toBe(-1);
    park(w, 0, 2);
    w.events!.dropCount = 2;
    expect(spotOf(w, e)).toBe(-1);
    expect(echoPick(w)).toBe(-1);
    // and the drop then rolls as it would without Echoes
    const off = arena({ echoes: false });
    off.events!.dropCount = w.events!.dropCount;
    expect(toDrop(w)).toBe(toDrop(off));
  });

  it('a near-weakest drop ignores the wisps and lands by the weakest player', () => {
    const w = arena();
    // factions 1 and 2 have dots; 3 has none
    for (const f of [1, 2]) spawnUnit(w, f, Kind.Tank, 100 + f * 330, 700, 100 + f * 330, 700, 4);
    rollFor(w, true);
    step(w, []);
    park(w, 0, 0);
    // faction 3 (no army) is weakest; its home is nearest SPOTS[4]
    expect(toDrop(w)).toBe(4);
  });

  it('one voice per team: teammates stacking add nothing, and teams that disagree leave it to a draw', () => {
    const pick = (spots: number[], teams: number[], seed: number) => {
      const w = arena();
      const ps = [0, ...more(w, teams)];
      w.echoes!.rng = new Rng(seed);
      step(w, []);
      ps.forEach((p, k) => spots[k] >= 0 && park(w, p, spots[k]));
      return echoPick(w);
    };
    // within a team, the spot most of it is on
    for (let s = 1; s < 10; s++) expect(pick([-1, 1, 1, 2], [9, 9, 9], s)).toBe(1);
    // three of team 9 against faction 0 alone: each side gets one voice, so either can win
    const seen = new Set<number>();
    for (let s = 1; s < 40; s++) seen.add(pick([3, 1, 1, 1], [9, 9, 9], s));
    expect([...seen].sort()).toEqual([1, 3]);
    // all on one team: the spot most of them are on
    for (let s = 1; s < 10; s++) expect(pick([3, 1, 1, 2], [0, 0, 0], s)).toBe(1);
  });

  it('no drop is swayed before ECHO.from, or while a side is holding for a win', () => {
    const run = (echoes: boolean, o: { early?: boolean; hold?: boolean }) => {
      const w = arena({ echoes });
      rollFor(w, false);
      if (o.early) w.events!.nextDrop = ECHO.from - 5;
      step(w, []);
      if (echoes) park(w, 0, 3);
      return toDrop(w, (w) => void (o.hold && (w.domTicks[1] = 1)));
    };
    expect(run(true, {})).toBe(3);
    for (const o of [{ early: true }, { hold: true }]) expect(run(true, o)).toBe(run(false, o));
  });

  it('Gleaning: dots dying near a wisp fill the pool, and the pool brings the drop sooner', () => {
    const w = arena();
    step(w, []);
    const st = w.echoes!;
    gleanDeath(w, 600 + ECHO.gleanRadius + 1, 400);
    expect(st.pool).toBe(0);
    gleanDeath(w, 600 + ECHO.gleanRadius - 1, 400);
    expect(st.pool).toBe(ECHO.glean);
    // a real fight beside the wisp
    for (const f of [1, 2]) for (let k = 0; k < 6; k++) spawnUnit(w, f, Kind.Tank, 590 + (f - 1) * 20, 380 + k * 8, 600, 400, 4);
    runTicks(w, 10 * TICK_HZ, { each: (w) => w.unitCount[1] === 0 || w.unitCount[2] === 0 });
    expect(st.pool + st.spent).toBeGreaterThan(ECHO.glean);
  });

  it('the pool moves the drop one tick per tick, at most hasteMax per drop, and never past it', () => {
    const w = arena();
    step(w, []);
    const st = w.echoes!, ev = w.events!;
    ev.nextDrop = w.tick + 1000;
    st.pool = 300;
    runTicks(w, 300);
    expect(ev.nextDrop - w.tick).toBe(1000 - 600);
    expect([st.pool, st.spent]).toEqual([0, 300]);
    // the cap
    st.pool = ECHO.hasteMax;
    st.spent = ECHO.hasteMax - 10;
    const due = ev.nextDrop;
    runTicks(w, 50);
    expect(ev.nextDrop).toBe(due - 10);
    // close to the drop it still lands, once, and the next one starts from nothing spent
    st.pool = ECHO.hasteMax;
    st.spent = ECHO.hasteMax - 1;
    ev.nextDrop = w.tick + 3;
    const n = ev.drops.length;
    runTicks(w, 3);
    expect(ev.drops.length).toBe(n + 1);
    expect(st.spent).toBeLessThanOrEqual(2);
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
    // Up to the first player out: since the blob plan (#487) the idle seat falls before 4 minutes.
    let t = 0;
    for (; t < 4 * 60 * TICK_HZ && !a.factions.some((f) => f.eliminated); t++) {
      step(a, []);
      step(b, []);
      if (t % TICK_HZ === 0) expect(worldHash(b), `tick ${t}`).toBe(worldHash(a));
    }
    expect(t).toBeGreaterThan(2 * 60 * TICK_HZ);
  });

  it('a snapshot taken with a vote standing and the pool mid-spend plays on the same', () => {
    const w = createWorld(setup(true));
    runTicks(w, 30 * TICK_HZ);
    wipe(w, 0);
    w.factions[0].eliminated = true;
    w.tick = ECHO.from - 5;
    w.events!.nextDrop = ECHO.from + 200;
    runTicks(w, 2);
    w.echoes!.pool = 90;
    step(w, [echo(0, ...(w.events!.spec.dropSpots[1] as [number, number]))]);
    runTicks(w, 20);
    const copy = restoreWorld(setup(true), snapshotWorld(w));
    expect(fullHash(copy)).toBe(fullHash(w));
    for (let t = 0; t < 400; t++) {
      step(w, []);
      step(copy, []);
    }
    expect(fullHash(copy)).toBe(fullHash(w));
    expect(w.events!.drops.length).toBeGreaterThan(0);
  });
});

describe('Echoes on the client (#443)', () => {
  it('a click near a drop spot snaps onto it; one elsewhere, or by the spot just used, moves the wisp there', () => {
    const w = arena();
    step(w, []);
    const [x, y] = SPOTS[2];
    expect(onSocket(w, x + 30, y + 20, 40)).toBe(true);
    expect(echoOrder(w, 0, true, x + 30, y + 20, 40)).toEqual({ t: 'echo', p: 0, x, y });
    expect(onSocket(w, 600, 500, 40)).toBe(false);
    expect(echoOrder(w, 0, true, 600, 500, 40)).toEqual({ t: 'echo', p: 0, x: 600, y: 500 });
    w.events!.dropCount = 2;
    expect(echoTarget(w, x + 30, y + 20, 40)).toEqual([x + 30, y + 20]);
  });

  it('no order for a player who is still in, nor once the watching ends', () => {
    const w = arena();
    runTicks(w, 2);
    expect(echoOrder(w, 1, true, 600, 500, 0)).toBeNull();
    expect(echoOrder(w, 0, false, 600, 500, 0)).toBeNull();
  });
});
