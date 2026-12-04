// Hashes of generateMap over every form × layout × size × player count × keys
// × fortress (#318), one line per map. The golden copy is
// tests/fixtures/golden/mapdump.txt; regenerate it with
//   npx vite-node scripts/mapdump.ts > tests/fixtures/golden/mapdump.txt
// `mapdump.ts 2/4` prints only part 2 of 4: every 4th map, starting with the
// 2nd. CI runs the parts at once and interleaves them back into the whole dump
// with `paste -d '\n'`. That needs equal parts: the map count is a multiple of
// 60 (3 sizes × 5 player counts × 2 × 2, plus 120 giant ones), so any part
// count dividing 60 works.
import { mapDump } from './goldens';

const arg = process.argv[2];
const m = arg ? /^(\d+)\/(\d+)$/.exec(arg) : null;
if (arg && (!m || +m[1] < 1 || +m[1] > +m[2] || 60 % +m[2])) {
  console.error(`usage: mapdump.ts [part/parts], parts dividing 60; got ${arg}`);
  process.exit(1);
}
console.log((m ? mapDump(+m[2], +m[1] - 1) : mapDump()).join('\n'));
