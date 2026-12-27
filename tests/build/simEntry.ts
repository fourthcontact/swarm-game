// Entry of the build that prodSim.test.ts makes: the sim, with the walls code
// in a chunk loaded on first use, as the app has it.
export const loadPlaytest = (): Promise<unknown> => import('../../src/sim/playtestLoad');
export { Kind } from '../../src/sim/constants';
export { applyCommand } from '../../src/sim/commands';
export { ruleset } from '../../src/sim/rules';
export { createWorld } from '../../src/sim/setup';
export { fullHash } from '../../src/sim/snapshot';
export { step } from '../../src/sim/step';
export { spawnUnit, World } from '../../src/sim/world';
