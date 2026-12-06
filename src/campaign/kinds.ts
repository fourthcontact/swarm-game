import { DOMINATION, KEYS, SURGE, TICK_HZ } from '../sim/constants';
import { SIEGE } from '../sim/modes/siege';
import type { RunNode } from './run';

/**
 * Conquest is won by wiping out every rival, or by holding this share of the
 * nests for the usual 30 s: without it, two rivals can turtle and stall the
 * battle (the run probe saw 11-15% of Normal × 2 battles hit its 15-minute cap).
 * Here, not in battle.ts, so the briefings in the main chunk don't load the battle code (#197).
 */
export const CONQUEST_SHARE = 0.8;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const HOLD_S = DOMINATION.ticks / TICK_HZ;
const EVERY = SIEGE.boonEvery === 2 ? 'other wave' : `${SIEGE.boonEvery} waves`;

/** Each battle kind's name. */
export const KIND_LABEL: Record<RunNode['kind'], string> = {
  // Not "camp" (#298): the camp is the shop that travels with your swarm.
  start: 'Start',
  conquest: 'Conquest',
  domination: 'Domination',
  hold: 'Hold the line',
  finale: "The Bloom's heart",
};

/** What each battle kind asks of you, in words: the node card and the battle briefings (#218) share it. */
export const KIND_TEXT: Record<RunNode['kind'], string> = {
  start: 'Where the run began.',
  conquest: `Wipe out every enemy, or hold ${pct(CONQUEST_SHARE)} of the nests for ${HOLD_S} seconds. After ${SURGE.after / 60} minutes, the Bloom surges in.`,
  domination: `Hold the most key nests to score. Hold them all for ${KEYS.points / TICK_HZ} seconds, or more than anyone for longer. Or wipe out every enemy.`,
  hold: `Keep your walled capital until the clock runs out. Take the Bloom's field nests to shrink its waves. Every ${EVERY}, pick a boon.`,
  finale: "The final battle. The Bloom's nests shield its heart: take them all, then kill the heart to end the run.",
};
/** A stronghold's Conquest or Domination keeps the plain share rules (#87: no key nests, no surge). */
export const FORT_TEXT: Partial<Record<RunNode['kind'], string>> = {
  conquest: `Wipe out every enemy, or hold ${pct(CONQUEST_SHARE)} of the nests for ${HOLD_S} seconds.`,
  // A stronghold's Domination is played to the Conquest share (nodeSetup's domShare).
  domination: `Wipe out every enemy, or hold ${pct(CONQUEST_SHARE)} of the nests for ${HOLD_S} seconds.`,
};
