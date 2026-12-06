/**
 * Dev tools (#328): the URL flags that open a test scene instead of the menu,
 * and the console handle. See README > Development for the flags.
 */

import { creatureGrid } from '../../ui/dev/creatures';
import { fortressGrid } from '../../ui/dev/fortressGrid';
import { mapGrid } from '../../ui/dev/mapGrid';
import { showPlaytests, startBench, startEventDemo, startHeartDemo, type DevContext } from './scenes';

export { lagLink } from './lag';
export { PerfOverlay } from './overlay';
export { netLog, StepTimer } from './netdebug';
export { showPlaytests, type DevContext } from './scenes';

/** Open the scene a dev flag asks for. False: no dev flag, so the app shows the menu. */
export function devStart(app: DevContext, q: URLSearchParams): boolean {
  const bench = Number(q.get('bench'));
  if (bench > 0) startBench(app, bench);
  else if (q.has('eventdemo')) startEventDemo(app);
  else if (q.has('creatures')) app.setScreen(creatureGrid());
  else if (q.has('fortress')) app.setScreen(fortressGrid());
  else if (q.has('maps')) app.setScreen(mapGrid((setup) => app.startGame(setup, { scenario: 'maps (dev)' })));
  else if (q.has('heart')) startHeartDemo(app, Number(q.get('heart')) || 0);
  else if (q.has('playtest')) showPlaytests(app);
  else return false;
  return true;
}

/**
 * `window.swarm` (dev builds and `?debug`): the whole app, for poking at state
 * from the console. README > Development names `swarm.sfx`, `swarm.netLog()`
 * and `swarm.turnGaps()`; the rest is there but may move as flows leave main.ts.
 */
export function exposeApp(app: object): void {
  (window as unknown as { swarm: object }).swarm = app;
}
