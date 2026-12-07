/** Names for map and bot settings (#323), shared by the menus, the lobby and the campaign cards. Types only from the sim, so this stays light. */

import type { Personality } from '../../sim/ai/bot/config';
import type { CaveLevel, MapLayout, MapSize, TerrainLevel } from '../../sim/mapgen';

export const SIZE_LABEL: Record<MapSize, string> = { small: 'Small', medium: 'Medium', large: 'Large', giant: 'Giant' };
/** Team names by index: one per seat, A to L (#389). */
export const TEAM_LETTERS = 'ABCDEFGHIJKL';
/** A team's letter, or ? past the last. */
export const teamLetter = (t: number) => TEAM_LETTERS[t] ?? '?';
export const CAVE_LABEL: Record<CaveLevel, string> = { off: 'Open', belt: 'Cave belt', full: 'Caves' };
export const TERRAIN_LABEL: Record<TerrainLevel, string> = { none: 'No terrain', light: 'Light terrain', standard: 'Terrain', heavy: 'Heavy terrain' };
export const PERSONALITY_LABEL: Record<Personality | 'random', string> = {
  random: 'Random',
  rusher: 'Rusher',
  turtler: 'Turtler',
  expander: 'Expander',
  opportunist: 'Opportunist',
};
export const LAYOUT_LABEL: Record<MapLayout | 'random', string> = { random: 'Random', classic: 'Classic', open: 'Open center', core: 'Core', clusters: 'Clusters', lanes: 'Lanes', sides: 'Sides', strip: 'Strip', hubs: 'Hubs', rim: 'Rim' };
