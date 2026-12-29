import { describe, expect, it } from 'vitest';
import { type HostGo, type StartInfo } from '../../../src/net/lobby';
import { MAX_SEATS, PROTOCOL_VERSION } from '../../../src/net/wire/protocol';
import { encodeMsg } from '../../../src/net/wire/codec';
import { type Transport } from '../../../src/net/transport/transport';
import { DT } from '../../../src/sim/constants';
import { play, room, wipe } from '../../rig';
import { fullHash } from '../../../src/sim/snapshot';
import '../../../src/sim/playtestLoad';

describe('lobby to match (#162)', () => {

  it('everyone gets the same match, plays it, and ends on the same world', () => {
    const { matches, run } = play();
    const desyncs: number[] = [];
    matches.get('H')!.events.onDesync = (t) => desyncs.push(t);
    run(60_000);
    const ticks = [...matches.values()].map((m) => m.session.world.tick);
    expect(Math.min(...ticks)).toBeGreaterThan(55 / DT);
    expect(desyncs).toEqual([]);
    // compare at the tick everyone has reached
    const t = Math.min(...ticks);
    const logs = [...matches.values()].map((m) => JSON.stringify(m.session.log.filter((e) => e.tick <= t)));
    expect(new Set(logs).size).toBe(1);
    for (const m of matches.values()) expect(m.session.issued).toBeGreaterThan(5);
    run(2000); // and the hashes really are compared: nobody flagged one
    expect(desyncs).toEqual([]);
  });

  it('only the host pauses the match; a guest’s pause is ignored', () => {
    const { matches, run } = play();
    run(2000);
    matches.get('A')!.session.setPaused(true);
    run(1000);
    expect([...matches.values()].some((m) => m.session.paused)).toBe(false);
    const pauses: boolean[] = [];
    matches.get('B')!.events.onPause = (p) => pauses.push(p);
    matches.get('H')!.session.setPaused(true);
    run(1000);
    expect([...matches.values()].every((m) => m.session.paused)).toBe(true);
    const t = matches.get('B')!.session.world.tick;
    matches.get('A')!.session.setPaused(false); // not theirs to resume either
    run(5000);
    expect(matches.get('B')!.session.world.tick).toBe(t);
    matches.get('H')!.session.setPaused(false);
    run(5000);
    expect(matches.get('B')!.session.world.tick).toBeGreaterThan(t);
    expect(pauses).toEqual([true, false]);
  });

  it('a guest who drops mid-match goes away, then a bot takes the seat', () => {
    const { matches, run, leave, gs } = play();
    const seen: [number, string][] = [];
    matches.get('A')!.events.onSeat = (seat, state) => seen.push([seat, state]);
    run(2000);
    leave('B');
    matches.delete('B');
    run(65_000);
    expect(seen).toEqual([[gs[1].lobby.mySeat, 'away'], [gs[1].lobby.mySeat, 'bot']]);
  });

  it('a guest’s link that drops mid-match and comes back: the match goes on, and everyone ends on the same world', () => {
    const { matches, run, drop, reconnect } = play();
    const desyncs: number[] = [];
    matches.get('H')!.events.onDesync = (t) => desyncs.push(t);
    const stalls: boolean[] = [];
    const leaders: number[] = [];
    matches.get('A')!.events.onStall = (on) => stalls.push(on);
    for (const m of matches.values()) m.events.onLeader = (seat) => leaders.push(seat);
    const seats: [number, string][] = [];
    matches.get('B')!.events.onSeat = (seat, state) => seats.push([seat, state]);
    run(5000);
    drop('A', 'H');
    run(12_000); // everything either way is lost meanwhile: turns, acks, orders
    const behind = matches.get('A')!.session.world.tick;
    expect(matches.get('H')!.session.world.tick - behind).toBeGreaterThan(10 / DT);
    reconnect('A', 'H');
    run(20_000);
    // A waited for the host, on its own: the others still heard it, so nobody took over
    expect(stalls).toEqual([true, false]);
    expect(leaders).toEqual([]);
    const seatA = matches.get('A')!.session.localSeat;
    expect(seats).toEqual([[seatA, 'away'], [seatA, 'human']]);
    // A caught up and plays on, in step with everyone
    const ticks = [...matches.values()].map((m) => m.session.world.tick);
    expect(Math.max(...ticks) - Math.min(...ticks)).toBeLessThan(1 / DT);
    const t = Math.min(...ticks);
    const logs = [...matches.values()].map((m) => JSON.stringify(m.session.log.filter((e) => e.tick <= t)));
    expect(new Set(logs).size).toBe(1);
    run(2000);
    expect(desyncs).toEqual([]);
  });

  it('a guest cut off from the host on its own doesn’t take over; when the host really goes, the players pick a new one (#166)', () => {
    const { matches, run, drop, giveUp, leave } = play();
    const leaders = new Map<string, number[]>();
    for (const [id, m] of matches) m.events.onLeader = (seat) => leaders.set(id, [...(leaders.get(id) ?? []), seat]);
    run(2000);
    drop('A', 'H');
    run(3000);
    giveUp('A', 'H');
    run(3000);
    // B still hears the host: A alone is no majority
    expect([...leaders.keys()]).toEqual([]);
    expect(matches.get('H')!.runner).toBe(true);
    // the host really leaves: A and B both miss it, and B takes over: the host's ranking (#190) put A last, its link to the host was down
    matches.get('H')!.close();
    matches.delete('H');
    leave('H');
    run(4000);
    const seatB = matches.get('B')!.session.localSeat;
    expect(matches.get('B')!.runner).toBe(true);
    expect(matches.get('B')!.host).toBe(true);
    expect(leaders.get('A')).toEqual([seatB]);
    expect(leaders.get('B')).toEqual([seatB]);
    run(5000);
    const ticks = [matches.get('A')!, matches.get('B')!].map((m) => m.session.world.tick);
    expect(Math.abs(ticks[0] - ticks[1])).toBeLessThan(10);
    expect(ticks[0]).toBeGreaterThan(12 / DT);
  });

  it('defeated players watch the rest: they keep stepping and hashing, never go to a bot, and the host keeps running the match (#183)', () => {
    const { matches, run, h, gs } = play();
    const seatOf = (id: string) => matches.get(id)!.session.localSeat;
    const [sH, sA, sB] = [seatOf('H'), seatOf('A'), seatOf('B')];
    // the same wipe on every peer at the same tick, as a real defeat would be
    const plan = new Map([[300, sA], [600, sH], [900, 5]]);
    for (const m of matches.values()) m.session.beforeStep = (t, w) => plan.has(t) && wipe(w, plan.get(t)!);
    const seen: [number, string][] = [];
    matches.get('B')!.events.onSeat = (seat, state) => seen.push([seat, state]);
    const phases = new Set<string>();
    for (const g of gs) g.lobby.onChange = (s) => phases.add(s.phase);
    run(1000);
    const seq = matches.get('H')!.seq!;
    const judged: number[][] = [];
    seq.onHashes = (t, m) => judged.push([t, ...[...m.keys()].sort()]);

    run(12_000); // past tick 300: A is out
    expect(matches.get('A')!.session.world.factions[sA].eliminated).toBe(true);
    expect(seq.seatState(sA)).toBe('spectating');
    // still checked: A's hashes are judged with everyone's
    expect(judged.some(([t, ...seats]) => t > 330 && seats.includes(sA))).toBe(true);
    // A goes quiet for 10 s (a hidden tab): no away, no Easy bot for a faction that's out
    const tickA = matches.get('A')!.session.world.tick;
    run(10_000, ['A']);
    run(2000);
    expect(matches.get('A')!.session.world.tick).toBeGreaterThan(tickA);
    expect(seen.filter(([s]) => s === sA)).toEqual([]);

    // past tick 600 the host is out too, and keeps running the match
    const closed = seq.closed;
    run(10_000);
    expect(seq.seatState(sH)).toBe('spectating');
    expect(seq.closed).toBeGreaterThan(closed);
    expect(h.lobby.state.phase).toBe('playing');

    // past 900 B is the last one standing; nobody went back to the lobby on the way
    run(15_000);
    const worlds = [...matches.values()].map((m) => m.session.world);
    for (const w of worlds) expect(w.over).toBe(true);
    expect(worlds[0].winnerTeam).toBe(worlds[0].teamOf[sB]);
    expect(phases.has('lobby')).toBe(false);
    expect(new Set(worlds.map((w) => w.tick)).size).toBe(1);
    expect(new Set(worlds.map((w) => fullHash(w))).size).toBe(1);
  });

  it('a defeated guest’s pings and emotes reach every world; its other orders don’t (#406)', () => {
    const { matches, run } = play();
    const a = matches.get('A')!;
    const sA = a.session.localSeat;
    for (const m of matches.values()) m.session.beforeStep = (t, w) => t === 300 && wipe(w, sA);
    run(14_000); // past tick 300: A is out, and its seat is watching
    expect(matches.get('H')!.seq!.seatState(sA)).toBe('spectating');
    a.session.issue({ t: 'ping', p: sA, k: 1, x: 300, y: 300, nest: -1, unit: 0 });
    a.session.issue({ t: 'ping', p: sA, k: 6, x: 400, y: 300, nest: -1, unit: 0 });
    a.session.issue({ t: 'move', p: sA, units: [1], x: 10, y: 10, nest: -1 });
    run(500);
    const worlds = [...matches.values()].map((m) => m.session.world);
    for (const w of worlds) expect(w.pings.filter((g) => g.p === sA).map((g) => g.k)).toEqual([1, 6]);
    expect(matches.get('H')!.seq!.dropped.seat).toBe(1);
    // every world agrees: the hashes compared since are all the same
    run(2000);
    expect(matches.get('H')!.seq!.desyncs).toEqual([]);
  });

  it('the host ends the match for everyone, changes a setting, and starts the next one (#183)', () => {
    const { matches, run, h, gs, startNow } = play();
    run(3000);
    // End match: the host's room goes back to the lobby; every guest's state follows
    h.lobby.backToLobby();
    for (const g of gs) expect(g.lobby.state!.phase).toBe('lobby');
    for (const m of matches.values()) m.close();
    h.lobby.setMap({ ...h.lobby.state.map, size: 'medium' });
    const starts: StartInfo[] = [];
    for (const g of gs) g.lobby.onStart = (s) => starts.push(s);
    const setup = startNow(h)!;
    expect(setup.size).toBe('medium');
    expect(starts.length).toBe(2);
    for (const s of starts) expect(s.setup).toEqual(setup);
  });

  it('a guest who never says ready doesn’t hold up the start for long', () => {
    const rm = room();
    const h = rm.host();
    rm.guest('A');
    let go: HostGo | null = null;
    h.lobby.onGo = (g) => (go = g);
    rm.startNow(h);
    expect(go).toBeNull();
    rm.clock.now += 6000;
    h.lobby.update();
    expect(go).not.toBeNull();
    // and the room shows the match as started
    expect(h.lobby.state.phase).toBe('playing');
    h.lobby.backToLobby();
    expect(h.lobby.state.phase).toBe('lobby');
  });

  it('ignores a pick or hello it can’t trust', () => {
    const { host, guest } = room();
    const h = host();
    const a = guest('A');
    // a pick for a seat out of range, a team out of range
    a.r.transport.send('H', encodeMsg({ k: 'pick', seat: 5, team: 200, char: 1 }));
    const row = h.lobby.state.rows[5];
    expect(row.k === 'human' && row.team).toBeLessThan(MAX_SEATS);
    // hello from a peer speaking another protocol
    const t: Transport = a.r.transport;
    t.send('H', encodeMsg({ k: 'hello', proto: PROTOCOL_VERSION + 1, build: 'test', mobile: false, char: 3, token: '' }));
    expect(h.lobby.state.rows.filter((r) => r.k === 'human').length).toBe(2);
  });
});
