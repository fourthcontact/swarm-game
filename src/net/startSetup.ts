/**
 * The match setup a guest gets from its host in `start` (#317). It came over
 * the wire, so it's checked before the sim sees it: only what a room's setup
 * can hold (`buildNetSetup` and `applyMode`), each field in range. A bad one gives
 * no game, rather than a throw deep in createWorld or a match that can't run.
 */

import { DOMINATION_SHARE, MAX_KEYS, STRONGHOLD_PER_SIDE, STRONGHOLD_PROD, STRONGHOLD_SHARE, WAVE_NAMES, skirmishKeys, skirmishSiege } from '../game/matchSetup';
import { DIFFICULTY, PERSONALITIES, validDifficulty, type BotConfig } from '../sim/ai/bot/config';
import { CAVE_LEVELS, EVENT_LEVELS, MAP_LAYOUTS, MAP_SIZES, TERRAIN_LEVELS, type MapLayout, type MapSize } from '../sim/mapgen';
import { parseRules } from '../sim/rules';
import { validateSetup, type MatchSetup, type PlayerSetup } from '../sim/setup';
import { MAX_SEATS } from './wire/protocol';

const SIZES = Object.keys(MAP_SIZES) as MapSize[];
const LAYOUTS: readonly (MapLayout | 'random')[] = ['random', ...MAP_LAYOUTS];
/** what a siege can be: one per wave level a room can pick (parseLobby's range) */
const SIEGES = WAVE_NAMES.map((_, w) => JSON.stringify(skirmishSiege(w)));

/**
 * The keys a room's setup and its players can have. Anything else is
 * refused, not dropped: dropping a field the host's sim uses would give the
 * guest a different match.
 */
const SETUP_KEYS = new Set(['seed', 'size', 'players', 'terrain', 'caves', 'events', 'layout', 'opening', 'keys', 'domShare', 'stronghold', 'siege', 'echoes', 'rules']);
const PLAYER_KEYS = new Set(['faction', 'team', 'human', 'bot', 'prod']);
const BOT_KEYS = new Set(['difficulty', 'personality', 'citadel']);
const only = (o: object, keys: ReadonlySet<string>) => Object.keys(o).every((k) => keys.has(k));

const seatIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < MAX_SEATS;
const oneOf = <T>(list: readonly T[], v: unknown): v is T | undefined => v === undefined || list.includes(v as T);

function bot(b: unknown): BotConfig | null {
  if (!b || typeof b !== 'object' || !only(b, BOT_KEYS)) return null;
  const o = b as Partial<BotConfig>;
  if (!validDifficulty(o.difficulty) || !PERSONALITIES.includes(o.personality!)) return null;
  if (o.citadel !== undefined && o.citadel !== true) return null;
  return { difficulty: o.difficulty!, personality: o.personality!, ...(o.citadel ? { citadel: true } : {}) };
}

function player(p: unknown): PlayerSetup | null {
  if (!p || typeof p !== 'object' || !only(p, PLAYER_KEYS)) return null;
  const o = p as Partial<PlayerSetup>;
  if (!seatIndex(o.faction) || !seatIndex(o.team) || typeof o.human !== 'boolean') return null;
  const out: PlayerSetup = { faction: o.faction, team: o.team, human: o.human };
  if (o.human) return o.bot === undefined && o.prod === undefined ? out : null;
  const b = bot(o.bot);
  if (!b) return null;
  out.bot = b;
  // a stronghold's holder spawns slower (applyMode)
  if (o.prod !== undefined) {
    const want = (DIFFICULTY[b.difficulty]?.prod ?? 1) * STRONGHOLD_PROD;
    if (!b.citadel || o.prod !== want) return null;
    out.prod = o.prod;
  }
  return out;
}

/** The setup, rebuilt from the parsed fields, or null if it isn't one a room makes. `seat` (a faction) must be a human's. */
export function parseStartSetup(json: string, seat: unknown): MatchSetup | null {
  let o: Partial<MatchSetup>;
  try {
    o = JSON.parse(json) as Partial<MatchSetup>;
  } catch {
    return null;
  }
  if (!o || typeof o !== 'object' || Array.isArray(o) || !only(o, SETUP_KEYS)) return null;
  if (!Number.isInteger(o.seed) || o.seed! < 0 || o.seed! > 0xffffffff || !SIZES.includes(o.size!)) return null;
  if (!oneOf(TERRAIN_LEVELS, o.terrain) || !oneOf(CAVE_LEVELS, o.caves) || !oneOf(EVENT_LEVELS, o.events) || !oneOf(LAYOUTS, o.layout)) return null;
  if (!Array.isArray(o.players) || o.players.length < 1 || o.players.length > MAX_SEATS) return null;
  const players: PlayerSetup[] = [];
  for (const p of o.players) {
    const q = player(p);
    if (!q) return null;
    players.push(q);
  }
  if (new Set(players.map((p) => p.faction)).size !== players.length) return null;
  // `seat` is our faction (the room's row), not an index into players
  if (!seatIndex(seat) || !players.some((p) => p.faction === seat && p.human)) return null;
  const s: MatchSetup = { seed: o.seed!, size: o.size!, players };
  if (o.terrain !== undefined) s.terrain = o.terrain;
  if (o.caves !== undefined) s.caves = o.caves;
  if (o.events !== undefined) s.events = o.events;
  if (o.layout !== undefined) s.layout = o.layout;
  if (o.opening !== undefined) s.opening = o.opening;
  // Rulesets (#520): every room names its rules, so each peer runs the host's
  const rules = parseRules(o.rules);
  if (!rules) return null;
  s.rules = rules;
  // Echoes (#443): only on, and only with events (buildNetSetup)
  if (o.echoes !== undefined) {
    if (o.echoes !== true || o.events === undefined || o.events === 'off' || o.siege !== undefined) return null;
    s.echoes = true;
  }
  // the match types (applyMode): each adds only these, with these values
  if (o.keys !== undefined) {
    if (o.keys !== skirmishKeys(players.length) || o.keys > MAX_KEYS || o.domShare !== DOMINATION_SHARE) return null;
    s.keys = o.keys;
  }
  if (o.stronghold !== undefined) {
    const h = o.stronghold;
    if (!h || !seatIndex(h.player) || !players[h.player]?.bot?.citadel || o.domShare !== STRONGHOLD_SHARE) return null;
    const holder = players[h.player];
    const attackers = new Set(players.filter((p) => p.team !== holder.team).map((p) => p.team)).size;
    if (h.scale !== 1 + STRONGHOLD_PER_SIDE * (attackers - 1)) return null;
    s.stronghold = { player: h.player, scale: h.scale };
  }
  if (o.domShare !== undefined) {
    if (o.keys === undefined && o.stronghold === undefined) return null;
    s.domShare = o.domShare;
  }
  if (players.some((p) => p.bot?.citadel) !== (s.stronghold !== undefined)) return null;
  if (o.siege !== undefined) {
    if (!SIEGES.includes(JSON.stringify(o.siege))) return null;
    s.siege = JSON.parse(JSON.stringify(o.siege)) as MatchSetup['siege'];
  }
  try {
    validateSetup(s);
  } catch {
    return null;
  }
  return s;
}
