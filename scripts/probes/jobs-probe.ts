// Unit jobs (#529), headless: 4-player Conquest FFAs of Hard bots (personalities
// rotated through the seats), played to the end or 15 minutes, under the probe
// rules (RULES). Prints the median match length, how often each job runs, and
// how player nests fall: in all, with no defender on the ring ("quiet"), to Spear
// siege, and capitals (with the median minute of the first).
// Usage: [RULES='{"jobs":true}'] [JOBS='{"door":false}'] npx vite-node scripts/probes/jobs-probe.ts [games=64] [sizes=medium] [difficulty=2]
// Games run on WORKERS threads (default 8, threads.ts).
import { CAVES, EVENTS, LAYOUT, RULES_NAME, TERRAIN } from '../env';
import { mapJobs } from './threads';
import { PERSONALITIES } from '../../src/sim/ai/bot/config';
import { JOBS, Kind, NEUTRAL, OUTRIDERS, TICK_HZ } from '../../src/sim/constants';
import { JOB_MARCH } from '../../src/sim/jobs';
import type { MapSize } from '../../src/sim/mapgen';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import type { World } from '../../src/sim/world';

const games = Number(process.argv[2] ?? 64);
const sizes = (process.argv[3] ?? 'medium').split(',') as MapSize[];
const difficulty = Number(process.argv[4] ?? 2);

interface Game {
  seed: number;
  size: MapSize;
  round: number;
}
interface Result {
  mins: number;
  capped: boolean;
  /** player nests knocked to unowned: all, with no defender within the ring + 40, by Spear siege, capitals */
  fell: number;
  quiet: number;
  sieged: number;
  capitals: number;
  /** minute the first capital fell, or -1 */
  firstCap: number;
  /** per second sampled: Shields on a Doorstop, Spears firing on the march, Spears alive */
  doors: number;
  marches: number;
  spears: number;
}

/** Does a unit of `team` stand within the nest's ring plus OUTRIDERS.guard? */
function defended(w: World, x: number, y: number, r: number, team: number): boolean {
  const R = (r + OUTRIDERS.guard) ** 2;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.teamOf[w.owner[i]] === team && (w.x[i] - x) ** 2 + (w.y[i] - y) ** 2 <= R) return true;
  return false;
}

function play(g: Game): Result {
  const w = createWorld({
    terrain: TERRAIN, caves: CAVES, layout: LAYOUT, events: EVENTS, seed: g.seed, size: g.size,
    players: [0, 1, 2, 3].map((i) => ({ faction: i, team: i, human: false, bot: { difficulty, personality: PERSONALITIES[(i + g.round) % 4] } })),
  });
  const r: Result = { mins: 0, capped: false, fell: 0, quiet: 0, sieged: 0, capitals: 0, firstCap: -1, doors: 0, marches: 0, spears: 0 };
  while (!w.over && w.tick < 15 * 60 * TICK_HZ) {
    step(w, []);
    for (const e of w.fx) {
      if (e.type !== 'neutralize' || e.prev < 0 || e.prev >= NEUTRAL) continue;
      const n = w.nests[e.nest];
      r.fell++;
      if (!defended(w, n.x, n.y, n.r, w.teamOf[e.prev])) r.quiet++;
      if (n.siegedAt === w.tick - 1 || n.siegedAt === w.tick) r.sieged++;
      if (n.capital) {
        r.capitals++;
        if (r.firstCap < 0) r.firstCap = w.tick / TICK_HZ / 60;
      }
    }
    w.fx = [];
    w.deaths = [];
    if (w.tick % TICK_HZ === 0)
      for (let i = 0; i < w.n; i++) {
        if (!w.alive[i] || w.owner[i] >= NEUTRAL) continue;
        if (w.kind[i] === Kind.Lancer) {
          r.spears++;
          if (w.job[i] === JOB_MARCH) r.marches++;
        } else if (w.kind[i] === Kind.Tank && w.job[i]) r.doors++;
      }
  }
  r.mins = w.tick / TICK_HZ / 60;
  r.capped = !w.over;
  return r;
}

const list: Game[] = Array.from({ length: games }, (_, k) => ({ seed: 7300 + k, size: sizes[k % sizes.length], round: Math.floor(k / sizes.length) % 4 }));
const res = await mapJobs(import.meta.url, list, play);

const med = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN;
};
const sum = (k: keyof Result) => res.reduce((a, r) => a + Number(r[k]), 0);
const secs = res.reduce((a, r) => a + r.mins * 60, 0);
const caps = res.filter((r) => r.firstCap >= 0).map((r) => r.firstCap);
console.log(`jobs-probe: ${games} games, ${sizes.join(',')}, difficulty ${difficulty}, rules ${RULES_NAME}, JOBS ${JSON.stringify({ door: JOBS.door, march: JOBS.march })}`);
console.log(`median length ${med(res.map((r) => r.mins)).toFixed(2)} min (${res.filter((r) => r.capped).length} capped)`);
console.log(`nests fallen per game ${(sum('fell') / games).toFixed(1)}: quiet ${(sum('quiet') / games).toFixed(1)}, to siege ${(sum('sieged') / games).toFixed(1)}; capitals ${(sum('capitals') / games).toFixed(2)} (games with one ${caps.length}, first at median ${med(caps).toFixed(2)} min)`);
console.log(`on a job, per second: Doorstop Shields ${(sum('doors') / secs).toFixed(2)}, Spears firing on the march ${(sum('marches') / secs).toFixed(2)} of ${(sum('spears') / secs).toFixed(1)} Spears`);
console.log('#json ' + JSON.stringify(res));
