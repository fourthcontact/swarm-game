import { describe, expect, it } from 'vitest';
import { replayLog } from '../../src/game/replay/replay';
import { analyzeBundle, buildBundle, recordTurns } from '../../src/net/lockstep/desync';
import { NetSession } from '../../src/net/lockstep/session';
import { hostSequencer, LoopbackHub, Router, MATCH_KINDS } from '../../src/net/transport/transport';
import { limitsOf } from '../../src/sim/sanitize';
import { seatHasBot } from '../../src/sim/seats';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { fullHash } from '../../src/sim/snapshot';
import { DT } from '../../src/sim/constants';
import { play } from '../rig';
import '../../src/sim/playtestLoad';

/**
 * Turn histories are a window, not the whole match (#316): long matches
 * keep a few minutes of turns, and handoff, rejoin, resume saves and desync
 * reports still work past it. A short window here stands in for an hour.
 */

const KEEP = 300; // 10 s of turns

describe('turn histories after a long match (#316)', () => {
  it('the sequencer and every session hold a window of turns; the record (log, ctrlLog) stays whole', () => {
    const { matches, run } = play({ keepTurns: KEEP });
    run(60_000);
    const seq = matches.get('H')!.seq!;
    const turns = seq.closedTurns();
    expect(turns.turns.length).toBeGreaterThanOrEqual(KEEP);
    expect(turns.turns.length).toBeLessThan(2 * KEEP);
    expect(turns.first + turns.turns.length - 1).toBe(seq.closed);
    for (const m of matches.values()) {
      const s = m.session;
      const h = s.closedTurns();
      expect(h.turns.length).toBeLessThan(2 * KEEP + 10);
      expect(h.first).toBeGreaterThan(1);
      // the record from tick 1 replays to this world
      expect(s.logFrom).toBe(1);
      const w = replayLog(s.setup, s.log, s.ctrlLog, s.world.tick);
      expect(fullHash(w)).toBe(fullHash(s.world));
    }
  });

  it('ungraceful handoff: a seat that went to its bot before the window stays the bot under the rebuilt sequencer', () => {
    const { matches, run, quit, kill } = play({ guests: ['A', 'B', 'C'], bot: false, botSecs: 30, keepTurns: KEEP });
    run(5000);
    const seatC = matches.get('C')!.session.localSeat;
    quit('C');
    run(40_000); // C's seat is away, then the bot's
    const a = matches.get('A')!;
    expect(seatHasBot(a.session.world, seatC)).toBe(true);
    const wentBot = a.session.ctrlLog.find((e) => e.ctrl.k === 'seat' && e.ctrl.seat === seatC && e.ctrl.state === 'bot')!.tick;
    // the turn that said so is long out of every window; not much longer, or the others knock C's bot out first
    // (they do by 81 s since four starts moved to the corners, #456)
    run(20_000);
    expect(a.session.closedTurns().first).toBeGreaterThan(wentBot);
    kill('H');
    run(15_000);
    expect(a.runner).toBe(true);
    expect(a.seq!.seatState(seatC)).toBe('bot');
    // nobody told the world otherwise: the bot plays on
    for (const id of ['A', 'B']) expect(seatHasBot(matches.get(id)!.session.world, seatC)).toBe(true);
    expect(a.session.ctrlLog.some((e) => e.tick > wentBot && e.ctrl.k === 'seat' && e.ctrl.seat === seatC)).toBe(false);
    const hb = new Map<number, number>();
    matches.get('B')!.session.onHash = (t, h) => hb.set(t, h);
    const ha = new Map<number, number>();
    a.session.onHash = (t, h) => ha.set(t, h);
    run(5000);
    const common = [...ha.keys()].filter((t) => hb.has(t));
    expect(common.length).toBeGreaterThan(3);
    for (const t of common) expect(ha.get(t)).toBe(hb.get(t));
    // through the takeover (and any fork it caused), each record still replays to its world
    for (const id of ['A', 'B']) {
      const s = matches.get(id)!.session;
      expect(s.logFrom).toBe(1);
      expect(fullHash(replayLog(s.setup, s.log, s.ctrlLog, s.world.tick))).toBe(fullHash(s.world));
    }
  });

  it('a rejoin long after the start gets a snapshot and plays on in step; its record starts after the snapshot', () => {
    const { matches, run, quit, rejoin } = play({ botSecs: 30, keepTurns: KEEP });
    run(45_000);
    quit('A');
    run(2000);
    rejoin('A', 'A2');
    run(5000);
    const a2 = matches.get('A2')!.session;
    const b = matches.get('B')!.session;
    expect(a2.syncing).toBe(false);
    expect(a2.logFrom).toBeGreaterThan(KEEP * 4);
    const ha = new Map<number, number>(), hb = new Map<number, number>();
    a2.onHash = (t, h) => ha.set(t, h);
    b.onHash = (t, h) => hb.set(t, h);
    run(5000);
    const common = [...ha.keys()].filter((t) => hb.has(t));
    expect(common.length).toBeGreaterThan(3);
    for (const t of common) expect(ha.get(t)).toBe(hb.get(t));
    // its desync report can't be replayed from the start; the others' can
    expect(recordTurns(a2.logFrom, a2.world.tick, a2.log, a2.ctrlLog).first).toBe(a2.logFrom);
  });

  it('a rejoin on the end screen, after the turns since the end left the window, reads on from the window', () => {
    const { matches, run, quit, rejoin } = play({ botSecs: 30, keepTurns: KEEP });
    run(5000);
    // the match ends on every page at the same tick: nothing steps after it
    const end = matches.get('H')!.session.world.tick + 30;
    for (const m of matches.values()) m.session.beforeStep = (t, w) => void (t >= end && (w.over = true));
    run(30_000);
    const seq = matches.get('H')!.seq!;
    expect(seq.oldest).toBeGreaterThan(end + 1);
    quit('A');
    run(2000);
    rejoin('A', 'A2');
    run(5000);
    const a2 = matches.get('A2')!.session;
    expect(a2.syncing).toBe(false);
    expect(a2.world.over).toBe(true);
    expect(a2.world.tick).toBe(matches.get('B')!.session.world.tick);
    // it holds the latest turns, with nothing missing behind them
    expect(a2.heldTick).toBeGreaterThan(seq.closed - 10);
    expect(a2.buffered).toBeLessThan(5);
    const h = a2.closedTurns();
    expect(h.first + h.turns.length - 1).toBe(a2.heldTick);
  });

  it('a desync report built from the record replays the whole match, past the window', () => {
    const { matches, run } = play({ keepTurns: KEEP });
    run(40_000);
    const s = matches.get('B')!.session;
    const turns = recordTurns(s.logFrom, s.world.tick, s.log, s.ctrlLog);
    expect(turns.first).toBe(1);
    expect(turns.turns.length).toBe(s.world.tick);
    // the turns it rebuilt match the ones still held
    const held = s.closedTurns();
    for (let t = held.first; t <= s.world.tick; t++) {
      const a = turns.turns[t - 1], b = held.turns[t - held.first];
      expect(a.entries.map((e) => e.cmd)).toEqual(b.entries.map((e) => e.cmd));
      expect(a.ctrl ?? []).toEqual(b.ctrl ?? []);
    }
    const tick = s.hashLog.at(-1)![0];
    const bundle = buildBundle({ setup: s.setup, seat: s.localSeat, host: false, report: { tick, hashes: { [s.localSeat]: s.hashLog.at(-1)![1] }, odd: [], snaps: new Map(), diffs: {} }, reported: { [s.localSeat]: s.hashLog.slice() }, turns });
    const r = analyzeBundle(JSON.parse(JSON.stringify(bundle)));
    expect(r.partial).toBe(false);
    expect(r.findings.map((f) => f.divergedAt)).toEqual([null]);
  });
});

