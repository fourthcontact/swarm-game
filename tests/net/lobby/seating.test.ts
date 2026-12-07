import { describe, expect, it } from 'vitest';
import { playerCharacter } from '../../../src/game/character';
import { buildNetSetup, roomProblem, COUNTDOWN_MS, parseLobby } from '../../../src/net/lobby';
import { prefs, room } from '../../rig';
import { DIFFICULTY_NAMES } from '../../../src/sim/ai/bot';
import { occupant } from './occupant';

describe('lobby (#162)', () => {
  it('opens empty, seats guests in open rows, and every guest sees the host’s state', () => {
    const { host, guest } = room();
    // the skirmish screen's bots stay out of a room (#184): its seats are for friends
    const h = host({ prefs: prefs({ color: 2, bots: [{ faction: 4, difficulty: 2, personality: 'rusher', team: 1 }] }) });
    expect(occupant(h.lobby.state)).toEqual(['open', 'open', 'H', 'open', 'open', 'open']);
    expect(h.lobby.state.locked).toBe(false);
    const a = guest('A');
    const b = guest('B');
    expect(occupant(h.lobby.state)).toEqual(['A', 'B', 'H', 'open', 'open', 'open']);
    for (const g of [a, b]) {
      expect(g.lobby.host).toBe('H');
      expect(g.lobby.state).toEqual(h.lobby.state);
    }
    expect(a.lobby.mySeat).toBe(0);
    expect(b.lobby.mySeat).toBe(1);
  });

  it('refuses another version, a full room, and a match in progress', () => {
    const rm = room();
    const { host, guest } = rm;
    const h = host();
    expect(guest('A', { build: 'other' }).refused[0]).toMatch(/different version/);
    for (let i = 1; i < 6; i++) h.lobby.setRow(i, { k: 'closed', team: i });
    expect(guest('B').refused[0]).toMatch(/full/);
    h.lobby.setRow(5, { k: 'open', team: 5 });
    guest('C');
    h.lobby.start();
    expect(guest('D').refused[0]).toMatch(/is starting/);
    rm.clock.now += 3000;
    h.lobby.update();
    expect(guest('E').refused[0]).toMatch(/already started/);
  });

  it('guests move to open colours, change team, and pick characters; names stay unique', () => {
    const { host, guest } = room();
    const h = host({ char: 42 });
    const a = guest('A', { char: 42 }); // same character as the host: renamed
    const names = () => h.lobby.state.rows.flatMap((r) => (r.k === 'human' ? [playerCharacter(r.char).name] : []));
    expect(new Set(names()).size).toBe(2);
    const b = guest('B');
    a.lobby.pick(4, 3, 99);
    expect(a.lobby.mySeat).toBe(4);
    expect(h.lobby.state.rows[4]).toMatchObject({ k: 'human', peer: 'A', team: 3, char: 99 });
    expect(h.lobby.state.rows[1]).toEqual({ k: 'open', team: 1 });
    // a taken colour: stays put; a taken name: keeps its character
    b.lobby.pick(4, 0, 42);
    expect(b.lobby.mySeat).toBe(2);
    const bRow = h.lobby.state.rows[2];
    expect(bRow.k === 'human' && playerCharacter(bRow.char).name).not.toBe(playerCharacter(42).name);
    expect(new Set(names()).size).toBe(3);
  });

  it('a guest who leaves frees their row; the host can remove one', () => {
    const { host, guest, leave } = room();
    const h = host();
    guest('A');
    const b = guest('B');
    leave('A');
    expect(occupant(h.lobby.state)).toEqual(['H', 'open', 'B', 'open', 'open', 'open']);
    h.lobby.kick(2);
    expect(b.refused[0]).toMatch(/removed/);
    expect(occupant(h.lobby.state)[2]).toBe('open');
  });

  it('a link that drops and comes back in the lobby: the guest says hello again and keeps its seat', () => {
    const { host, guest, drop, reconnect, giveUp } = room();
    const h = host();
    const a = guest('A');
    const seen: string[] = [];
    a.lobby.onHostLink = (s) => seen.push(s);
    a.lobby.onNoHost = (w) => seen.push(`no host: ${w}`);
    drop('A', 'H');
    h.lobby.setTeams(true); // missed while the link is down
    reconnect('A', 'H');
    expect(seen).toEqual(['lost', 'back']);
    expect(a.lobby.state!.teams).toBe(true); // the hello brought the state back
    expect(occupant(h.lobby.state)[1]).toBe('A');
    // gone for good this time: the host frees the row, the guest is told why
    drop('A', 'H');
    giveUp('A', 'H');
    expect(seen.at(-1)).toBe('no host: lost');
    expect(occupant(h.lobby.state)[1]).toBe('open');
    // and if it does come back later, the hello seats it again
    reconnect('A', 'H');
    expect(occupant(h.lobby.state)[1]).toBe('A');
  });

  it('a guest with no host gives up after a while', () => {
    const { clock, guest } = room();
    const a = guest('A');
    let why = '';
    a.lobby.onNoHost = (w) => (why = w);
    clock.now = 16000;
    a.lobby.update();
    expect(why).toBe('none');
  });

  it('parses only well-formed lobby states', () => {
    const { host } = room();
    const s = host().lobby.state;
    expect(parseLobby(JSON.stringify(s))).toEqual(s);
    expect(parseLobby('nope')).toBeNull();
    expect(parseLobby(JSON.stringify({ ...s, rows: s.rows.slice(1) }))).toBeNull();
    expect(parseLobby(JSON.stringify({ ...s, map: { ...s.map, size: 'huge' } }))).toBeNull();
    expect(parseLobby(JSON.stringify({ ...s, rows: [{ k: 'bot', team: 0, difficulty: 9, personality: 'x' }, ...s.rows.slice(1)] }))).toBeNull();
    // a Beginner bot (#117, index 4) is a valid row
    expect(parseLobby(JSON.stringify({ ...s, rows: [s.rows[0], { k: 'bot', team: 1, difficulty: 4, personality: 'random' }, ...s.rows.slice(2)] }))).not.toBeNull();
  });

  it('builds the match from the rows: colours are factions, players go in join order, teams only when on (#392)', () => {
    const { host, guest } = room();
    const h = host();
    h.lobby.setRow(3, { k: 'bot', team: 1, difficulty: 0, personality: 'random' });
    guest('A');
    // the bot sat down before A: it comes second, whatever its colour
    const ffa = buildNetSetup(h.lobby.state);
    expect(ffa.players.map((p) => [p.faction, p.team, p.human])).toEqual([[0, 0, true], [3, 3, false], [1, 1, true]]);
    expect(ffa.players[1].bot?.personality).not.toBe('random');
    // two teams, dealt in join order (H, bot, A → A, B, A); the match lists team A first.
    // A moves from Magenta to Violet, team A's cool family; the bot's Amber is already warm (#410).
    h.lobby.setTeams(true);
    expect(buildNetSetup(h.lobby.state).players.map((p) => [p.faction, p.team])).toEqual([[0, 0], [4, 0], [3, 1]]);
  });

  it('every difficulty the host can pick reaches the guests (#246)', () => {
    const { host, guest } = room();
    const h = host();
    const a = guest('A');
    DIFFICULTY_NAMES.forEach((_, d) => {
      const bot = { k: 'bot' as const, team: 2, difficulty: d, personality: 'random' as const };
      h.lobby.setRow(2, bot);
      expect(parseLobby(JSON.stringify(h.lobby.state))).toEqual(h.lobby.state);
      expect(a.lobby.state?.rows[2]).toMatchObject(bot);
    });
    // anything else: guests reject it, and the host won't set it in the first place
    const row = h.lobby.state.rows[2];
    for (const difficulty of [-1, DIFFICULTY_NAMES.length, 1.5, NaN, '3'] as number[]) {
      const bad = { k: 'bot' as const, team: 2, difficulty, personality: 'random' as const };
      expect(parseLobby(JSON.stringify({ ...h.lobby.state, rows: h.lobby.state.rows.map((r, k) => (k === 2 ? bad : r)) }))).toBeNull();
      h.lobby.setRow(2, bad);
      expect(h.lobby.state.rows[2]).toEqual(row);
    }
    expect(a.lobby.state?.rows[2]).toEqual(row);
  });

  it('a match type (#222): the guest sees it, and a stronghold needs a bot to hold it', () => {
    const { host, guest } = room();
    const h = host();
    const a = guest('A');
    h.lobby.setMode('stronghold');
    expect(a.lobby.state?.mode).toBe('stronghold');
    // no bot yet: Start waits, and says why
    expect(roomProblem(h.lobby.state)).toMatch(/bot/);
    expect(h.lobby.canStart()).toBe(false);
    h.lobby.setRow(2, { k: 'bot', team: 2, difficulty: 1, personality: 'random' });
    h.lobby.setRow(4, { k: 'bot', team: 4, difficulty: 1, personality: 'random' });
    expect(h.lobby.canStart()).toBe(true);
    expect(buildNetSetup(h.lobby.state).stronghold?.player).toBe(2);
    // the crown moves to another bot; a player's seat can't take it
    h.lobby.setHolder(4);
    h.lobby.setHolder(1);
    expect(a.lobby.state?.holder).toBe(4);
    expect(buildNetSetup(h.lobby.state).stronghold?.player).toBe(3);
    expect(parseLobby(JSON.stringify(h.lobby.state))).toEqual(h.lobby.state);
    // Hold the line is co-op in a room now (#228), with its waves' level
    expect(parseLobby(JSON.stringify({ ...h.lobby.state, mode: 'hold', waves: 2 }))).toEqual({ ...h.lobby.state, mode: 'hold', waves: 2 });
    expect(parseLobby(JSON.stringify({ ...h.lobby.state, mode: 'hold', waves: 3 }))).toBeNull();
    expect(parseLobby(JSON.stringify({ ...h.lobby.state, mode: 'siege' }))).toBeNull();
  });

  it('a waves level from stored prefs that is out of range never reaches the room (#228)', () => {
    const { host, guest } = room();
    const h = host({ prefs: prefs({ mode: 'hold', waves: 7 }) });
    const a = guest('A');
    expect(h.lobby.state.mode).toBe('hold');
    expect(h.lobby.state.waves).toBeUndefined();
    expect(a.lobby.state?.mode).toBe('hold');
    h.lobby.setWaves(2);
    expect(a.lobby.state?.waves).toBe(2);
  });

  it('a room saved before match types (#222) reads as Conquest', () => {
    const { host } = room();
    const { mode: _, ...old } = host().lobby.state;
    expect(parseLobby(JSON.stringify(old))?.mode).toBe('conquest');
  });

  it("a stronghold that can't be played any more when the countdown ends doesn't start as Conquest (#222)", () => {
    const { host, guest, clock } = room();
    const h = host();
    // a guest too: with the bots gone there are still two players, so only the stronghold check can stop it
    guest('A');
    h.lobby.setMode('stronghold');
    h.lobby.setRow(2, { k: 'bot', team: 2, difficulty: 1, personality: 'random' });
    h.lobby.setRow(3, { k: 'bot', team: 3, difficulty: 1, personality: 'random' });
    let went = false;
    h.lobby.onGo = () => (went = true);
    expect(h.lobby.start()).not.toBeNull();
    // the holder's seat empties under the countdown, then the other bot's
    h.lobby.setRow(2, { k: 'open', team: 2 });
    h.lobby.setRow(3, { k: 'open', team: 3 });
    clock.now += COUNTDOWN_MS + 10_000;
    h.lobby.update();
    expect(roomProblem(h.lobby.state)).toMatch(/bot/);
    expect(h.lobby.state.phase).toBe('lobby');
    expect(went).toBe(false);
  });
});
