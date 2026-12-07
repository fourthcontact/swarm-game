import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/sim/ai/bot';
import { applyCommand, type Command } from '../../src/sim/commands';
import { Kind, TICK_HZ } from '../../src/sim/constants';
import { worldHash } from '../../src/sim/hash';
import { EMOTE_KINDS, KIND_COUNT, PING, PING_KINDS, emoteKind, heard, isEmote, pingWait, pingsFor } from '../../src/sim/pings';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { step } from '../../src/sim/step';
import { spawnUnit, type Nest, type World } from '../../src/sim/world';
import { arena, nest, runTicks } from '../helpers';
import { wipe } from '../rig';

/**
 * Defeated players (#406): a player who is out may still ping their old team
 * and emote to everyone, and nothing they send changes `worldHash` or what a
 * bot decides.
 */

const ping = (p: number, k = 0, x = 100, y = 100, nest = -1, unit = 0): Command => ({ t: 'ping', p, k, x, y, nest, unit });
const HELP = PING_KINDS.indexOf('help');
const CHEER = emoteKind('cheer');

/** Factions 0 and 1 on team 0, faction 2 on team 1; faction 0 is out. Past the opening. */
function teams(): World {
  const w = arena(1, 1200, 800);
  w.factions[2].active = true;
  w.setTeam(1, 0);
  w.setTeam(2, 1);
  for (const f of [1, 2]) nest(w, f, 100 + f * 400, 760, { spawnAcc: -1e9 });
  w.factions[0].eliminated = true;
  return w;
}

