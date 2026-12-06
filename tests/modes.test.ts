import { describe, expect, it, vi } from 'vitest';
import { applyMode, buildSetup, LARGE_MAX_PLAYERS, MAX_KEYS, MAX_PLAYERS, maxPlayers, randomMap, prefsSizeProblem, skirmishKeys, SMALL_MAX_PLAYERS, prefsProblem, DOMINATION_SHARE, loadPrefs, modeProblem, quickSetup, skirmishSiege, STRONGHOLD_SHARE, type SetupPrefs } from '../src/game/matchSetup';
import { buildNetSetup, roomProblem, type LobbyState } from '../src/net/lobby';
import { MAX_SEATS } from '../src/net/wire/protocol';
import { KEYS, TICK_HZ } from '../src/sim/constants';
import { resolveDamage } from '../src/sim/combat';
import { worldHash } from '../src/sim/hash';
import { createWorld, type MatchSetup } from '../src/sim/setup';
import { removeUnit } from '../src/sim/world';
import { keyTarget, step } from '../src/sim/step';
import { Proxy } from '../src/proxy/proxy';
import { siegeAt } from '../src/sim/modes/siege';

/** A skirmish: you (0) against three Normal bots, in a mode. */
const prefs = (over: Partial<SetupPrefs> = {}): SetupPrefs => ({
  ...loadPrefs(),
  color: 0,
  size: 'medium',
  terrain: 'standard',
  caves: 'belt',
  layout: 'random',
  events: 'normal',
  teams: false,
  bots: [1, 2, 3].map((faction, i) => ({ faction, difficulty: 1, personality: 'expander' as const, team: i + 1 })),
  holder: 0,
  waves: 1,
  mode: 'conquest',
  ...over,
});

/** Play a setup with the proxy as the human, for `secs` or to the end. */
function play(s: MatchSetup, secs: number) {
  const w = createWorld(s);
  const human = s.players.find((p) => p.human)!.faction;
  const proxy = new Proxy(human, { skill: 1 });
  while (!w.over && w.tick < secs * TICK_HZ) {
    step(w, proxy.think(w));
    w.fx = [];
    w.deaths = [];
  }
  return w;
}

