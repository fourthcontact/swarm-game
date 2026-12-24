// Re-run recorded matches headlessly and check each lands on its recorded hash.
// Usage: npx vite-node scripts/replay/replay.ts swarm-recordings-2026-10-25.json [...]
// Replays only reproduce on the build that recorded them; others are reported, not failed.
// Work runs on WORKERS threads (default 8, ../probes/threads.ts).
// walls matches (#534) need the walls code
import '../../src/sim/playtestLoad';
import { mapJobs } from '../probes/threads';
import { replay } from '../../src/game/replay/replay';
import { TICK_HZ } from '../../src/sim/constants';
import { currentBuild, label, loadRecordings } from './recordings';

const recs = loadRecordings(process.argv.slice(2));
const here = currentBuild();
let bad = 0;
/** One recording: does it land on its hash, and how long it took. */
function replayOne(i: number) {
  const t0 = performance.now();
  const out = replay(recs[i]);
  return { ok: out.ok, partial: out.partial, ms: performance.now() - t0 };
}
const done = await mapJobs(import.meta.url, recs.map((_, i) => i), replayOne);
console.log(`${recs.length} recordings, current build ${here}`);
recs.forEach((r, i) => {
  const { ok, partial, ms } = done[i];
  const same = r.build === here;
  // joined part way (#524): the log can't be re-run from the start
  const verdict = partial ? `partial (log from tick ${r.from})` : ok ? 'ok' : same ? 'MISMATCH' : `differs (recorded on ${r.build})`;
  if (!ok && !partial && same) bad++;
  const mins = (r.end.tick / TICK_HZ / 60).toFixed(1);
  console.log(`${r.date.slice(0, 16)}  ${label(r).padEnd(20)} ${r.end.reason.padEnd(8)} ${mins.padStart(5)}m  ${String(r.log.length).padStart(5)} cmds  ${verdict}  (${ms.toFixed(0)} ms)`);
});
if (bad) {
  console.log(`${bad} replay(s) diverged on their own build: the sim is not deterministic (#26)`);
  process.exit(1);
}
