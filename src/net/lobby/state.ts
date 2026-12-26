import { RULESET_NAMES, ruleset, type RulesetName } from '../../sim/rules';
import { paceRules, playtestRules } from '../../game/playtest';
import { applyMode, LARGE_MAX_PLAYERS, MATCH_MODES, modeProblem, sizeProblem, personalityPicker, seedOf, WAVE_NAMES, type MatchMode } from '../../game/matchSetup';
import { PERSONALITIES, validDifficulty, type Personality } from '../../sim/ai/bot/config';
import { CAVE_LEVELS, EVENT_LEVELS, MAP_LAYOUTS, MAP_SIZES, TERRAIN_LEVELS, type CaveLevel, type EventLevel, type MapLayout, type MapSize, type TerrainLevel } from '../../sim/mapgen';
import { OPENING_TICKS } from '../../sim/constants';
import { MAX_DEFENDERS, type MatchSetup } from '../../sim/setup';
import type { MatchPeer } from '../match';
import { MAX_SEATS } from '../wire/protocol';
import { isSeal } from '../wire/seal';
import { isRoomName, playerName } from './names';

/**
 * The multiplayer lobby (#162): who sits where, the map, and the start. No
 * DOM and no particular transport: the UI renders `state` and calls the
 * methods; tests drive it over a loopback hub or the fake network.
 *
 * A row per colour (row = seat = faction). The host owns the state and
 * sends all of it (`lobby`) on every change: it's small, and a guest that
 * missed one is whole again with the next. A link can lose a message with no
 * word (one held while it reconnects, a send that fails), so the host also
 * sends it again every `RESEND_MS` before a match, and to a player whose
 * link comes back (#214, #215). Guests only ask (`hello`, `pick`); the host
 * decides.
 */

export type SeatRow =
  | { k: 'open'; team: number }
  | { k: 'closed'; team: number }
  /** `order`: when the seat was taken (#392): the roster lists seats by it, and a colour change keeps it */
  | { k: 'bot'; team: number; difficulty: number; personality: Personality | 'random'; order?: number }
  /**
   * `seal`: the player's seat token, sealed (#192): whoever hosts the room
   * checks a rejoining player against it, without ever learning the token.
   * `name`: the name they typed (#405), cleaned and unique in the room; shown
   * only while the room allows custom names
   */
  | { k: 'human'; team: number; peer: string; char: number; mobile: boolean; ready?: boolean; cell?: boolean; seal?: string; order?: number; name?: string };

export interface LobbyMap {
  size: MapSize;
  terrain: TerrainLevel;
  caves: CaveLevel;
  layout: MapLayout | 'random';
  events: EventLevel;
}

export interface LobbyState {
  /** the host's peer id */
  host: string;
  /** `starting`: Start was pressed, the countdown runs (#184) */
  phase: LobbyPhase;
  /** "Everyone's here": no newcomers until the host reopens the room (#184) */
  locked: boolean;
  map: LobbyMap;
  /** Quick match (#184): a new random map, sized for the players, at each Start */
  randomMap: boolean;
  teams: boolean;
  /** how many teams the room plays in (#392), with `teams`; absent: one per seat, as before */
  teamCount?: number;
  seed: string;
  rows: SeatRow[];
  /** how long a dropped player's seat idles before an Easy bot takes it, seconds (#164) */
  botSecs: BotSecs;
  /**
   * "Runs the match" (#190): the player whose browser runs the turn clock,
   * by peer id; absent: Auto, the best-placed player by measured links.
   */
  runner?: string;
  /** the match type (#222); Hold the line is co-op (#228) */
  mode: RoomMode;
  /** Stronghold: the seat (a bot's) that holds the citadel; absent: the first bot */
  holder?: number;
  /** Hold the line: the waves' level (an index into WAVE_NAMES); absent: Normal */
  waves?: number;
  /** Custom names (#405): players show the names they typed; off or absent, their characters' */
  names?: boolean;
  /** Echoes (#443): players knocked out steer supply drops; off or absent, they only watch */
  echoes?: boolean;
  /** the ruleset (#520); absent: Rush */
  rules?: RulesetName;
}

/** The match types a room offers (#222): all of them, Hold the line in co-op (#228). */
export type RoomMode = MatchMode;
export const ROOM_MODES: readonly RoomMode[] = MATCH_MODES;

/** The seat holding a room's stronghold: the chosen bot's, or the first bot's; -1 if no bot sits. */
export function holderSeat(s: LobbyState): number {
  if (s.holder !== undefined && s.rows[s.holder]?.k === 'bot') return s.holder;
  return s.rows.findIndex((r) => r.k === 'bot');
}

export type LobbyPhase = 'lobby' | 'starting' | 'playing';
const PHASES: readonly LobbyPhase[] = ['lobby', 'starting', 'playing'];