describe('match types (#222)', () => {
  it('Conquest is the setup as it was', () => {
    const s = buildSetup(prefs(), 'seed');
    expect(s.keys).toBeUndefined();
    expect(s.stronghold).toBeUndefined();
    expect(s.siege).toBeUndefined();
    expect(s.domShare).toBeUndefined();
  });

  it('Domination: one key nest per player (#232)', () => {
    const four = buildSetup(prefs({ mode: 'domination' }), 'seed');
    expect(four.keys).toBe(4);
    expect(four.domShare).toBe(DOMINATION_SHARE);
    const three = buildSetup(prefs({ mode: 'domination', bots: prefs().bots.slice(0, 2) }), 'seed');
    expect(three.keys).toBe(3);
    const duel = buildSetup(prefs({ mode: 'domination', bots: prefs().bots.slice(0, 1) }), 'seed');
    expect(duel.keys).toBe(2);
    // Players, not sides: a 2v2 has four.
    const teams = buildSetup(prefs({ mode: 'domination', teams: true, bots: prefs().bots.map((b, i) => ({ ...b, team: i === 0 ? 0 : 1 })) }), 'seed');
    expect(teams.keys).toBe(4);
    expect(createWorld(four).keys).toHaveLength(4);
    // never more than MAX_KEYS, however many seats there may be
    expect(skirmishKeys(MAX_KEYS + 3)).toBe(MAX_KEYS);
  });

  it('Domination: the score to win counts at most KEYS.maxScored key nests (#232)', () => {
    const three = createWorld(buildSetup(prefs({ mode: 'domination', bots: prefs().bots.slice(0, 2) }), 'seed'));
    expect(keyTarget(three)).toBe(3 * KEYS.points);
    const five = createWorld(buildSetup(prefs({ mode: 'domination', bots: prefs().bots.concat([{ ...prefs().bots[0], faction: 4, team: 4 }]) }), 'seed'));
    expect(five.keys).toHaveLength(5);
    expect(keyTarget(five)).toBe(KEYS.maxScored * KEYS.points);
    // Five players, five key nests: holding them all wins sooner than KEYS.points, and the sim agrees.
    five.keySealUntil = 0;
    const me = five.factions.findIndex((f) => f.human);
    for (const k of five.keys) Object.assign(five.nests[k], { owner: me, controller: me, control: 1, garrison: 0 });
    for (let s = five.n - 1; s >= 0; s--) if (five.alive[s]) removeUnit(five, s);
    let t = 0;
    for (; t < KEYS.points && !five.over; t++) step(five, []);
    expect(five.over).toBe(true);
    expect(five.winReason).toBe('domination');
    expect(t).toBeLessThan(KEYS.points);
  });

  it('Domination: key nests are spread over every map a skirmish allows', () => {
    const bots = (n: number) => Array.from({ length: n }, (_, i) => ({ faction: i + 1, difficulty: 1, personality: 'expander' as const, team: i + 1 }));
    let roomy = 0, maps = 0;
    for (const size of ['small', 'medium', 'large'] as const)
      for (const n of [2, 3, 4, 5, 6])
        for (let seed = 0; seed < 12; seed++) {
          const p = prefs({ mode: 'domination', size, bots: bots(n - 1) });
          if (prefsSizeProblem(p)) continue;
          const w = createWorld(buildSetup(p, `fit-${seed}`));
          expect(w.keys).toHaveLength(n);
          const ks = w.keys.map((k) => w.nests[k]);
          let gap = Infinity;
          for (const a of ks) for (const b of ks) if (a !== b) gap = Math.min(gap, Math.hypot(a.x - b.x, a.y - b.y));
          // Never on top of each other; KEYS.apart apart wherever the map has room, and it mostly does.
          expect(gap).toBeGreaterThanOrEqual(100);
          maps++;
          if (gap >= KEYS.apart) roomy++;
        }
    expect(roomy / maps).toBeGreaterThan(0.8);
  });

  it('a skirmish on a small map takes at most SMALL_MAX_PLAYERS players (#232)', () => {
    const bots = (n: number) => Array.from({ length: n }, (_, i) => ({ faction: i + 1, difficulty: 1, personality: 'expander' as const, team: i + 1 }));
    expect(prefsProblem(prefs({ size: 'small', bots: bots(SMALL_MAX_PLAYERS - 1) }))).toBeNull();
    expect(prefsProblem(prefs({ size: 'small', bots: bots(SMALL_MAX_PLAYERS) }))).toMatch(/small map/);
    expect(prefsProblem(prefs({ size: 'medium', bots: bots(SMALL_MAX_PLAYERS) }))).toBeNull();
    // Hold the line drops the bots: alone, a small map is fine.
    expect(prefsProblem(prefs({ size: 'small', mode: 'hold', bots: bots(SMALL_MAX_PLAYERS) }))).toBeNull();
  });

  it('a skirmish of 7 to 12 players needs a giant map (#389), and a random map is giant for them', () => {
    const bots = (n: number) => Array.from({ length: n }, (_, i) => ({ faction: i + 1, difficulty: 1, personality: 'expander' as const, team: i + 1 }));
    expect(prefsProblem(prefs({ size: 'large', bots: bots(LARGE_MAX_PLAYERS - 1) }))).toBeNull();
    expect(prefsProblem(prefs({ size: 'large', bots: bots(LARGE_MAX_PLAYERS) }))).toMatch(/pick Giant/);
    expect(prefsProblem(prefs({ size: 'small', bots: bots(LARGE_MAX_PLAYERS) }))).toMatch(/pick Giant/);
    expect(prefsProblem(prefs({ size: 'giant', bots: bots(MAX_PLAYERS - 1) }))).toBeNull();
    expect(maxPlayers('giant')).toBe(MAX_PLAYERS);
    let r = 0;
    const rnd = () => (r = (r * 7 + 0.37) % 1);
    for (let n = 2; n <= MAX_PLAYERS; n++) for (let k = 0; k < 10; k++) expect(randomMap(n, rnd).size === 'giant', `${n} players`).toBe(n > LARGE_MAX_PLAYERS);
  });

  it('Stronghold: the chosen bot holds a walled citadel and turtles in it', () => {
    const s = buildSetup(prefs({ mode: 'stronghold', holder: 1 }), 'seed');
    expect(s.stronghold).toMatchObject({ player: 2 });
    expect(s.caves).toBe('off');
    expect(s.domShare).toBe(STRONGHOLD_SHARE);
    expect(s.players[2].bot).toMatchObject({ personality: 'turtler', citadel: true });
    expect(s.players[1].bot!.citadel).toBeUndefined();
    // Three sides attack: its garrisons are bigger than against one.
    const duel = buildSetup(prefs({ mode: 'stronghold', bots: prefs().bots.slice(0, 1) }), 'seed');
    expect(s.stronghold!.scale!).toBeGreaterThan(duel.stronghold!.scale!);
    expect(duel.stronghold!.scale).toBe(1);
    const w = createWorld(s);
    expect(w.citadel).toBeGreaterThanOrEqual(0);
    expect(w.nests[w.citadel].owner).toBe(2);
  });

  it('Stronghold: a bot ally taking the citadel wins for your side', () => {
    const s = buildSetup(prefs({ mode: 'stronghold', teams: true, holder: 2, bots: prefs().bots.map((b, i) => ({ ...b, team: i === 2 ? 1 : 0 })) }), 'seed');
    const w = createWorld(s);
    // Its guards gone, the citadel changes hands to your ally.
    const holder = w.nests[w.citadel].owner;
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === holder) w.dmg[i] = 1e9;
    resolveDamage(w);
    w.nests[w.citadel].owner = 1;
    w.nests[w.citadel].control = 1;
    // (past the opening, #235: the world waits until GO)
    for (let t = 0; t < w.opening + TICK_HZ && !w.over; t++) step(w, []);
    expect(w.winReason).toBe('citadel');
    expect(w.winnerTeam).toBe(w.teamOf[0]);
  });

  it("Stronghold: the holder's side is bots only", () => {
    const allied = buildSetup(prefs({ teams: true, bots: prefs().bots.map((b) => ({ ...b, team: 0 })) }), 'seed');
    expect(modeProblem(allied, 'stronghold', 1)).toMatch(/bots only/);
    // ...so it stays Conquest, and the sim refuses it outright.
    expect(applyMode(allied, 'stronghold', { holder: 1 }).stronghold).toBeUndefined();
    expect(() => createWorld({ ...allied, stronghold: { player: 1 } })).toThrow();
    expect(modeProblem(buildSetup(prefs(), 'seed'), 'stronghold', 0)).toMatch(/bot/);
  });

  it("the skirmish screen's check is Start's: teams settled first (#222)", () => {
    // every bot on your team: Start moves the last one to team B, and that's the setup checked
    const allies = prefs({ mode: 'stronghold', teams: true, holder: 0, bots: prefs().bots.map((b) => ({ ...b, team: 0 })) });
    expect(prefsProblem(allies)).toMatch(/bots only/);
    expect(prefsProblem({ ...allies, holder: 2 })).toBeNull();
    expect(prefsProblem(prefs({ mode: 'stronghold' }))).toBeNull();
    expect(prefsProblem(prefs({ mode: 'hold' }))).toBeNull();
  });

  it("the skirmish's waves are the campaign's curve", () => {
    expect(skirmishSiege(0)).toEqual(siegeAt(0));
    expect(skirmishSiege(1)).toEqual(siegeAt(0.5));
    expect(skirmishSiege(2)).toEqual(siegeAt(1));
  });

  it('Hold the line: you alone against the waves; events stay on', () => {
    const s = buildSetup(prefs({ mode: 'hold', events: 'off', waves: 2 }), 'seed');
    expect(s.players).toHaveLength(1);
    expect(s.siege).toEqual(skirmishSiege(2));
    expect(s.events).toBe('calm');
    expect(s.caves).toBe('off');
    expect(skirmishSiege(0).size).toBeLessThan(skirmishSiege(2).size);
    expect(skirmishSiege(0).seconds).toBeLessThan(skirmishSiege(2).seconds);
    const w = createWorld(s);
    expect(w.siege).not.toBeNull();
    expect(w.siege!.waves.length).toBeGreaterThan(3);
  });

  it('quick matches stay Conquest whatever the skirmish screen last chose', () => {
    const saved = JSON.stringify({ ...prefs(), mode: 'hold' });
    vi.stubGlobal('localStorage', { getItem: () => saved, setItem: () => undefined });
    try {
      const q = quickSetup('ffa');
      expect(q.siege).toBeUndefined();
      expect(q.players.length).toBeGreaterThan(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('every mode plays a while and replays identically', () => {
    for (const mode of ['domination', 'stronghold', 'hold'] as const) {
      const s = buildSetup(prefs({ mode, size: 'small', bots: prefs().bots.slice(0, 2) }), `mode-${mode}`);
      const a = play(s, 60), b = play(s, 60);
      expect(worldHash(a)).toBe(worldHash(b));
    }
  });
});

describe('match types in a room (#222)', () => {
  const room = (over: Partial<LobbyState> = {}): LobbyState => ({
    host: 'A',
    phase: 'lobby',
    locked: false,
    map: { size: 'small', terrain: 'standard', caves: 'belt', layout: 'random', events: 'normal' },
    randomMap: false,
    teams: false,
    seed: 'room',
    rows: [
      { k: 'human', team: 0, peer: 'A', char: 1, mobile: false },
      { k: 'human', team: 1, peer: 'B', char: 2, mobile: false },
      { k: 'bot', team: 2, difficulty: 1, personality: 'random' },
      ...Array.from({ length: MAX_SEATS - 3 }, (_, i) => ({ k: 'open' as const, team: 3 + i })),
    ],
    botSecs: 60,
    mode: 'conquest',
    ...over,
  });

  it('a room on a small map takes at most SMALL_MAX_PLAYERS players (#232)', () => {
    const full = room({ rows: room().rows.map((r, i) => (r.k === 'open' && i < SMALL_MAX_PLAYERS + 1 ? { k: 'bot' as const, team: i, difficulty: 1, personality: 'random' as const } : r)) });
    expect(roomProblem(room())).toBeNull();
    expect(roomProblem(full)).toMatch(/small map/);
    expect(roomProblem({ ...full, map: { ...full.map, size: 'medium' } })).toBeNull();
    // A random map is sized for the players already.
    expect(roomProblem({ ...full, randomMap: true })).toBeNull();
  });

  it('Domination and Stronghold carry into the match', () => {
    expect(buildNetSetup(room({ mode: 'domination' })).keys).toBe(3);
    const s = buildNetSetup(room({ mode: 'stronghold', holder: 2 }));
    expect(s.stronghold).toMatchObject({ player: 2 });
    expect(s.players[2].bot!.citadel).toBe(true);
    createWorld(s);
  });

  it('Hold the line is co-op (#228): every human defends, on one team, at the room\'s wave level; bots keep it from starting', () => {
    const humansOnly = room({ mode: 'hold', waves: 2 });
    humansOnly.rows[2] = { k: 'open', team: 2 };
    expect(roomProblem(humansOnly)).toBeNull();
    const s = buildNetSetup(humansOnly);
    expect(s.siege).toEqual(skirmishSiege(2));
    expect(s.players.map((p) => [p.faction, p.team, p.human])).toEqual([[0, 0, true], [1, 0, true]]);
    expect(s.caves).toBe('off');
    expect(createWorld(s).siege!.defenders).toHaveLength(2);
    expect(buildNetSetup({ ...humansOnly, waves: undefined }).siege).toEqual(skirmishSiege(1));
    expect(roomProblem(room({ mode: 'hold' }))).toMatch(/no bots/);
    const crowd = room({ mode: 'hold', rows: Array.from({ length: MAX_SEATS }, (_, i) => ({ k: 'human' as const, team: i, peer: `P${i}`, char: i, mobile: false })) });
    expect(roomProblem(crowd)).toMatch(/at most 4/);
  });

  it("a stronghold is held by a bot's seat: the first bot's if the chosen seat isn't one; without a bot the room plays Conquest", () => {
    expect(buildNetSetup(room({ mode: 'stronghold', holder: 1 })).stronghold).toMatchObject({ player: 2 });
    const noBots = room({ mode: 'stronghold' });
    noBots.rows[2] = { k: 'open', team: 2 };
    expect(buildNetSetup(noBots).stronghold).toBeUndefined();
  });
});
