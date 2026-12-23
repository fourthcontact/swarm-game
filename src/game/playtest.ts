// The `?walls` dev flag (#534): Tactical matches you set up (skirmish, or a
// room you host) play with drawn walls and retype on. Peers in a room get the
// host's rules with the setup, and replays keep them.
import type { Rules } from '../sim/rules';

/** Is `?walls` in the page's address? False outside a browser. */
export function wallsFlag(): boolean {
  return typeof location !== 'undefined' && new URLSearchParams(location.search).has('walls');
}

/** `rules` with the playtest rules on when the flag is, for Tactical only (Rush stays as it is). */
export function playtestRules(rules: Rules, on = wallsFlag()): Rules {
  return on && rules.positioning ? { ...rules, walls: true, retype: true } : rules;
}

/** Load the walls code (#534, sim/playtest.ts): its own chunk. */
export const loadPlaytest = (): Promise<unknown> => import('../sim/playtestLoad');
