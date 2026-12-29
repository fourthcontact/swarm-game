import { tacticalCode } from '../sim/playtest';
import type { Rules } from '../sim/rules';
import { Lazy } from './lazy';

/** What a Tactical match needs beyond the main chunk (tactical.ts). The menu and a Tactical room load it ahead; a Rush match never waits for it. */
export const tacticalPart = new Lazy(() => import('./tactical'));
/** The varied maps alone (#456): all that Rush and the menu's battle need. */
export const variedPart = new Lazy(() => import('../sim/mapgen/varied'));

/** What a match with these rules needs, where lacksPlaytest says some of it isn't here. */
export const partFor = (rules: Rules | undefined): Lazy<unknown> => (tacticalCode(rules) ? tacticalPart : variedPart);