/** Human seat 0 and seat 2, two Normal bots. */
function setup(): MatchSetup {
  return {
    seed: 5,
    size: 'small',
    players: [
      { faction: 0, team: 0, human: true },
      { faction: 2, team: 2, human: true },
      { faction: 1, team: 1, human: false, bot: { difficulty: 1, personality: 'expander' } },
      { faction: 3, team: 3, human: false, bot: { difficulty: 1, personality: 'rusher' } },
    ],
  };
}

describe('saves and disposal (#316)', () => {
  function table() {
    const s = setup();
    const clock = { now: 0 };
    const hub = new LoopbackHub();
    const seq = hostSequencer(hub.link('host'), {
      limits: limitsOf(createWorld(s)),
      seats: [0, 2].map((f) => ({ seat: f, team: f, peer: `p${f}` })),
      clock: () => clock.now,
      opts: { keepTurns: KEEP, awayMs: 1000, botMs: 2000 },
    });
    const t0 = hub.link('p0');
    hub.link('p2'); // seat 2's player never shows: away, then its bot
    const net = new NetSession({ setup: s, seat: 0, transport: t0, host: 'host', clock: () => clock.now, opts: { keepTurns: KEEP } });
    let f = 0;
    const run = (secs: number) => {
      for (const end = f + secs / DT; f < end; f++) {
        clock.now = (f + 1) * DT * 1000 + 1;
        seq.update();
        net.update(DT);
        net.world.fx = [];
        net.world.deaths = [];
      }
    };
    return { s, seq, net, run, t0 };
  }

  it('a save holds a window of turns and the whole record; restored, it knows every seat change', () => {
    const { s, net, run } = table();
    run(60);
    const save = net.saveState();
    expect(save.history.turns.length).toBeLessThan(2 * KEEP);
    expect(save.logFrom).toBe(1);
    expect(save.history.first + save.history.turns.length - 1).toBe(save.tick);
    const back = new NetSession({ setup: s, seat: 0, transport: new LoopbackHub().link('x'), host: 'host', clock: () => 0, opts: { keepTurns: KEEP } });
    back.restore(save);
    expect(fullHash(back.world)).toBe(save.hash);
    expect(back.logFrom).toBe(1);
    const bot = back.closedCtrl().find((e) => e.ctrl.k === 'seat' && e.ctrl.seat === 2 && e.ctrl.state === 'bot');
    expect(bot).toBeDefined();
    expect(bot!.tick).toBeLessThan(save.history.first);
  });

  it('a save from before #316 (every turn, no logFrom) still restores, its record from its first turn', () => {
    const { s, net, run } = table();
    run(5);
    const { logFrom: _drop, ...old } = net.saveState();
    expect(old.history.first).toBe(1);
    const back = new NetSession({ setup: s, seat: 0, transport: new LoopbackHub().link('x'), host: 'host', clock: () => 0, opts: { keepTurns: 50 } });
    back.restore(old);
    expect(back.logFrom).toBe(1);
    // held as a window from now on
    const h = back.closedTurns();
    expect(h.turns.length).toBe(50);
    expect(h.first + h.turns.length - 1).toBe(old.tick);
  });

  it('dispose stops a session hearing its transport, and closing a router view drops it', () => {
    const { net, t0 } = table();
    expect(t0.onMessage).not.toBeNull();
    net.dispose();
    expect(t0.onMessage).toBeNull();
    const hub = new LoopbackHub();
    const router = new Router(hub.link('r'));
    const v = router.view(MATCH_KINDS);
    let heard = 0;
    v.onPeer = () => heard++;
    v.close();
    router.transport.onPeer?.('x', true);
    expect(heard).toBe(0);
  });
});
