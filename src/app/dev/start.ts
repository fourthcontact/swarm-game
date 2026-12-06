/** The dev scenes the URL flags open (#328), loaded only when one is asked for (#197). */

import { creatureGrid } from '../../ui/dev/creatures';
import { fortressGrid } from '../../ui/dev/fortressGrid';
import { mapGrid } from '../../ui/dev/mapGrid';
import { showPlaytests, startBench, startEventDemo, startHeartDemo, type DevContext } from './scenes';

export { showPlaytests };

/** Open the scene a dev flag asks for (index.ts's `wantsDevScene`). False: none, so the app shows the menu. */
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
