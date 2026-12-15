/**
 * `?positioning` (#467): turn on the proposed positioning rules for a
 * playtest, while they stay off by default. `?positioning` alone gives the
 * proposed set; `?positioning=counter:0.5,spear:0.7,taunt:40` sets each one.
 * It changes the sim on this page only, so in a room every player needs the
 * same flag or the match desyncs.
 */
import { POSITIONING } from '../../sim/constants';

/** The proposed set, as measured in the #467 PR. */
export const PROPOSED = { counter: 0.5, spearCloseDmg: 0.7 } as const;

/** Read the flag's value into POSITIONING. null (no flag) leaves it alone. Returns the settings it applied. */
export function applyPositioning(flag: string | null): Partial<typeof POSITIONING> | null {
  if (flag === null) return null;
  const set: Partial<typeof POSITIONING> = flag === '' ? { ...PROPOSED } : {};
  for (const part of flag.split(',')) {
    const [key, raw] = part.split(':');
    const v = Number(raw);
    if (!raw || !Number.isFinite(v)) continue;
    if (key === 'counter') set.counter = v;
    else if (key === 'spear') set.spearCloseDmg = v;
    else if (key === 'close') set.spearClose = v;
    else if (key === 'taunt') set.tauntRange = v;
  }
  Object.assign(POSITIONING, set);
  return set;
}
