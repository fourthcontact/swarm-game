// Shared probe options from the environment, e.g. TERRAIN=standard CAVES=full EVENTS=normal npx vite-node scripts/probes/balance.ts
import { ATTUNE, DAMAGE_VS, DOCTRINE, ELBOW, FORMATION, LEVEL, OUTRIDERS, POSITIONING, POWER, RETYPE, SPEAR_SIEGE, START_PICK, STRAINS, SUPPLY, TRAITS, UNIT_STATS, WALLS } from '../src/sim/constants';
import { CHOKE_BOT, CROWD, DIFFICULTY, PERSONALITY } from '../src/sim/ai/bot';
import { ALL_IN, ATTUNE_BOT, BLINK_BOT, FLAG_BOT, LEVEL_BOT, WALL_BOT, WARP_BOT } from '../src/sim/ai/bot/config';
import '../src/sim/playtestLoad';
import { OPTIONAL_KEYS, RULES_DEFAULT, RULESET_NAMES, RULESETS, rulesetName, type Rules, type RulesetName } from '../src/sim/rules';
import { PACE } from '../src/sim/pace';
import { SMALL } from '../src/sim/small';
import { CONVERT } from '../src/sim/convert';
import type { CaveLevel, EventLevel, MapLayout, TerrainLevel } from '../src/sim/mapgen';

export const TERRAIN = (process.env.TERRAIN ?? 'none') as TerrainLevel;
export const EVENTS = (process.env.EVENTS ?? 'off') as EventLevel;
export const CAVES = (process.env.CAVES ?? 'off') as CaveLevel;
/** map layout (#38), e.g. LAYOUT=clusters; default: picked by the seed */
export const LAYOUT = (process.env.LAYOUT ?? 'random') as MapLayout | 'random';

/** Patch nested knobs in place: objects merge, anything else replaces. */
export function mergeKnobs(into: object, set: object): void {
  const o = into as Record<string, unknown>;
  for (const [k, v] of Object.entries(set)) {
    if (!(k in o)) throw new Error(`no knob '${k}' (${Object.keys(o).join(', ')})`);
    if (v && typeof v === 'object' && !Array.isArray(v)) mergeKnobs(o[k] as object, v);
    else o[k] = v;
  }
}

// Rulesets (#520): the rules of every probe match whose setup names none (the default is RULES_DEFAULT: Tactical before quick march, with Spear siege on).
// RULES=rush or RULES=tactical, or a preset with changes: RULES='{"base":"rush","elbow":true}'.
// RULES=tactical is the ruleset the campaign plays: without the walls, retype, Convert and slower pace that Tactical skirmishes and rooms add (#456, matchRules in
// src/game/matchSetup.ts). Each is a key: RULES='{"base":"tactical","walls":true,"retype":true,"convert":true,"pace":true,"small":true,"varied":true,"gaps":true}' is what players get.
// The knob overrides below (POSITIONING, FORMATION, …) still set each rule's numbers; an "on":false there turns it off in either ruleset.
if (process.env.RULES) {
  const raw = process.env.RULES;
  const { base = 'tactical', ...set } = (raw.startsWith('{') ? JSON.parse(raw) : { base: raw }) as { base?: RulesetName } & Partial<Rules>;
  if (!RULESET_NAMES.includes(base)) throw new Error(`RULES: no ruleset '${base}' (${RULESET_NAMES.join(', ')})`);
  Object.assign(RULES_DEFAULT, RULESETS[base], set);
}
/** The probe ruleset, for headers: its preset name, or the rules as JSON. */
export const RULES_NAME = (OPTIONAL_KEYS.some((k) => RULES_DEFAULT[k]) ? null : rulesetName(RULES_DEFAULT)) ?? JSON.stringify(RULES_DEFAULT);

// The slower pace's numbers, with RULES='{"base":"tactical","pace":true}': PACE='{"capture":0.4,"bot":{"rest":30}}'
if (process.env.PACE) mergeKnobs(PACE, JSON.parse(process.env.PACE));
// The smaller scale's, with "small":true in RULES: SMALL='{"spear":0.75}'
if (process.env.SMALL) mergeKnobs(SMALL, JSON.parse(process.env.SMALL));
// Convert's numbers, with "convert":true in RULES: CONVERT='{"fee":0.4}'
if (process.env.CONVERT) Object.assign(CONVERT, JSON.parse(process.env.CONVERT));

// Tuning overrides, e.g. SUPPLY='{"upkeep":0.4}' node probe.mjs
if (process.env.SUPPLY) Object.assign(SUPPLY, JSON.parse(process.env.SUPPLY));
// Positioning rules (#467), e.g. POSITIONING='{"counter":0.5,"spearCloseDmg":0.7}'
if (process.env.POSITIONING) Object.assign(POSITIONING, JSON.parse(process.env.POSITIONING));
// Formation moves (#505), e.g. FORMATION='{"on":true}' (knobs as in constants.ts)
if (process.env.FORMATION) Object.assign(FORMATION, JSON.parse(process.env.FORMATION));
// Elbow room (#511), e.g. ELBOW='{"on":false}' or ELBOW='{"cap":[5,8,5,5,0]}'
if (process.env.ELBOW) Object.assign(ELBOW, JSON.parse(process.env.ELBOW));
// Outriders (#513), e.g. OUTRIDERS='{"on":false}' or OUTRIDERS='{"reach":300}'
if (process.env.OUTRIDERS) Object.assign(OUTRIDERS, JSON.parse(process.env.OUTRIDERS));
// Choose your start (#514): START_PICK='{"all":true}' gives every probe match picks (bots pick at random),
// '{"all":true,"proxy":1}' has the human proxy pick a Forge, '{"secs":5}' and '{"types":[0,1,2,3]}' set the rest
if (process.env.START_PICK) Object.assign(START_PICK, JSON.parse(process.env.START_PICK));
// Nest level rules (#460), e.g. LEVEL='{"handover":"capture"}'
if (process.env.LEVEL) Object.assign(LEVEL, JSON.parse(process.env.LEVEL));

