/**
 * The player's reduced-motion setting (#299), read fresh each time so a change applies at once.
 * One place for the check the debrief, defeat screen, picks, fades and run map share.
 */
export const stillMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
