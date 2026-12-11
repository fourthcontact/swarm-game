// Shared probe options from the environment, e.g. TERRAIN=standard CAVES=full EVENTS=normal npx vite-node scripts/probes/balance.ts
import { LEVEL, POWER, STRAINS, SUPPLY, TRAITS } from '../src/sim/constants';
import { CHOKE_BOT, CROWD, DIFFICULTY, PERSONALITY } from '../src/sim/ai/bot';
import { BLOB_BOT, BLOB_MASS, BLOB_PERSONALITY, FLAG_BOT, LEVEL_BOT, WARP_BOT } from '../src/sim/ai/bot/config';
import type { CaveLevel, EventLevel, MapLayout, TerrainLevel } from '../src/sim/mapgen';

export const TERRAIN = (process.env.TERRAIN ?? 'none') as TerrainLevel;
export const EVENTS = (process.env.EVENTS ?? 'off') as EventLevel;
export const CAVES = (process.env.CAVES ?? 'off') as CaveLevel;
/** map layout (#38), e.g. LAYOUT=clusters; default: picked by the seed */
export const LAYOUT = (process.env.LAYOUT ?? 'random') as MapLayout | 'random';

// Tuning overrides, e.g. SUPPLY='{"upkeep":0.4}' node probe.mjs
if (process.env.SUPPLY) Object.assign(SUPPLY, JSON.parse(process.env.SUPPLY));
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
// Power and splash numbers (#459), e.g. POWER='{"barragePerHit":6,"novaRadiusMax":120}',
// PIERCE='{"extra":4}' (Spear splash) or LINE='{"extra":5}' (the Piercing strain)
if (process.env.POWER) Object.assign(POWER, JSON.parse(process.env.POWER));
if (process.env.PIERCE) Object.assign(TRAITS.pierce, JSON.parse(process.env.PIERCE));
if (process.env.LINE) Object.assign(STRAINS.line, JSON.parse(process.env.LINE));
// Bots and the nest level drop (#460), e.g. LEVELBOT='{"expectDrop":true}'
if (process.env.LEVELBOT) Object.assign(LEVEL_BOT, JSON.parse(process.env.LEVELBOT));
// The bot blob plan (#487): its knobs, e.g. BLOBBOT='{"counter":1.5}'; its mass by
// difficulty index, e.g. BLOBMASS='{"2":1,"3":1}' (Hard and Brutal, all of the
// spare army); and by personality, e.g. BLOBPERS='{"turtler":0}'.
if (process.env.BLOBBOT) {
  const k = JSON.parse(process.env.BLOBBOT) as Record<string, unknown>;
  // An unknown key would make an A/B run's two arms identical without a word.
  for (const key of Object.keys(k)) if (!(key in BLOB_BOT)) throw new Error(`BLOBBOT: unknown knob ${key}`);
  Object.assign(BLOB_BOT, k);
}
if (process.env.BLOBMASS) for (const [d, m] of Object.entries(JSON.parse(process.env.BLOBMASS) as Record<string, number>)) BLOB_MASS[Number(d)] = m;
if (process.env.BLOBPERS) Object.assign(BLOB_PERSONALITY, JSON.parse(process.env.BLOBPERS));