describe('defeated players ping and emote (#406)', () => {
  it('a player who is out can ping, and only their old team sees it', () => {
    const w = teams();
    expect(applyCommand(w, ping(0, HELP, 300, 200))).toBeNull();
    expect(w.pings).toHaveLength(1);
    expect(pingsFor(w, 0)).toHaveLength(1);
    expect(pingsFor(w, 1)).toHaveLength(1); // the old team
    expect(pingsFor(w, 2)).toHaveLength(0); // an enemy
    expect(pingsFor(w, -1)).toHaveLength(0);
    runTicks(w, 5);
    expect(w.pings).toHaveLength(1);
  });

  it('can send nothing else: no orders, no answers to flags', () => {
    const w = teams();
    applyCommand(w, ping(1, HELP));
    const s = spawnUnit(w, 0, Kind.Dot, 50, 50, 50, 50, 4);
    expect(applyCommand(w, { t: 'move', p: 0, units: [w.uid[s]], x: 300, y: 300, nest: -1 })).toBe('invalid');
    expect(applyCommand(w, { t: 'ack', p: 0, id: w.pings[0].id, ok: true })).toBe('invalid');
    expect(applyCommand(w, { t: 'resign', p: 0 })).toBe('invalid');
    expect(w.pings[0].yes).toBe(0);
  });

  it('a player who goes out keeps their flags until they expire', () => {
    const w = teams();
    w.factions[0].eliminated = false;
    applyCommand(w, ping(0, HELP));
    w.factions[0].eliminated = true;
    runTicks(w, PING.flagSecs * TICK_HZ - 1);
    expect(w.pings).toHaveLength(1);
    runTicks(w, 1);
    expect(w.pings).toHaveLength(0);
  });

  it('everyone sees an emote, enemies and seatless spectators too', () => {
    const w = teams();
    expect(applyCommand(w, ping(0, CHEER, 400, 300))).toBeNull();
    for (const v of [0, 1, 2, -1]) expect(pingsFor(w, v).map((g) => g.k)).toEqual([CHEER]);
    // a living player's emote too
    runTicks(w, PING.every * TICK_HZ);
    expect(applyCommand(w, ping(2, emoteKind('jeer')))).toBeNull();
    expect(pingsFor(w, 1)).toHaveLength(2);
  });

  it('an emote marks nothing: no nest, no unit, nobody answers it, and it fades sooner', () => {
    const w = teams();
    const n = w.nests[0];
    const s = spawnUnit(w, 2, Kind.Dot, 600, 400, 600, 400, 4);
    applyCommand(w, ping(0, CHEER, 300, 200, n.id, w.uid[s]));
    expect(w.pings[0]).toMatchObject({ x: 300, y: 200, nest: -1, unit: 0 });
    expect(applyCommand(w, { t: 'ack', p: 1, id: w.pings[0].id, ok: true })).toBe('target');
    runTicks(w, PING.emoteSecs * TICK_HZ);
    expect(w.pings).toHaveLength(0);
  });

  it('emotes have their own cap, so they never take down a flag', () => {
    const w = teams();
    applyCommand(w, ping(0, HELP));
    for (let i = 0; i < PING.emotes + 2; i++) {
      runTicks(w, PING.every * TICK_HZ);
      expect(applyCommand(w, ping(0, emoteKind(EMOTE_KINDS[i % EMOTE_KINDS.length])))).toBeNull();
    }
    expect(w.pings.filter((g) => g.k === HELP)).toHaveLength(1);
    expect(w.pings.filter((g) => isEmote(g.k))).toHaveLength(PING.emotes);
  });

  it('the spam limit holds for a player who is out, shared by flags and emotes', () => {
    const w = teams();
    for (let k = 0; k < PING.burst; k++) expect(applyCommand(w, ping(0, k % 2 ? CHEER : 0, 100 + k))).toBeNull();
    expect(applyCommand(w, ping(0, CHEER))).toBe('needless');
    expect(applyCommand(w, ping(0, HELP))).toBe('needless');
    expect(pingWait(w, 0)).toBe(PING.every * TICK_HZ);
    runTicks(w, PING.every * TICK_HZ - 1);
    expect(applyCommand(w, ping(0, CHEER))).toBe('needless');
    runTicks(w, 1);
    expect(applyCommand(w, ping(0, CHEER))).toBeNull();
  });

  it('no pings once the match is over', () => {
    const w = teams();
    w.over = true;
    expect(applyCommand(w, ping(0, CHEER))).toBe('invalid');
  });

  it('kinds past the emotes are refused off the wire', () => {
    const w = teams();
    expect(applyCommand(w, ping(0, KIND_COUNT))).toBe('invalid');
    expect(applyCommand(w, ping(0, KIND_COUNT - 1))).toBeNull();
  });

  it('is in the snapshot and fullHash, not worldHash', () => {
    const w = teams();
    const ref = teams();
    step(w, [ping(0, CHEER, 300, 300), ping(0, HELP, 200, 200)]);
    step(ref, []);
    expect(w.pings).toHaveLength(2);
    expect(worldHash(w)).toBe(worldHash(ref));
    expect(fullHash(w)).not.toBe(fullHash(ref));
  });

  it('restores from a snapshot', () => {
    const setup: MatchSetup = { seed: 5, size: 'small', players: [0, 1].map((f) => ({ faction: f, team: f, human: f === 0, bot: f ? { difficulty: 1, personality: 'rusher' } : undefined })) };
    const w = createWorld(setup);
    runTicks(w, w.opening + 1);
    w.factions[0].eliminated = true;
    step(w, [ping(0, CHEER, 300, 300)]);
    const back = restoreWorld(setup, snapshotWorld(w));
    expect(back.pings).toEqual(w.pings);
    expect(fullHash(back)).toBe(fullHash(w));
  });
});

/** `count` idle dots of f in a grid at (x, y). */
function dots(w: World, f: number, x: number, y: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const ux = x + (i % 6) * 10, uy = y + Math.floor(i / 6) * 10;
    spawnUnit(w, f, Kind.Dot, ux, uy, ux, uy, 10);
  }
}