// Bot difficulty overrides for one level, e.g. BOT='{"level":2,"openReserve":0}'
if (process.env.BOT) {
  const { level = 2, ...knobs } = JSON.parse(process.env.BOT);
  Object.assign(DIFFICULTY[level], knobs);
}
// Personality overrides, e.g. PERS='{"turtler":{"reserve":0.18}}'
if (process.env.PERS) {
  const all = JSON.parse(process.env.PERS) as Record<string, object>;
  for (const [p, knobs] of Object.entries(all)) Object.assign(PERSONALITY[p as keyof typeof PERSONALITY], knobs);
}
// FFA pile-on knobs, e.g. CROWD='{"k":2}'
if (process.env.CROWD) Object.assign(CROWD, JSON.parse(process.env.CROWD));
// Chokepoint play switches (#25), e.g. CHOKE='{"flank":false}'
if (process.env.CHOKE) Object.assign(CHOKE_BOT, JSON.parse(process.env.CHOKE));
// Bot flag knobs and switches (#403), e.g. FLAGS='{"teamCap":3}' or FLAGS='{"read":false}'
if (process.env.FLAGS) Object.assign(FLAG_BOT, JSON.parse(process.env.FLAGS));
// Bot Warp knobs (#407), e.g. WARPBOT='{"far":700}'
if (process.env.WARPBOT) Object.assign(WARP_BOT, JSON.parse(process.env.WARPBOT));
// Which dots of an attack bots Blink with, e.g. BLINKBOT='{"knot":150}'
if (process.env.BLINKBOT) Object.assign(BLINK_BOT, JSON.parse(process.env.BLINKBOT));
// Bots and the nest level drop (#460), e.g. LEVELBOT='{"expectDrop":true}'
if (process.env.LEVELBOT) Object.assign(LEVEL_BOT, JSON.parse(process.env.LEVELBOT));
// Power and splash numbers (#459), e.g. POWER='{"barragePerHit":6,"novaRadiusMax":120}',
// PIERCE='{"extra":4}' (Spear splash) or LINE='{"extra":5}' (the Piercing strain)
if (process.env.POWER) Object.assign(POWER, JSON.parse(process.env.POWER));
// Spear siege (#468), e.g. SPEAR_SIEGE='{"drain":0.01}'
if (process.env.SPEAR_SIEGE) Object.assign(SPEAR_SIEGE, JSON.parse(process.env.SPEAR_SIEGE));
// Attune and doctrine (#461), e.g. ATTUNE='{"on":true,"cost":25}' DOCTRINE='{"need":2}'
if (process.env.ATTUNE) Object.assign(ATTUNE, JSON.parse(process.env.ATTUNE));
if (process.env.DOCTRINE) Object.assign(DOCTRINE, JSON.parse(process.env.DOCTRINE));
// When bots attune (#461), e.g. ATTUNE_BOT='{"gain":0.6,"level2":9}'
if (process.env.ATTUNE_BOT) Object.assign(ATTUNE_BOT, JSON.parse(process.env.ATTUNE_BOT));
// Drawn walls, shelter and retype (#534), with RULES='{"base":"tactical","walls":true,"retype":true}':
// WALLS='{"hp":100,"shelter":{"gain":0.25,"ramp":30,"energy":0}}' (shelter replaces the whole object), RETYPE='{"control":0.5}', WALL_BOT='{"chance":0.5}'
if (process.env.WALLS) Object.assign(WALLS, JSON.parse(process.env.WALLS));
if (process.env.RETYPE) Object.assign(RETYPE, JSON.parse(process.env.RETYPE));
// The bots' late all-in, only with walls on, e.g. ALL_IN='{"every":0}' (off)
if (process.env.ALL_IN) Object.assign(ALL_IN, JSON.parse(process.env.ALL_IN));
if (process.env.WALL_BOT) Object.assign(WALL_BOT, JSON.parse(process.env.WALL_BOT));
if (process.env.PIERCE) Object.assign(TRAITS.pierce, JSON.parse(process.env.PIERCE));
if (process.env.LINE) Object.assign(STRAINS.line, JSON.parse(process.env.LINE));
// Unit stats and counters (#511): UNITS='{"1":{"dps":5.5}}' patches UNIT_STATS by kind,
// DVS='{"1":{"0":1.8}}' patches DAMAGE_VS[attacker][target], PACK='{"max":0.35}' the Swarmer pack bonus.
if (process.env.UNITS) for (const [k, p] of Object.entries(JSON.parse(process.env.UNITS))) Object.assign(UNIT_STATS[Number(k)], p);
if (process.env.DVS) for (const [k, row] of Object.entries(JSON.parse(process.env.DVS) as Record<string, Record<string, number>>)) for (const [t, v] of Object.entries(row)) (DAMAGE_VS[Number(k)] as number[])[Number(t)] = v;
if (process.env.PACK) Object.assign(TRAITS.pack, JSON.parse(process.env.PACK));
