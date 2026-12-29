import { describe, expect, it } from 'vitest';
import { buildNetSetup, roomProblem, COUNTDOWN_MS, HostLobby, nextHost, parseLobby, seatCount, rosterChanges, type HostGo, type LobbyState, type StartInfo } from '../../../src/net/lobby';
import { playerCharacter } from '../../../src/game/character';
import { MAX_SEATS } from '../../../src/net/wire/protocol';
import { LOBBY_KINDS } from '../../../src/net/transport/transport';
import { play, prefs, room, ROOM_KEY, type Guest } from '../../rig';
import { occupant } from './occupant';
import '../../../src/sim/playtestLoad';

describe('the room, start to rematch (#184)', () => {
  const bot = (team: number) => ({ k: 'bot' as const, team, difficulty: 1, personality: 'random' as const });

  it('"Everyone\u2019s here" closes the room to strangers, not to a player reloading; reopening lets them in', () => {
    const rm = room();
    const h = rm.host();
    rm.guest('A');
    h.lobby.setLocked(true);
    // a stranger learns who runs the room (#202), is turned away, and never sees the room
    const b = rm.guest('B');
    expect(b.refused[0]).toMatch(/closed this room/);
    expect(b.lobby.state).toBeNull();
    expect(rm.guest('C').refused[0]).toMatch(/closed this room/);
    // A reloads: a new peer id, the same seat token
    rm.leave('A');
    expect(occupant(h.lobby.state).filter((o) => o === 'A')).toEqual([]);
    const a2 = rm.guest('A2');
    expect(a2.refused).toEqual([]);
    expect(a2.lobby.mySeat).toBeGreaterThanOrEqual(0);
    h.lobby.setLocked(false);
    const d = rm.guest('D');
    expect(d.refused).toEqual([]);
    expect(d.lobby.mySeat).toBeGreaterThanOrEqual(0);
    expect(d.lobby.state!.locked).toBe(false);
  });

  it('fills only the open seats with bots, and a newcomer takes a bot’s seat when the room is open', () => {
    const rm = room();
    const h = rm.host();
    rm.guest('A');
    h.lobby.setRow(4, { k: 'closed', team: 4 });
    h.lobby.fillBots();
    expect(occupant(h.lobby.state)).toEqual(['H', 'A', 'bot', 'bot', 'closed', 'bot']);
    const b = rm.guest('B');
    expect(b.lobby.mySeat).toBe(2);
    expect(occupant(h.lobby.state)).toEqual(['H', 'A', 'B', 'bot', 'closed', 'bot']);
    // locked: no bot gives way
    h.lobby.setLocked(true);
    expect(rm.guest('C').refused[0]).toMatch(/closed/);
  });

  it('offers seats 7 to 12 on a giant map only (#389), and won’t start with them taken on a smaller one', () => {
    const rm = room();
    const h = rm.host();
    h.lobby.setMap({ size: 'large' });
    h.lobby.fillBots();
    expect(h.lobby.state.rows.slice(MAX_SEATS / 2).every((r) => r.k === 'open')).toBe(true);
    // a newcomer takes a bot's seat among the six, never one past them
    expect(rm.guest('A').lobby.mySeat).toBeLessThan(MAX_SEATS / 2);
    h.lobby.setMap({ size: 'giant' });
    expect(seatCount(h.lobby.state)).toBe(MAX_SEATS);
    const b = rm.guest('B');
    expect(b.lobby.mySeat).toBe(6);
    h.lobby.fillBots();
    const s = buildNetSetup(h.lobby.state);
    expect(s.players.map((p) => p.faction).sort((x, y) => x - y)).toEqual(Array.from({ length: MAX_SEATS }, (_, i) => i));
    expect(roomProblem(h.lobby.state)).toBeNull();
    expect(h.lobby.canStart()).toBe(true);
    // back to large: too many players, and seat 7's player is past what it offers
    h.lobby.setMap({ size: 'large' });
    expect(roomProblem(h.lobby.state)).toMatch(/Giant/);
    for (let i = 7; i < MAX_SEATS; i++) h.lobby.setRow(i, { k: 'open', team: i });
    const bot = h.lobby.state.rows.findIndex((r) => r.k === 'bot');
    h.lobby.setRow(bot, { k: 'open', team: bot });
    expect(bot).toBeLessThan(MAX_SEATS / 2);
    expect(roomProblem(h.lobby.state)).toMatch(/Seats 7 to 12/);
  });

  it('a Quick match fills six seats with bots, and offers more once six people sit (#389)', () => {
    const rm = room();
    const h = rm.host();
    h.lobby.setRandomMap(true);
    rm.guest('A');
    h.lobby.fillBots();
    expect(h.lobby.state.rows.filter((r) => r.k === 'human' || r.k === 'bot')).toHaveLength(6);
    expect(h.lobby.state.rows.slice(6).every((r) => r.k === 'open')).toBe(true);
    // bots give way to people; the sixth person opens seats 7 to 12 for a seventh
    for (const p of ['B', 'C', 'D', 'E']) rm.guest(p);
    expect(seatCount(h.lobby.state)).toBe(MAX_SEATS);
    expect(rm.guest('F').lobby.mySeat).toBe(6);
    expect(roomProblem(h.lobby.state)).toBeNull();
  });

  it('teams past the offered seats move back in range when the map shrinks (#389)', () => {
    const rm = room();
    const h = rm.host();
    h.lobby.setMap({ size: 'giant' });
    // one team per seat, as a room saved before #392 has it: team 9 is there to pick
    h.lobby.setTeams(true);
    h.lobby.state.teamCount = undefined;
    const a = rm.guest('A');
    a.lobby.pick(a.lobby.mySeat, 9, 1);
    expect(h.lobby.state.rows[a.lobby.mySeat].team).toBe(9);
    h.lobby.setMap({ size: 'large' });
    const team = h.lobby.state.rows[a.lobby.mySeat].team;
    expect(team).toBeLessThan(seatCount(h.lobby.state));
    expect(buildNetSetup(h.lobby.state).players.find((p) => p.faction === a.lobby.mySeat)!.team).toBe(team);
    // and a guest can't pick one past them
    a.lobby.pick(a.lobby.mySeat, 9, 1);
    expect(h.lobby.state.rows[a.lobby.mySeat].team).toBeLessThan(6);
  });

  it('ready is each guest’s own, shown to everyone, and cleared after a match', () => {
    const rm = room();
    const h = rm.host();
    const a = rm.guest('A');
    const b = rm.guest('B');
    expect(h.lobby.readyCount()).toEqual({ ready: 0, of: 2 });
    a.lobby.mark(true);
    expect(h.lobby.readyCount()).toEqual({ ready: 1, of: 2 });
    expect(b.lobby.state!.rows[a.lobby.mySeat]).toMatchObject({ peer: 'A', ready: true });
    // a player without a seat (turned away at the door) marks nothing
    h.lobby.setLocked(true);
    const z = rm.guest('Z');
    expect(z.refused[0]).toMatch(/closed/);
    z.lobby.mark(true);
    expect(h.lobby.readyCount()).toEqual({ ready: 1, of: 2 });
    a.lobby.mark(false);
    expect(h.lobby.readyCount()).toEqual({ ready: 0, of: 2 });
    a.lobby.mark(true);
    b.lobby.mark(true);
    rm.startNow(h);
    expect(h.lobby.state.phase).toBe('playing');
    h.lobby.backToLobby();
    expect(h.lobby.readyCount()).toEqual({ ready: 0, of: 2 });
  });

  it('Start counts down 3, 2, 1 for everyone; it can be cancelled, and stops by itself if too few are left', () => {
    const rm = room();
    const h = rm.host();
    const a = rm.guest('A');
    const starts: StartInfo[] = [];
    a.lobby.onStart = (s) => starts.push(s);
    let go: HostGo | null = null;
    h.lobby.onGo = (g) => (go = g);
    expect(h.lobby.start()).not.toBeNull();
    expect(a.lobby.state!.phase).toBe('starting');
    expect(h.lobby.canStart()).toBe(false);
    // nobody changes seats or joins mid-countdown
    a.lobby.pick(4, 4, 7);
    expect(a.lobby.mySeat).toBe(1);
    expect(rm.guest('B').refused[0]).toMatch(/is starting/);
    rm.clock.now += COUNTDOWN_MS - 1;
    h.lobby.update();
    expect(starts.length).toBe(0);
    h.lobby.cancelStart();
    expect(a.lobby.state!.phase).toBe('lobby');
    rm.clock.now += COUNTDOWN_MS;
    h.lobby.update();
    expect(starts.length).toBe(0);
    // again, to the end: the match is sent, and goes once A is ready
    rm.startNow(h);
    expect(starts.length).toBe(1);
    expect(go).toBeNull();
    a.lobby.ready();
    expect(go).not.toBeNull();
    // a countdown that loses its last guest stops
    h.lobby.backToLobby();
    h.lobby.start();
    rm.leave('A');
    expect(h.lobby.state.phase).toBe('lobby');
    rm.clock.now += COUNTDOWN_MS;
    h.lobby.update();
    expect(h.lobby.state.phase).toBe('lobby');
  });

  it('after a match: reopen, a newcomer joins, a player leaves, close again, and the next match has the new roster', () => {
    const rm = play();
    const { h, gs, matches, run } = rm;
    run(2000);
    for (const m of matches.values()) m.close();
    matches.clear();
    h.lobby.setLocked(true);
    h.lobby.backToLobby();
    // everything as it was: the lock, the bot, the players
    expect(h.lobby.state.locked).toBe(true);
    expect(occupant(h.lobby.state)).toEqual(['H', 'A', 'B', 'open', 'open', 'bot']);
    h.lobby.setRow(3, bot(3));
    h.lobby.setRow(4, bot(4));
    const seen: ReturnType<typeof rosterChanges>[] = [];
    let prev = gs[0].lobby.state;
    gs[0].lobby.onChange = (s) => {
      seen.push(rosterChanges(prev, s));
      prev = structuredClone(s);
    };
    expect(rm.guest('C').refused[0]).toMatch(/closed/);
    h.lobby.setLocked(false);
    const d = rm.guest('D');
    expect(d.lobby.mySeat).toBe(3);
    rm.leave('B');
    h.lobby.setLocked(true);
    expect(occupant(h.lobby.state)).toEqual(['H', 'A', 'open', 'D', 'bot', 'bot']);
    expect(seen.some((c) => c.joined.includes(3))).toBe(true);
    expect(seen.some((c) => c.left.some((l) => l.seat === 2))).toBe(true);
    // five now: more than a small map takes (#232)
    h.lobby.setMap({ size: 'medium' });
    const setup = rm.startNow(h)!;
    expect(setup.players.map((p) => [p.faction, p.human]).sort((x, y) => (x[0] as number) - (y[0] as number))).toEqual([[0, true], [1, true], [3, true], [4, false], [5, false]]);
    expect(d.start()?.seat).toBe(3);
  });

  it('works out who joined and who left, and ignores a seat change', () => {
    const base = room().host().lobby.state;
    const withRow = (s: LobbyState, i: number, peer: string) => ({ ...s, rows: s.rows.map((r, j) => (j === i ? { k: 'human' as const, team: j, peer, char: 5, mobile: false } : r)) });
    const one = withRow(base, 1, 'A');
    expect(rosterChanges(null, one)).toEqual({ joined: [], left: [] });
    expect(rosterChanges(base, one)).toEqual({ joined: [1], left: [] });
    const moved = withRow({ ...base }, 4, 'A');
    expect(rosterChanges(one, moved)).toEqual({ joined: [], left: [] });
    expect(rosterChanges(moved, base)).toEqual({ joined: [], left: [{ seat: 4, char: 5, name: playerCharacter(5).name }] });
    // a player who leaves is named as the room showed them (#405)
    const named = { ...moved, rows: moved.rows.map((r) => (r.k === 'human' && r.peer === 'A' ? { ...r, name: 'Ant' } : r)) };
    expect(rosterChanges(named, base).left[0].name).toBe('Ant');
  });

  it('checks the new fields on the way in', () => {
    const s = room().host().lobby.state;
    expect(parseLobby(JSON.stringify(s))).toEqual(s);
    expect(parseLobby(JSON.stringify({ ...s, phase: 'starting' }))?.phase).toBe('starting');
    expect(parseLobby(JSON.stringify({ ...s, phase: 'counting' }))).toBeNull();
    expect(parseLobby(JSON.stringify({ ...s, locked: 'yes' }))).toBeNull();
    const { locked: _, ...noLock } = s;
    expect(parseLobby(JSON.stringify(noLock))).toBeNull();
    expect(parseLobby(JSON.stringify({ ...s, rows: s.rows.map((r) => (r.k === 'human' ? { ...r, ready: 1 } : r)) }))).toBeNull();
  });

  /** what main.ts does when a guest's lobby says the room is ours now */
  const takeOverAs = (rm: ReturnType<typeof room>, g: Guest, tokens: string[]) => {
    const st = g.lobby.state!;
    g.lobby.close();
    const connected = st.rows.flatMap((r) => (r.k === 'human' && r.peer !== g.id && r.peer !== st.host ? [r.peer] : []));
    const lobby = new HostLobby(g.r.view(LOBBY_KINDS), { build: 'test', char: 9, prefs: prefs(), seed: st.seed, clock: () => rm.clock.now, roomKey: ROOM_KEY, takeOver: { state: st, connected, tokens } });
    lobby.announce();
    return lobby;
  };

  it('a host leaving the room hands it to the next player (desktops first); everyone stays, and the lock still knows them', () => {
    const rm = room();
    const h = rm.host();
    const a = rm.guest('A', { mobile: true });
    const b = rm.guest('B');
    h.lobby.setLocked(true);
    expect(nextHost(h.lobby.state, () => true, 'H')).toBe('B');
    let passed: { to: string; mine: boolean; tokens: string[] } | null = null;
    let promoted: HostLobby | null = null;
    b.lobby.onPass = (to, mine, tokens) => {
      passed = { to, mine, tokens };
      if (mine) promoted = takeOverAs(rm, b, tokens);
    };
    const aHeard: string[] = [];
    a.lobby.onPass = (to) => aHeard.push(to);
    expect(h.lobby.handOff()).toBe('B');
    rm.leave('H');
    expect(passed).toMatchObject({ to: 'B', mine: true });
    expect(passed!.tokens).toEqual(expect.arrayContaining([rm.tokenOf('A'), rm.tokenOf('B'), rm.tokenOf('H')]));
    expect(aHeard).toEqual(['B']);
    // A follows B's room: the old host's seat is open, the lock and the rest as they were
    expect(a.lobby.host).toBe('B');
    expect(a.lobby.state!.host).toBe('B');
    expect(a.lobby.state!.locked).toBe(true);
    expect(occupant(a.lobby.state!)).toEqual(['open', 'A', 'B', 'open', 'open', 'open']);
    // the old host reloads: a closed room still lets it back, as a player
    const h2 = rm.guest('H2');
    expect(h2.refused).toEqual([]);
    expect(h2.lobby.host).toBe('B');
    expect(h2.lobby.mySeat).toBe(0);
    // and a stranger is still turned away
    expect(rm.guest('Z').refused[0]).toMatch(/closed/);
    // the new host runs it to a match
    let go: HostGo | null = null;
    promoted!.onGo = (g) => (go = g);
    rm.startNow({ lobby: promoted! });
    a.lobby.ready();
    h2.lobby.ready();
    expect(go).not.toBeNull();
  });

  it('nobody to hand the room to: no pass; a host back from a reload runs its room again, alone in it', () => {
    const rm = room();
    // six seats: more than a small map takes (#232)
    const h = rm.host({ prefs: prefs({ size: 'medium' }) });
    h.lobby.fillBots();
    h.lobby.setLocked(true);
    expect(h.lobby.handOff()).toBeNull();
    const saved = structuredClone(h.lobby.state);
    rm.leave('H');
    // the reloaded page: a new peer id
    const h2 = rm.host({ id: 'H2' });
    h2.lobby.close();
    const back = new HostLobby(rm.routerOf('H2').view(LOBBY_KINDS), { build: 'test', char: 1, prefs: prefs(), seed: saved.seed, clock: () => rm.clock.now, roomKey: ROOM_KEY, takeOver: { state: saved, connected: [], reclaim: true } });
    expect(back.mySeat).toBe(0);
    expect(back.state.host).toBe('H2');
    expect(back.state.locked).toBe(true);
    expect(occupant(back.state)).toEqual(['H2', 'bot', 'bot', 'bot', 'bot', 'bot']);
    expect(back.canStart()).toBe(true);
  });

  it('after a match the map is new (a new seed), unless the host restarts it', () => {
    const rm = room();
    const h = rm.host();
    rm.guest('A');
    const seed0 = h.lobby.state.seed;
    rm.startNow(h);
    h.lobby.backToLobby({ sameMap: true });
    expect(h.lobby.state.seed).toBe(seed0);
    rm.startNow(h);
    h.lobby.backToLobby();
    expect(h.lobby.state.seed).not.toBe(seed0);
  });

  it('Quick match rolls a new map at each Start, everyone sees it in the countdown, and it’s never small for five or more', () => {
    const rm = room();
    const h = rm.host();
    const a = rm.guest('A');
    h.lobby.fillBots();
    h.lobby.setRandomMap(true);
    expect(a.lobby.state!.randomMap).toBe(true);
    const seen = new Set<string>();
    for (let k = 0; k < 20; k++) {
      const setup = h.lobby.start()!;
      expect(a.lobby.state!.phase).toBe('starting');
      expect(a.lobby.state!.map).toEqual(h.lobby.state.map);
      expect(setup.size).not.toBe('small');
      seen.add(h.lobby.state.seed);
      h.lobby.cancelStart();
    }
    expect(seen.size).toBeGreaterThan(1);
    // off: the host's settings stand
    h.lobby.setRandomMap(false);
    h.lobby.setMap({ size: 'large' });
    expect(h.lobby.start()!.size).toBe('large');
    h.lobby.cancelStart();
    // but not a small map for six (#232)
    h.lobby.setMap({ size: 'small' });
    expect(roomProblem(h.lobby.state)).toMatch(/small map/);
    expect(h.lobby.start()).toBeNull();
  });
});
