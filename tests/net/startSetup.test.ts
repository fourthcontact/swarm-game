import { describe, expect, it, vi } from 'vitest';
import '../../src/sim/playtestLoad';
import { buildNetSetup, HostLobby, parseLobby, roomRules, type StartInfo } from '../../src/net/lobby';
import { RULESETS } from '../../src/sim/rules';
import { createWorld } from '../../src/sim/setup';
import { LOBBY_KINDS } from '../../src/net/transport/transport';
import { encodeMsg } from '../../src/net/wire/codec';
import { parseStartSetup } from '../../src/net/startSetup';
import { CAVE_LEVELS, EVENT_LEVELS, MAP_LAYOUTS, TERRAIN_LEVELS } from '../../src/sim/mapgen';
import { prefs, room } from '../rig';

const BOT = { k: 'bot' as const, difficulty: 1, personality: 'random' as const };

/** A host and guest A in a room with bots in seats 2 and 4. */
function setupRoom() {
  const rm = room();
  const h = rm.host();
  const a = rm.guest('A');
  h.lobby.setRow(2, { ...BOT, team: 2 });
  h.lobby.setRow(4, { ...BOT, team: 4, difficulty: 3 });
  return { rm, h, a };
}

const roundTrip = (s: ReturnType<typeof buildNetSetup>) => parseStartSetup(JSON.stringify(s), 0);

