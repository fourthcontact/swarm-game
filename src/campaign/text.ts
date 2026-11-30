/**
 * The run screens' words (#298), kept out of the DOM code so tests can read them. One name per
 * thing (docs/campaign.md, Words): a territory is a point on the map, your swarm is your force on
 * it, a brood is one of its squads, the camp is where you spend biomass.
 */
import { KIND_NAME, type BroodEvent } from './broods';
import { FORT_TEXT, KIND_TEXT } from './kinds';
import type { RunNode } from './run';
import { formatSecs } from '../ui/common/format';

export const HUB_INTRO = "Cross a living map to the Bloom's heart. The Bloom swallows territory behind you, so keep moving.";
export const SEED_HINT = 'Leave the seed blank for a random run, or type one to replay a map.';
export const BRIEFS_TITLE = 'Explain each kind of battle again';
export const MAP_HINT = 'Tap a highlighted territory next to your swarm. Drag to look around.';
export const CAMP_TITLE = 'The camp: heal, grow and unlock with biomass';
export const REWARDS_EMPTY = "No run-wide rewards yet. Strains show on their brood's card.";
export const STARTER_TITLE = 'Choose your broods';
export const STARTER_HINT = 'Your first broods. Unlock the rest at the camp with biomass.';

/** Cornered (#253): a retry is the only way on, so spending its price ends the run. */
export const campWarning = (keep: number): string =>
  `🔒 Your only route is a sealed territory. Keep <b>${keep} biomass</b> to retry it, or the Bloom takes your swarm.`;

/** The territory card's Enemies row. */
export const enemiesText = (count: number): string => `${count} ${count === 1 ? 'enemy' : 'enemies'}`;
export const HOLD_ENEMIES = "The Bloom: its field nests make its waves bigger";

/** A walled map's ground (Hold the line and strongholds, #67). */
export const walledText = (style: string): string => `Walled (${style})`;

export const siegeText = (seconds: number, every: number, size: number): string =>
  `Hold ${formatSecs(seconds)} · a wave every ${every}s, from ${size} strong`;

export const keyNestsText = (keys: number, sealSecs: number, guards: number): string =>
  `${keys}, ringed in gold · sealed for ${sealSecs === 60 ? 'the first minute' : `${sealSecs}s`} · ${guards}% more guards`;

export const strongholdText = (rarePct: number, trophy: string): string => `Breaks the domain · ${rarePct}% rare rewards · trophy: ${trophy}`;

/** A rescue on the Reward row (#134): with the roster full it's a swap. */
export const rescueText = (kind: number, full: boolean): string =>
  full ? ` · a ${KIND_NAME[kind]} brood to swap in (roster full)` : ` · rescue a ${KIND_NAME[kind]} brood`;

export const checkpointText = (used: boolean): string => (used ? 'Already used' : 'Saves the run here, once');

/** The card's line on what wins: a stronghold's citadel first, then the plain rules. */
export function winText(kind: RunNode['kind'], stronghold: boolean): string {
  if (!stronghold) return KIND_TEXT[kind];
  const plain = FORT_TEXT[kind] ?? KIND_TEXT[kind];
  return `Take the warlord's citadel to win, even with enemies left. Or: ${plain.charAt(0).toLowerCase()}${plain.slice(1)}`;
}

/** What a battle did to a brood, after its name. */
export const EVENT_TEXT: Record<BroodEvent['what'], (e: BroodEvent) => string> = {
  grew: (e) => `grew to ${e.size}`,
  shrank: (e) => `came back with ${e.size}`,
  held: (e) => `held at ${e.size}`,
  wounded: (e) => `is wounded, down to ${e.size}: it sits out the next battle`,
  died: () => 'was wiped out',
  rescued: (e) => `joins you: a ${KIND_NAME[e.kind]} brood of ${e.size}`,
  veteran: () => 'is now veteran ★: its dots start tougher',
  recovered: () => 'has recovered',
};