describe("bots don't hear a player who is out (#406)", () => {
  /** Player 0 and bot 1 on team 0, faction 2 on team 1, as in botFlags.test.ts: 0's nest has 6 of 2's dots on it. */
  function allies(): { w: World; theirs: Nest } {
    const w = arena(3, 2400, 1200);
    w.factions[2].active = true;
    w.setTeam(1, 0);
    w.setTeam(2, 1);
    w.factions[0].human = true;
    nest(w, 1, 500, 600, { spawnAcc: -1e9, capital: true });
    const theirs = nest(w, 0, 1300, 600, { spawnAcc: -1e9 });
    nest(w, 2, 2300, 100, { spawnAcc: -1e9 });
    dots(w, 1, 470, 560, 30);
    dots(w, 2, 1290, 640, 6);
    w.bots.push(new Bot(1, { difficulty: 2, personality: 'expander' }, 9));
    return { w, theirs };
  }
  const helpOn = (n: Nest): Command => ({ t: 'ping', p: 0, k: HELP, x: n.x, y: n.y, nest: n.id, unit: 0 });

  it('a bot answers a living ally’s Help, and ignores the same flag from one who is out', () => {
    const alive = allies();
    applyCommand(alive.w, helpOn(alive.theirs));
    expect(heard(alive.w, alive.w.pings[0])).toBe(true);
    runTicks(alive.w, 30);
    expect(alive.w.pings[0].yes | alive.w.pings[0].no).not.toBe(0);

    const out = allies();
    out.w.factions[0].eliminated = true;
    const ref = allies();
    ref.w.factions[0].eliminated = true;
    applyCommand(out.w, helpOn(out.theirs));
    expect(heard(out.w, out.w.pings[0])).toBe(false);
    runTicks(out.w, 30);
    runTicks(ref.w, 30);
    expect(out.w.pings[0].yes | out.w.pings[0].no).toBe(0);
    expect(worldHash(out.w)).toBe(worldHash(ref.w));
  });

  it('a bot never acts on an emote', () => {
    const { w, theirs } = allies();
    applyCommand(w, { t: 'ping', p: 0, k: CHEER, x: theirs.x, y: theirs.y, nest: -1, unit: 0 });
    expect(heard(w, w.pings[0])).toBe(false);
  });
});

/**
 * The hard limit (#406): a team match where one player is knocked out, then
 * pings and emotes as fast as the limit lets until the end, every kind, on
 * the nests bots fight over. The worldHash trace and the winner match the
 * same seed played without them.
 */
describe('a defeated player changes nothing (#406)', () => {
  const setup: MatchSetup = {
    seed: 11,
    size: 'small',
    players: [
      { faction: 0, team: 0, human: true },
      { faction: 1, team: 0, human: false, bot: { difficulty: 2, personality: 'expander' } },
      { faction: 2, team: 1, human: false, bot: { difficulty: 2, personality: 'rusher' } },
      { faction: 3, team: 1, human: false, bot: { difficulty: 2, personality: 'turtler' } },
    ],
  };
  const LIMIT = 12_000;

  /** Play the match; with `loud`, faction 0 pings every tick once it's out. */
  function play(loud: boolean): { trace: number[]; winner: number; tick: number; sent: number } {
    const w = createWorld(setup);
    const trace: number[] = [];
    const mine = new Set<number>();
    let n = 0;
    runTicks(w, LIMIT, {
      think: (w) => {
        // knocked out just past the opening
        if (w.tick === w.opening + 2 * TICK_HZ) wipe(w, 0);
        if (!loud || !w.factions[0].eliminated) return [];
        n++;
        const target = w.nests[n % w.nests.length];
        // every kind in turn, on a nest (flags sit on it) or by it
        return [ping(0, n % KIND_COUNT, target.x + 10, target.y, n % 3 ? target.id : -1)];
      },
      each: (w) => {
        trace.push(worldHash(w));
        for (const g of w.pings) if (g.p === 0) mine.add(g.id);
      },
    });
    return { trace, winner: w.over ? w.winnerTeam : -1, tick: w.tick, sent: mine.size };
  }

  it('the worldHash trace and the winner match a match without them', () => {
    const quiet = play(false), loud = play(true);
    expect(loud.sent).toBeGreaterThan(50);
    expect(quiet.winner).toBeGreaterThanOrEqual(0);
    expect(loud.tick).toBe(quiet.tick);
    expect(loud.winner).toBe(quiet.winner);
    expect(loud.trace).toEqual(quiet.trace);
  });
});
