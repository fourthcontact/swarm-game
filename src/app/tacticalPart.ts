import { Lazy } from './lazy';

/** What a Tactical match needs beyond the main chunk (tactical.ts). The menu and a Tactical room load it ahead; a Rush match never waits for it. */
export const tacticalPart = new Lazy(() => import('./tactical'));
