/**
 * `?positioning` (#467): set the positioning rules for a playtest. They are on
 * by default; `?positioning=off` turns them all off to compare, `?positioning`
 * alone gives the approved set, and `?positioning=counter:0.5,spear:0.7,taunt:40`
 * sets each one.
 * It changes the sim on this page only, so in a room every player needs the
 * same flag or the match desyncs.
 */
import { POSITIONING } from '../../sim/constants';

/** The approved set, as measured in the #467 PR (also the defaults). */
export const PROPOSED = { counter: 0.5, spearCloseDmg: 0.7 } as const;

/** Every rule off: the game before #467. */
export const OFF = { tauntRange: 0, counter: 0, spearClose: 30, spearCloseDmg: 1 } as const;

/** Read the flag's value into POSITIONING. null (no flag) leaves it alone. Returns the settings it applied. */
export function applyPositioning(flag: string | null): Partial<typeof POSITIONING> | null {
  if (flag === null) return null;
  const set: Partial<typeof POSITIONING> = flag === '' ? { ...PROPOSED } : flag === 'off' ? { ...OFF } : {};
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