/** Start's countdown, ms: everyone sees 3, 2, 1 before the match (#184). */
export const COUNTDOWN_MS = 3000;

/** Before a match, the host sends its state to everyone again this often, ms: a guest that missed a change catches up (#214). */
export const RESEND_MS = 3000;

/** The bot timeouts a host can choose (#164). */
export const BOT_SECS = [30, 60, 120] as const;
export type BotSecs = (typeof BOT_SECS)[number];

// The choices a guest may send, read from mapgen's own lists (#323) so a new level can't be missed here.
const SIZES = Object.keys(MAP_SIZES) as MapSize[];
const LAYOUTS: readonly (MapLayout | 'random')[] = ['random', ...MAP_LAYOUTS];
export const MAX_SEED_TEXT = 64;
/** The team formats a room offers (#392): 2, 3, 4 or 6 teams. */
export const TEAM_FORMATS = [2, 3, 4, 6] as const;
/** a join order past any a room reaches: bounds what a guest accepts */
const MAX_ORDER = 1 << 20;
/** seat rows before #389 */
const OLD_SEATS = 6;

export const humans = (s: LobbyState) => s.rows.filter((r) => r.k === 'human').length;
export const players = (s: LobbyState) => s.rows.filter((r) => r.k === 'human' || r.k === 'bot').length;
export const seatOf = (s: LobbyState, peer: string) => s.rows.findIndex((r) => r.k === 'human' && r.peer === peer);
/** Seats a map size offers (#389): all twelve on Giant, else the first six. */
export const seatsFor = (size: MapSize) => (size === 'giant' ? MAX_SEATS : LARGE_MAX_PLAYERS);
/**
 * Seats the room offers (#389). Rows past it stay in the state, so a Giant
 * room switched back keeps its players until they move. A random map is sized
 * at Start for whoever sits: six seats, all twelve once six people are in, so
 * a seventh can join (Fill with bots still stops at six there, see fillBots).
 */
export const seatCount = (s: Pick<LobbyState, 'map' | 'randomMap' | 'rows'>) =>
  s.randomMap ? (s.rows.filter((r) => r.k === 'human').length >= LARGE_MAX_PLAYERS ? MAX_SEATS : LARGE_MAX_PLAYERS) : seatsFor(s.map.size);
/** the first row of kind `k` the room offers, or -1 */
export const firstOffered = (s: LobbyState, k: SeatRow['k']) => s.rows.findIndex((r, i) => r.k === k && i < seatCount(s));
/** A seat someone plays: a person or a bot. */
export const seated = (r: SeatRow): r is Extract<SeatRow, { k: 'human' | 'bot' }> => r.k === 'human' || r.k === 'bot';
/** How many teams the room's team menus offer: its format, or one per seat (#392). */
export const teamsOf = (s: Pick<LobbyState, 'teams' | 'teamCount' | 'map' | 'randomMap' | 'rows'>) => (s.teams && s.teamCount ? s.teamCount : seatCount(s));
/** The team formats this room can pick (#392): never more teams than sides, but 2 teams always. */
export const teamFormats = (s: LobbyState) => TEAM_FORMATS.filter((n) => n === 2 || n <= players(s));
/**
 * The seated rows in the order the room lists them (#392): by when they sat
 * down, so nobody moves when someone changes colour. Row index breaks a tie.
 */
export function rosterOrder(s: Pick<LobbyState, 'rows'>): number[] {
  return s.rows
    .map((r, i) => ({ r, i }))
    .filter((x) => seated(x.r))
    .sort((a, b) => ((a.r as { order?: number }).order ?? a.i) - ((b.r as { order?: number }).order ?? b.i) || a.i - b.i)
    .map((x) => x.i);
}
/** The team with the fewest players (the first on a tie): where a newcomer goes (#392). */
export function smallestTeam(s: LobbyState, except = -1): number {
  const n = teamsOf(s);
  const size = Array.from({ length: n }, () => 0);
  s.rows.forEach((r, i) => {
    if (i !== except && seated(r) && r.team < n) size[r.team]++;
  });
  return size.indexOf(Math.min(...size));
}

/**
 * The rows in the match's `players` order (#392): by team, then by when they
 * sat down. Spawns go round the map in this order, so teammates start side by
 * side; neither colour nor list position decides where anyone starts.
 */
export function playOrder(s: LobbyState): number[] {
  const team = (i: number) => (s.teams ? s.rows[i].team : 0);
  const listed = rosterOrder(s);
  const at = new Map(listed.map((i, k) => [i, k]));
  return listed.slice().sort((a, b) => team(a) - team(b) || at.get(a)! - at.get(b)!);
}

