// Stronghold battles (#100), headless: the human proxy against each run's first
// stronghold, fortified and the same node without walls. A sanity probe for #68.
// Usage: [RUSH=1] [SIZE=14] npx vite-node scripts/probes/stronghold-probe.ts [seeds]
// Games run on WORKERS threads (default 8, threads.ts).
import { mapJobs } from './threads';
import { nodeSetup } from '../../src/campaign/battle';
import { newRun } from '../../src/campaign/run';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { TICK_HZ } from '../../src/sim/constants';
import { Proxy } from '../../src/proxy/proxy';
const N = Number(process.argv[2] ?? 8);
/** RUSH=1: the proxy goes for the citadel from the first second (the early cheese) */
const rush = !!process.env.RUSH;
/** SIZE=n: each brood's size (a late run brings bigger ones) */
const SIZE = Number(process.env.SIZE ?? 14);
/** One battle, fortified or plain: whether the proxy won, how it ended and its report row. */
function playOne({ k, fort }: { k: number; fort: boolean }) {
  const run = newRun(`hold-probe-${k}`, 0, 'swarm', 0);
  const w0 = run.warlords![0];
  for (const b of run.broods) b.size = b.cap = SIZE;
  const setup = nodeSetup(run, w0.stronghold, run.broods.map((b) => b.id));
  if (!fort) { delete setup.stronghold; for (const p of setup.players) if (p.bot) delete p.bot.citadel; }
  const w = createWorld(setup);
  const proxy = new Proxy(run.color, { skill: 1, citadelBlob: rush ? 1 : undefined });
  while (!w.over && w.tick < 12 * 60 * TICK_HZ) { step(w, proxy.think(w)); w.fx = []; w.deaths = []; }
  const won = w.over && w.winnerTeam === w.teamOf[run.color];
  return { fort, won, citadel: w.winReason === 'citadel', row: `seed ${k} ${fort ? 'fort ' : 'plain'} d${run.nodes[w0.stronghold].difficulty} r${setup.players.length - 1} ${w0.trait.padEnd(11)} ${won ? 'WIN ' : 'loss'} ${w.winReason || '-'} ${Math.round(w.tick / TICK_HZ)}s` };
}
const played = await mapJobs(import.meta.url, Array.from({ length: N * 2 }, (_, i) => ({ k: i >> 1, fort: i % 2 === 0 })), playOne);
let wins = 0, plainWins = 0, cit = 0;
for (const r of played) {
  if (r.fort) { wins += +r.won; if (r.citadel) cit++; } else plainWins += +r.won;
}
console.log(played.map((r) => r.row).join('\n'));
console.log(`fortified ${wins}/${N} (citadel ${cit}), plain ${plainWins}/${N}`);
