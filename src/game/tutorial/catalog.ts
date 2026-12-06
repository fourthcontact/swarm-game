/**
 * The tutorial's missions by id and title, in play order (#197). The menu and
 * the HUD need only these, so they stay in the main chunk while the mission
 * scripts (`missions/`) load when the tutorial opens. A test keeps this list
 * in step with `MISSIONS`.
 */
export const MISSION_LIST: readonly { readonly id: string; readonly title: string }[] = [
  { id: 'move', title: 'First steps' },
  { id: 'rally', title: 'Rally and nest types' },
  { id: 'fight', title: 'First fight' },
  { id: 'nestpowers', title: 'Nest powers' },
  { id: 'powers', title: 'Grow stronger' },
  { id: 'domination', title: 'Domination' },
  { id: 'final', title: 'First real match' },
];