/** The holder's index in the match's `players`, -1 if no bot sits. */
function holderIndex(s: LobbyState): number {
  const seat = holderSeat(s);
  return seat < 0 ? -1 : playOrder(s).indexOf(seat);
}

/** Why the room can't start as its match type (#222), or null. */
export function roomProblem(s: LobbyState): string | null {
  // a random map is sized for the players already (randomMap)
  const sized = s.randomMap ? null : sizeProblem(s.map.size, players(s));
  if (sized) return sized;
  // a Giant room switched to a smaller map: seats 7 to 12 are taken but no longer offered (#389)
  if (!s.randomMap && s.rows.some((r, i) => i >= seatCount(s) && (r.k === 'human' || r.k === 'bot'))) return `Seats ${LARGE_MAX_PLAYERS + 1} to ${MAX_SEATS} need a Giant map: pick Giant, or move or remove them`;
  if (s.mode === 'hold') {
    if (s.rows.some((r) => r.k === 'bot')) return 'Hold the line has no bots: remove them';
    return humans(s) > MAX_DEFENDERS ? `Hold the line takes at most ${MAX_DEFENDERS} players` : null;
  }
  if (s.mode !== 'stronghold') return null;
  const holder = holderIndex(s);
  if (holder < 0) return 'Add a bot to hold the stronghold';
  return modeProblem(buildNetSetup({ ...s, mode: 'conquest' }), 'stronghold', holder);
}

/**
 * The match a lobby describes: row i plays faction i (its colour); without
 * teams, every seat is its own team. Players go in `playOrder` (#392).
 */
export function buildNetSetup(s: LobbyState): MatchSetup {
  const seed = seedOf(s.seed);
  const pick = personalityPicker(seed);
  const players: MatchSetup['players'] = [];
  playOrder(s).forEach((i) => {
    const r = s.rows[i];
    const team = s.teams ? r.team : i;
    if (r.k === 'human') players.push({ faction: i, team, human: true });
    else if (r.k === 'bot') players.push({ faction: i, team, human: false, bot: { difficulty: r.difficulty, personality: pick(r.personality) } });
  });
  const setup = applyMode({ seed, opening: OPENING_TICKS, ...s.map, rules: playtestRules(s.mode === 'hold' ? ruleset(roomRules(s)) : paceRules(ruleset(roomRules(s)))), players }, s.mode, { holder: holderIndex(s), waves: s.waves });
  if (echoesOn(s) && setup.events !== undefined && setup.events !== 'off') setup.echoes = true;
  return setup;
}

/** A room's ruleset (#520): Rush unless the host picked Tactical. */
export const roomRules = (s: LobbyState): RulesetName => s.rules ?? 'rush';

/** Echoes (#443) apply: turned on, with map events, and not in co-op Hold the line (nobody there is knocked out alone). */
export const echoesOn = (s: LobbyState): boolean => !!s.echoes && s.mode !== 'hold';

/** Echoes can apply to this room's next match: not co-op, and with events (a Quick match always rolls some). */
export const echoesPossible = (s: LobbyState): boolean => s.mode !== 'hold' && (s.randomMap || s.map.events !== 'off');

/** A lobby state from JSON, or null if it isn't one (it came over the wire). */
export function parseLobby(json: string): LobbyState | null {
  try {
    const o = JSON.parse(json) as LobbyState;
    // a room saved before #389 has six rows: the six seats past them are open
    if (Array.isArray(o?.rows) && o.rows.length === OLD_SEATS) o.rows = [...o.rows, ...Array.from({ length: MAX_SEATS - OLD_SEATS }, (_, k) => ({ k: 'open', team: OLD_SEATS + k }) as SeatRow)];
    const m = o?.map;
    const ok =
      typeof o.host === 'string' &&
      PHASES.includes(o.phase) &&
      typeof o.locked === 'boolean' &&
      typeof o.teams === 'boolean' &&
      (o.teamCount === undefined || (TEAM_FORMATS as readonly number[]).includes(o.teamCount)) &&
      typeof o.randomMap === 'boolean' &&
      typeof o.seed === 'string' &&
      o.seed.length <= MAX_SEED_TEXT &&
      m &&
      SIZES.includes(m.size) &&
      TERRAIN_LEVELS.includes(m.terrain) &&
      CAVE_LEVELS.includes(m.caves) &&
      EVENT_LEVELS.includes(m.events) &&
      LAYOUTS.includes(m.layout) &&
      Array.isArray(o.rows) &&
      o.rows.length === MAX_SEATS &&
      o.rows.every(validRow) &&
      BOT_SECS.includes(o.botSecs) &&
      (o.runner === undefined || (typeof o.runner === 'string' && o.runner.length <= 64)) &&
      // a state from before match types (#222: a saved room or match) has none: Conquest
      (o.mode === undefined || ROOM_MODES.includes(o.mode)) &&
      (o.holder === undefined || (Number.isInteger(o.holder) && o.holder >= 0 && o.holder < MAX_SEATS)) &&
      (o.waves === undefined || (Number.isInteger(o.waves) && o.waves >= 0 && o.waves < WAVE_NAMES.length)) &&
      (o.names === undefined || typeof o.names === 'boolean') &&
      (o.echoes === undefined || typeof o.echoes === 'boolean') &&
      (o.rules === undefined || RULESET_NAMES.includes(o.rules)) &&
      uniqueSeals(o.rows);
    if (!ok) return null;
    return { host: o.host, phase: o.phase, locked: o.locked, map: { size: m.size, terrain: m.terrain, caves: m.caves, layout: m.layout, events: m.events }, randomMap: o.randomMap, teams: o.teams, ...(o.teamCount !== undefined ? { teamCount: o.teamCount } : {}), seed: o.seed, rows: o.rows, botSecs: o.botSecs, ...(o.runner ? { runner: o.runner } : {}), mode: o.mode ?? 'conquest', ...(o.holder !== undefined ? { holder: o.holder } : {}), ...(o.waves !== undefined ? { waves: o.waves } : {}), ...(o.names ? { names: true } : {}), ...(o.echoes ? { echoes: true } : {}), ...(o.rules && o.rules !== 'rush' ? { rules: o.rules } : {}) };
  } catch {
    return null;
  }
}

