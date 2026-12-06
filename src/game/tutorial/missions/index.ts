import type { Mission } from '../types';
import { withPace } from '../maps';
import { BASICS } from './basics';
import { POWERS } from './powers';
import { ENDGAME } from './endgame';

/** Every tutorial mission in play order; a sped-up mission's setup goes through `brisk` (#207). */
export const MISSIONS: Mission[] = [...BASICS, ...POWERS, ...ENDGAME].map(withPace);