describe('the setup a guest gets from its host (#317)', () => {
  it('every setup a room can make comes through unchanged', () => {
    const { h } = setupRoom();
    for (const mode of ['conquest', 'domination', 'stronghold', 'hold'] as const) {
      h.lobby.setMode(mode);
      for (const teams of [false, true]) {
        h.lobby.setTeams(teams);
        for (const size of ['small', 'medium', 'large', 'giant'] as const) {
          h.lobby.setMap({ size, terrain: TERRAIN_LEVELS[1], caves: CAVE_LEVELS[1], events: EVENT_LEVELS[1], layout: size === 'large' ? 'random' : MAP_LAYOUTS[0] });
          const s = buildNetSetup(h.lobby.state);
          expect(roundTrip(s), `${mode} ${teams} ${size}`).toEqual(s);
        }
      }
    }
    h.lobby.setMode('hold');
    for (const w of [0, 1, 2]) {
      h.lobby.setWaves(w);
      const s = buildNetSetup(h.lobby.state);
      expect(s.siege).toBeDefined();
      expect(roundTrip(s)).toEqual(s);
    }
  });

  it('Echoes (#443) are on in a new room, come through with events, and never with events off or in co-op', () => {
    const { h } = setupRoom();
    h.lobby.setMap({ events: 'normal' });
    expect(h.lobby.state.echoes).toBe(true);
    h.lobby.setEchoes(false);
    expect(buildNetSetup(h.lobby.state).echoes).toBeUndefined();
    h.lobby.setEchoes(true);
    const s = buildNetSetup(h.lobby.state);
    expect(s.echoes).toBe(true);
    expect(roundTrip(s)).toEqual(s);
    h.lobby.setMap({ events: 'off' });
    expect(buildNetSetup(h.lobby.state).echoes).toBeUndefined();
    h.lobby.setMap({ events: 'calm' });
    h.lobby.setMode('hold');
    expect(buildNetSetup(h.lobby.state).echoes).toBeUndefined();
    // a setup a room never sends: Echoes with events off, or set to anything but true
    for (const bad of [{ ...s, events: 'off' }, { ...s, echoes: false }, { ...s, echoes: 1 }, { ...buildNetSetup(h.lobby.state), echoes: true }]) expect(parseStartSetup(JSON.stringify(bad), 0)).toBeNull();
  });

  it('a host who turned Echoes off last time opens the next room with them off (#443)', () => {
    const rm = room();
    const lobby = new HostLobby(rm.link('H2').view(LOBBY_KINDS), { build: 'test', char: 0, prefs: prefs(), echoes: false, seed: 'x', clock: () => 0, roomKey: 'r.s3cret' });
    expect(lobby.state.echoes).toBeUndefined();
  });

  it('the ruleset (#520): Rush by default, the host can pick Tactical, and the setup carries it to every guest', () => {
    const { h, a } = setupRoom();
    expect(roomRules(h.lobby.state)).toBe('rush');
    expect(buildNetSetup(h.lobby.state).rules).toEqual(RULESETS.rush);
    h.lobby.setRules('tactical');
    expect(a.lobby.state?.rules).toBe('tactical');
    const s = buildNetSetup(h.lobby.state);
    expect(s.rules).toEqual(RULESETS.tactical);
    expect(roundTrip(s)).toEqual(s);
    expect(createWorld(roundTrip(s)!).rules).toEqual(RULESETS.tactical);
    // a host on `?pace` sends the slower pace along, and a guest without the flag plays it
    vi.stubGlobal('location', { search: '?pace' });
    const slow = buildNetSetup(h.lobby.state);
    vi.unstubAllGlobals();
    expect(slow.rules).toEqual({ ...RULESETS.tactical, pace: true });
    expect(createWorld(roundTrip(slow)!).rules).toEqual(slow.rules);
    // back to Rush, the state leaves it out
    h.lobby.setRules('rush');
    expect(h.lobby.state.rules).toBeUndefined();
    expect(parseLobby(JSON.stringify({ ...h.lobby.state, rules: 'chaos' }))).toBeNull();
    // a host whose skirmish ruleset is Tactical opens rooms with it
    const rm = room();
    expect(new HostLobby(rm.link('H3').view(LOBBY_KINDS), { build: 'test', char: 0, prefs: prefs({ rules: 'tactical' }), seed: 'x', clock: () => 0, roomKey: 'r.s3cret' }).state.rules).toBe('tactical');
    // a setup without rules, or with others than a preset's shape, is refused
    const { rules: _, ...none } = s;
    for (const bad of [none, { ...s, rules: 'tactical' }, { ...s, rules: { ...s.rules, extra: true } }]) expect(parseStartSetup(JSON.stringify(bad), 0)).toBeNull();
  });

  it('a giant room’s twelve seats come through (#389)', () => {
    const { h } = setupRoom();
    h.lobby.setMap({ size: 'giant' });
    h.lobby.fillBots();
    const s = buildNetSetup(h.lobby.state);
    expect(s.players).toHaveLength(12);
    expect(roundTrip(s)).toEqual(s);
  });

  it('turns away what a room never sends', () => {
    const { h } = setupRoom();
    const s = buildNetSetup(h.lobby.state);
    const bad: unknown[] = [
      'not json',
      null,
      [],
      { ...s, seed: -1 },
      { ...s, seed: 1.5 },
      { ...s, size: 'huge' },
      { ...s, terrain: { rock: 9 } },
      { ...s, players: [] },
      { ...s, players: 'x' },
      { ...s, players: [...s.players, ...s.players] },
      { ...s, players: s.players.map((p) => ({ ...p, faction: 0 })) },
      { ...s, players: s.players.map((p) => ({ ...p, team: 99 })) },
      { ...s, players: s.players.map((p, i) => (i === 2 ? { ...p, bot: { difficulty: 99, personality: 'rusher' } } : p)) },
      { ...s, players: s.players.map((p, i) => (i === 2 ? { ...p, bot: { ...p.bot, personality: 'pacifist' } } : p)) },
      { ...s, players: s.players.map((p, i) => (i === 2 ? { ...p, prod: 50 } : p)) },
      // campaign and tutorial fields never come from a room
      { ...s, players: s.players.map((p, i) => (i === 0 ? { ...p, energy: 1e9 } : p)) },
      { ...s, players: s.players.map((p, i) => (i === 0 ? { ...p, army: [{ kind: 0, count: 1e6 }] } : p)) },
      { ...s, map: { width: 1e9, height: 1e9 } },
      { ...s, heart: { strength: 1e9, rule: 'x' } },
      { ...s, endless: true },
      { ...s, keys: 99, domShare: 0.5 },
      { ...s, domShare: 0.01 },
      { ...s, siege: { waves: 1e9 } },
      { ...s, stronghold: { player: 0, scale: 1 } },
      { ...s, opening: 1e9 },
    ];
    for (const b of bad) {
      const json = typeof b === 'string' ? b : JSON.stringify(b);
      expect(parseStartSetup(json, 0), json.slice(0, 120)).toBeNull();
    }
    // the seat is a faction, and must be a person's: here factions 0, 1, 2, 4 play, 2 and 4 bots
    expect(s.players.map((p) => p.faction)).toEqual([0, 1, 2, 4]);
    expect(parseStartSetup(JSON.stringify(s), 0)).not.toBeNull();
    expect(parseStartSetup(JSON.stringify(s), 1)).not.toBeNull();
    expect(parseStartSetup(JSON.stringify(s), 2)).toBeNull();
    expect(parseStartSetup(JSON.stringify(s), 3)).toBeNull();
    expect(parseStartSetup(JSON.stringify(s), 4)).toBeNull();
    expect(parseStartSetup(JSON.stringify(s), 9)).toBeNull();
    expect(parseStartSetup(JSON.stringify(s), '0')).toBeNull();
  });

  it('unknown fields are refused: dropping one could give the guest a different match', () => {
    const { h } = setupRoom();
    const s = buildNetSetup(h.lobby.state);
    expect(parseStartSetup(JSON.stringify({ ...s, extra: 1 }), 0)).toBeNull();
    expect(parseStartSetup(JSON.stringify({ ...s, players: s.players.map((p) => ({ ...p, junk: true })) }), 0)).toBeNull();
    expect(parseStartSetup(JSON.stringify({ ...s, players: s.players.map((p) => (p.bot ? { ...p, bot: { ...p.bot, passive: true } } : p)) }), 0)).toBeNull();
  });

  it('a guest sent a bad setup starts no game', () => {
    const { h, a } = setupRoom();
    const starts: StartInfo[] = [];
    a.lobby.onStart = (st) => starts.push(st);
    const bad = JSON.stringify({ ...buildNetSetup(h.lobby.state), size: 'huge' });
    h.r.view(['start']).send('A', encodeMsg({ k: 'start', setup: bad, seat: 1, tick: 0 }));
    expect(starts).toEqual([]);
    h.r.view(['start']).send('A', encodeMsg({ k: 'start', setup: JSON.stringify(buildNetSetup(h.lobby.state)), seat: 1, tick: 0 }));
    expect(starts.length).toBe(1);
  });
});