/** one token, one seat (#192): no two rows share a seal */
function uniqueSeals(rows: SeatRow[]): boolean {
  const seals = rows.flatMap((r) => (r.k === 'human' && r.seal ? [r.seal] : []));
  return new Set(seals).size === seals.length;
}

export function validRow(r: SeatRow): boolean {
  if (!r || !Number.isInteger(r.team) || r.team < 0 || r.team >= MAX_SEATS) return false;
  // when the seat was taken (#392); a row from before has none, and lists by its index
  const order = (r as { order?: unknown }).order;
  if (order !== undefined && !(Number.isInteger(order) && (order as number) >= 0 && (order as number) < MAX_ORDER)) return false;
  switch (r.k) {
    case 'open':
    case 'closed':
      return true;
    case 'bot':
      return validDifficulty(r.difficulty) && (r.personality === 'random' || PERSONALITIES.includes(r.personality));
    case 'human':
      return typeof r.peer === 'string' && r.peer.length <= 64 && Number.isInteger(r.char) && r.char >= 0 && r.char <= 0xffffffff && typeof r.mobile === 'boolean' && (r.ready === undefined || typeof r.ready === 'boolean') && (r.cell === undefined || typeof r.cell === 'boolean') && (r.seal === undefined || isSeal(r.seal)) && (r.name === undefined || isRoomName(r.name));
    default:
      return false;
  }
}

/**
 * Every human seat in a lobby's match, the peer that plays it, and whether
 * it's a phone (#166): who can take over hosting, and in what order.
 */
export function matchPeers(s: LobbyState, setup: MatchSetup): MatchPeer[] {
  const out: MatchPeer[] = [];
  s.rows.forEach((r, i) => {
    if (r.k !== 'human') return;
    const team = setup.players.find((p) => p.faction === i)?.team ?? i;
    out.push({ seat: i, team, peer: r.peer, mobile: r.mobile, ...(r.cell ? { cell: true } : {}) });
  });
  return out;
}

/**
 * Who arrived and who left between two lobby states (#184), by peer: each
 * client works out its own join and leave notices, so the wire carries none.
 * A player who only moved seats is neither.
 */
export function rosterChanges(prev: LobbyState | null, next: LobbyState): { joined: number[]; left: { seat: number; char: number; name: string }[] } {
  const peersOf = (s: LobbyState | null) => {
    const m = new Map<string, { seat: number; char: number; name: string }>();
    s?.rows.forEach((r, i) => r.k === 'human' && m.set(r.peer, { seat: i, char: r.char, name: playerName(s, r)! }));
    return m;
  };
  const a = peersOf(prev), b = peersOf(next);
  if (!prev) return { joined: [], left: [] };
  return {
    joined: [...b].filter(([p]) => !a.has(p)).map(([, v]) => v.seat),
    left: [...a].filter(([p]) => !b.has(p)).map(([, v]) => v),
  };
}

/** What a guest needs to start: the match, its seat, and who runs the sequencer. */
export interface StartInfo {
  setup: MatchSetup;
  seat: number;
  host: string;
  /** 0: a new match; ≥ 1: rejoining one under way, from a snapshot (#164) */
  tick: number;
  /** who runs the match, when it isn't the host (#190) */
  runner?: string;
}
