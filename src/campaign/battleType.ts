import type { World } from '../sim/world';

/** The kinds of campaign battle that get a briefing. */
export type BattleType = 'conquest' | 'domination' | 'hold' | 'stronghold' | 'finale';
export const BATTLE_TYPES: readonly BattleType[] = ['conquest', 'domination', 'hold', 'stronghold', 'finale'];

/** Which kind of battle this world is, read from the sim (null: nothing to brief). */
export function battleType(w: World): BattleType | null {
  if (w.siege) return 'hold';
  if (w.heart) return 'finale';
  if (w.citadel >= 0) return 'stronghold';
  if (w.keys.length) return 'domination';
  if (w.bloomSurge) return 'conquest';
  return null;
}
