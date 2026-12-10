/**
 * Dev tools (#328): the URL flags that open a test scene instead of the menu,
 * and the console handle. See README > Development for the flags.
 */

// The scenes themselves (scenes.ts, start.ts) are their own chunk (#197): only this file is in the main one.
export { lagLink } from './lag';
// The perf overlay (overlay.ts) is its own chunk too (#493): main.ts loads it when wantsOverlay or the ` key asks.
export type { PerfOverlay } from './overlay';
export { netLog, StepTimer } from './netdebug';
export type { DevContext } from './scenes';

const SCENE_FLAGS = ['bench', 'eventdemo', 'creatures', 'fortress', 'maps', 'heart', 'playtest'];

/** Does the URL ask for the perf overlay (overlay.ts reads the same flags)? */
export const wantsOverlay = (q: URLSearchParams): boolean => ['debug', 'audiodebug'].some((f) => q.has(f));

/** Does the URL ask for a dev scene (start.ts) instead of the menu? */
export const wantsDevScene = (q: URLSearchParams): boolean => SCENE_FLAGS.some((f) => q.has(f));

/**
 * `window.swarm` (dev builds and `?debug`): the whole app, for poking at state
 * from the console. README > Development names `swarm.sfx`, `swarm.netLog()`
 * and `swarm.turnGaps()`; the rest is there but may move as flows leave main.ts.
 */
export function exposeApp(app: object): void {
  (window as unknown as { swarm: object }).swarm = app;
}
