// The `?pace` dev flag: Tactical matches you set up (a skirmish, or a room you
// host) play with the slower pace (src/sim/pace.ts). Peers in a room get the
// host's rules with the setup, and replays keep them. Its own module, apart from the
// other playtest flags, so parallel branches don't edit the same file.
import type { Rules } from '../sim/rules';

/** Is `?pace` in the page's address? False outside a browser. */
export function paceFlag(): boolean {
  return typeof location !== 'undefined' && new URLSearchParams(location.search).has('pace');
}

/**
 * `rules` with the slower pace when the flag is on, for Tactical only (Rush
 * stays as it is). Hold the line isn't given it: its waves keep their own clock.
 */
export function paceRules(rules: Rules, on = paceFlag()): Rules {
  return on && rules.positioning ? { ...rules, pace: true } : rules;
}
