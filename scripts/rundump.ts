// Hashes of campaign run maps (newRun) and their nodes' battle setups over a
// spread of seeds and difficulties (#318), one line per run. The golden copy is
// tests/fixtures/golden/rundump.txt; regenerate it with
//   npx vite-node scripts/rundump.ts > tests/fixtures/golden/rundump.txt
import { runDump } from './goldens';

console.log(runDump().join('\n'));
