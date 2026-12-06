import { describe, expect, it } from 'vitest';
import { buildNetSetup, parseLobby, playOrder, rosterOrder, smallestTeam, teamFormats, type LobbyState, type SeatRow } from '../../../src/net/lobby';
import { createWorld } from '../../../src/sim/setup';
import { room } from '../../rig';

/** who sits in each listed place: peer for a person, `bot@<row>` for a bot */
const listed = (s: LobbyState) => rosterOrder(s).map((i) => (s.rows[i].k === 'human' ? (s.rows[i] as { peer: string }).peer : `bot@${i}`));
const teamSizes = (s: LobbyState, n: number) => {
  const size = Array.from({ length: n }, () => 0);
  for (const r of s.rows) if (r.k === 'human' || r.k === 'bot') size[r.team]++;
  return size;
};

// The room's list, teams and spawn order (#392).
describe('lobby list and teams (#392)', () => {
  it('lists seats by when they were taken: a colour change moves nobody', () => {
    const { host, guest } = room();
    const h = host();
    const a = guest('A');
    const b = guest('B');
    expect(listed(h.lobby.state)).toEqual(['H', 'A', 'B']);
    // A takes the colour past B's, then B takes the host's neighbour: the list stays put
    a.lobby.pick(5, 0, 1);
    b.lobby.pick(3, 0, 2);
    expect(a.lobby.mySeat).toBe(5);
    expect(listed(h.lobby.state)).toEqual(['H', 'A', 'B']);
    expect(listed(a.lobby.state!)).toEqual(['H', 'A', 'B']);
    // a bot added later comes last, wherever its colour is
    h.lobby.setRow(1, { k: 'bot', team: 0, difficulty: 1, personality: 'random' });
    expect(listed(h.lobby.state)).toEqual(['H', 'A', 'B', 'bot@1']);
  });

  it('a team format deals everyone out in join order; free-for-all turns teams off', () => {
    const { host, guest } = room();
    const h = host();
    guest('A');
    guest('B');
    h.lobby.fillBots();
    expect(teamFormats(h.lobby.state)).toEqual([2, 3, 4, 6]);
    h.lobby.setTeamFormat(3);
    const s = h.lobby.state;
    expect(s.teams).toBe(true);
    expect(rosterOrder(s).map((i) => s.rows[i].team)).toEqual([0, 1, 2, 0, 1, 2]);
    h.lobby.setTeamFormat(0);
    expect(h.lobby.state.teams).toBe(false);
    expect(h.lobby.state.teamCount).toBeUndefined();
    expect(new Set(buildNetSetup(h.lobby.state).players.map((p) => p.team)).size).toBe(6);
    // not a format the room offers: nothing changes
    h.lobby.setTeamFormat(5);
    expect(h.lobby.state.teams).toBe(false);
  });

  it('offers no more teams than sides, but always two', () => {
    const { host } = room();
    const h = host();
    expect(teamFormats(h.lobby.state)).toEqual([2]);
    h.lobby.setRow(1, { k: 'bot', team: 0, difficulty: 1, personality: 'random' });
    h.lobby.setRow(2, { k: 'bot', team: 0, difficulty: 1, personality: 'random' });
    expect(teamFormats(h.lobby.state)).toEqual([2, 3]);
  });

  it('newcomers and filled bots go to the smallest team', () => {
    const { host, guest } = room();
    const h = host();
    h.lobby.setTeamFormat(2);
    guest('A');
    guest('B');
    expect(teamSizes(h.lobby.state, 2)).toEqual([2, 1]);
    h.lobby.fillBots();
    expect(teamSizes(h.lobby.state, 2)).toEqual([3, 3]);
    expect(smallestTeam(h.lobby.state)).toBe(0);
  });

  it('the match lists teammates together, so they spawn side by side', () => {
    const { host, guest } = room();
    const h = host();
    guest('A');
    guest('B');
    h.lobby.fillBots();
    h.lobby.setTeamFormat(2);
    const teams = buildNetSetup(h.lobby.state).players.map((p) => p.team);
    // mapgen puts player k at ring slot k: one run per team
    expect(teams).toEqual([0, 0, 0, 1, 1, 1]);
    // and within a team, by join order
    const s = h.lobby.state;
    const order = playOrder(s).map((i) => (s.rows[i] as { order?: number }).order!);
    expect(order.slice(0, 3)).toEqual([...order.slice(0, 3)].sort((x, y) => x - y));
  });

  it('on the map, each team’s capitals sit together round the ring', () => {
    const { host, guest } = room();
    const h = host();
    guest('A');
    guest('B');
    h.lobby.fillBots();
    h.lobby.setTeamFormat(3);
    for (const seed of ['ring-1', 'ring-2', 'ring-3']) {
      h.lobby.setSeed(seed);
      h.lobby.setMap({ layout: 'classic' });
      const setup = buildNetSetup(h.lobby.state);
      const w = createWorld(setup);
      const teamOf = new Map(setup.players.map((p) => [p.faction, p.team]));
      // each player's capital, by angle round the map's centre
      const caps = setup.players.map((p) => w.nests.find((n) => n.owner === p.faction && n.capital)!);
      const ring = caps.map((n) => ({ team: teamOf.get(n.owner)!, a: Math.atan2(n.y - w.height / 2, n.x - w.width / 2) })).sort((x, y) => x.a - y.a);
      // going round once, the team changes exactly once per team: no team is split
      const changes = ring.filter((x, k) => x.team !== ring[(k + 1) % ring.length].team).length;
      expect(changes).toBe(3);
    }
  });

  it('the host moves anyone between teams, and moves a bot to another colour with its place', () => {
    const { host, guest } = room();
    const h = host();
    const a = guest('A');
    h.lobby.setRow(4, { k: 'bot', team: 0, difficulty: 2, personality: 'rusher' });
    h.lobby.setTeamFormat(2);
    const seat = a.lobby.mySeat;
    const was = h.lobby.state.rows[seat].team;
    h.lobby.setTeam(seat, 1 - was);
    expect(h.lobby.state.rows[seat].team).toBe(1 - was);
    // past the format: refused
    h.lobby.setTeam(seat, 2);
    expect(h.lobby.state.rows[seat].team).toBe(1 - was);
    const before = listed(h.lobby.state);
    const bot = h.lobby.state.rows[4];
    h.lobby.moveBot(4, 5);
    expect(h.lobby.state.rows[4].k).toBe('open');
    expect(h.lobby.state.rows[5]).toEqual(bot);
    expect(listed(h.lobby.state)).toEqual(before.map((p) => (p === 'bot@4' ? 'bot@5' : p)));
    // not onto a taken colour
    h.lobby.moveBot(5, seat);
    expect(h.lobby.state.rows[5]).toEqual(bot);
  });

  it('shuffling keeps the teams even', () => {
    const { host, guest } = room();
    const h = host();
    guest('A');
    h.lobby.fillBots();
    h.lobby.setTeamFormat(3);
    for (let k = 0; k < 5; k++) {
      h.lobby.shuffleTeams();
      expect(teamSizes(h.lobby.state, 3)).toEqual([2, 2, 2]);
    }
  });

  it('a state from before #392 still loads: no join order lists by row, and the next edit numbers them', () => {
    const { host } = room();
    const h = host();
    h.lobby.fillBots();
    const old = structuredClone(h.lobby.state);
    old.rows = old.rows.map((r) => {
      const { order: _, ...rest } = r as SeatRow & { order?: number };
      return rest as SeatRow;
    });
    const s = parseLobby(JSON.stringify(old))!;
    expect(s).not.toBeNull();
    expect(rosterOrder(s)).toEqual([0, 1, 2, 3, 4, 5]);
    // guests turn away a bad format or join order
    expect(parseLobby(JSON.stringify({ ...old, teamCount: 5 }))).toBeNull();
    expect(parseLobby(JSON.stringify({ ...old, rows: old.rows.map((r, i) => (i === 1 ? { ...r, order: -1 } : r)) }))).toBeNull();
  });
});
