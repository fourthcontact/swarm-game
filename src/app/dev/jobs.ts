/**
 * `?jobs` (#529): Tactical matches started on this page play with unit jobs
 * (Doorstop and Fire on the march), to playtest them before they are on.
 * `?jobs=door` or `?jobs=march` plays with that one only. The rule travels in
 * the match setup, so a room follows its host's flag; the one-job choice is
 * this page's own, so in a room every player needs the same flag for it.
 */
import { JOBS } from '../../sim/constants';
import { RULESETS, type Rules } from '../../sim/rules';

/** Read the flag. null (no flag) leaves everything alone. Returns whether it turned jobs on. */
export function applyJobs(flag: string | null): boolean {
  if (flag === null || flag === 'off') return false;
  (RULESETS.tactical as Rules).jobs = true;
  if (flag === 'door') JOBS.march = false;
  if (flag === 'march') JOBS.door = false;
  return true;
}
