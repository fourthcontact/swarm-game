/**
 * Time as the UI shows it (#323): one copy instead of one per screen.
 * Headless campaign code uses this too (`campaign/text.ts`), so keep it free of the DOM.
 */

import { TICK_HZ } from '../../sim/constants';

/** Whole seconds as m:ss. */
export const formatSecs = (secs: number): string => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

/** Sim ticks as m:ss, rounded down to the second. */
export const formatTime = (ticks: number): string => formatSecs(Math.floor(ticks / TICK_HZ));
