/**
 * The tutorial (#17): five short missions on hand-authored maps that grow in
 * complexity as ideas are introduced, about ten minutes in all, then a real
 * 1v1 (`missions/`). Missions are plain data plus step checks that read the world and the
 * player's orders, so a headless test can play every one to the end.
 */
// Progress (#329) is in `progress.ts`.

export type { Lock, Hint, StepCtx, Step, Mission } from './types';
export { BRISK, brisk } from './maps';
export { same } from './helpers';
export { MISSIONS } from './missions';
export { MissionRun } from './run';
export * from './progress';
