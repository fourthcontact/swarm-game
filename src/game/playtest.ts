// The playtest dev flags: Tactical matches you set up (skirmish, or a room you
// host) play with drawn walls and retype on (`?walls`, #534), or at the slower
// pace (`?pace`, src/sim/pace.ts), or with Convert (`?convert`, src/sim/convert.ts). They work alone or together. Peers in a room get the
// host's rules with the setup, and replays keep them. `?groups` (#456) is another
// kind: group labels and steadier rally points (game/groups/), for this page alone.
import type { Rules } from '../sim/rules';

const inAddress = (flag: string): boolean => typeof location !== 'undefined' && new URLSearchParams(location.search).has(flag);

/** Is `?walls` in the page's address? False outside a browser. */
export const wallsFlag = (): boolean => inAddress('walls');
/** Is `?pace`? */
export const paceFlag = (): boolean => inAddress('pace');
/** Is `?convert`? */
export const convertFlag = (): boolean => inAddress('convert');
/** Is any flag on whose code loads on first use? */
export const playtestFlags = (): boolean => wallsFlag() || paceFlag() || convertFlag();
/** Is `?groups` (#456)? This page's orders and drawing only: no rule, so nothing travels with a setup. */
export const groupsFlag = (): boolean => inAddress('groups');

/** `rules` with the playtest rules on when their flags are, for Tactical only (Rush stays as it is). */
export function playtestRules(rules: Rules, on = wallsFlag(), convert = convertFlag()): Rules {
  if (!rules.positioning) return rules;
  return { ...rules, ...(on ? { walls: true, retype: true } : {}), ...(convert ? { convert: true } : {}) };
}

/**
 * `rules` with the slower pace when its flag is on, for Tactical only. Callers
 * leave out Hold the line: its waves keep their own clock.
 */
export function paceRules(rules: Rules, on = paceFlag()): Rules {
  return on && rules.positioning ? { ...rules, pace: true } : rules;
}

/** Load the walls, pace and Convert code (sim/playtest.ts): its own chunk. */
export const loadPlaytest = (): Promise<unknown> => import('../sim/playtestLoad');
