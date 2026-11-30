// Hashes of generateMap over every form × layout × size × player count × keys
// × fortress (#318), one line per map. The golden copy is
// tests/fixtures/golden/mapdump.txt; regenerate it with
//   npx vite-node scripts/mapdump.ts > tests/fixtures/golden/mapdump.txt
import { mapDump } from './goldens';

console.log(mapDump().join('\n'));
