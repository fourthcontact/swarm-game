import { describe, expect, it } from 'vitest';
import { Recorder, recordSession, type Recording } from '../../src/game/replay/recording';
import { replay } from '../../src/game/replay/replay';
import { play } from '../rig';
import '../../src/sim/playtestLoad';

/**
 * Room matches record like skirmishes (#524): any one player's recording
 * holds every seat's orders and the seat changes, and re-runs to its hash.
 * A player who joined from a snapshot has a log that starts part way, and
 * their recording says so.
 */

const CLIENT = { mobile: false, touch: false, w: 1280, h: 800 };
const through = (r: Recording): Recording => JSON.parse(JSON.stringify(r));

describe('room recordings (#524)', () => {
  it('a guest’s recording replays to its hash, with every human’s orders and the room’s names', () => {
    const { matches, run } = play();
    const s = matches.get('A')!.session;
    const rec = new Recorder(s.setup, s.localSeat, CLIENT);
    run(60_000);
    const names = Object.fromEntries(s.setup.players.map((p) => [p.faction, `P${p.faction}`]));
    const r = through(recordSession(rec, s, 'quit', names));
    expect(r.from).toBeUndefined();
    expect(r.human).toBe(s.localSeat);
    expect(r.names).toEqual(names);
    // one player's log has the others' orders too
    const humans = s.setup.players.filter((p) => p.human).map((p) => p.faction);
    expect(humans.length).toBe(3);
    for (const f of humans) expect(r.log.some((c) => c.cmd.p === f)).toBe(true);
    const out = replay(r);
    expect(out.partial).toBe(false);
    expect(out.ok).toBe(true);
  });

  it('a seat that went to its bot is in the recording: it replays with the seat change, and not without', () => {
    const { matches, run, quit } = play({ botSecs: 30 });
    run(5000);
    const seatA = matches.get('A')!.session.localSeat;
    const s = matches.get('B')!.session;
    const rec = new Recorder(s.setup, s.localSeat, CLIENT);
    quit('A');
    run(60_000);
    const r = through(recordSession(rec, s, 'quit'));
    expect(r.ctrl?.some((e) => e.ctrl.k === 'seat' && e.ctrl.seat === seatA && e.ctrl.state === 'bot')).toBe(true);
    expect(replay(r).ok).toBe(true);
    expect(replay({ ...r, ctrl: undefined }).ok).toBe(false);
  });

  it('a rejoin’s recording is marked partial and isn’t re-run', () => {
    const { matches, run, quit, rejoin } = play({ botSecs: 30, keepTurns: 300 });
    run(45_000);
    quit('A');
    run(2000);
    rejoin('A', 'A2');
    run(5000);
    const s = matches.get('A2')!.session;
    const rec = new Recorder(s.setup, s.localSeat, CLIENT);
    run(5000);
    const r = through(recordSession(rec, s, 'quit'));
    expect(r.from).toBe(s.logFrom);
    expect(r.from).toBeGreaterThan(1);
    const out = replay(r);
    expect(out.partial).toBe(true);
    expect(out.ok).toBe(false);
    expect(out.world.tick).toBe(0);
  });
});
