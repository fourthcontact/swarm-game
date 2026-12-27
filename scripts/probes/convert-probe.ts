// Convert (src/sim/convert.ts): is a batch worth its fee in the next fight?
// Usage: npx vite-node scripts/probes/convert-probe.ts [trials]
// Your army meets an equal one in the open, as it is and again after `BATCHES` batches (default 1,2) of each kind
// into each nest type. Both sides give move orders onto each other every 2 s. A cell is how much more of the starting
// spawn time you keep than the enemy does (-1..1), less the same without converting: above 0 the batch paid.
// ARMY='[40,14,10,14]' and FOES='{"Shield wall":[10,30,8,0]}' are dots by Swarmer, Shield, Spear, Raider.
// CONVERT='{"fee":0}' changes its numbers; RULES picks the rules (default Tactical at the slower pace).
import { RULES_DEFAULT, RULESETS } from '../../src/sim/rules';
import '../env';
import type { Command } from '../../src/sim/commands';
import { NEST_KIND, TICK_HZ, UNIT_STATS } from '../../src/sim/constants';
import { CONVERT, convertWorth } from '../../src/sim/convert';
import '../../src/sim/playtestLoad';
import { step } from '../../src/sim/step';
import { spawnUnit, World } from '../../src/sim/world';

type Army = number[];
const N = Number(process.argv[2] ?? 40);
const ARMY: Army = JSON.parse(process.env.ARMY ?? '[40,14,10,14]');
const FOES: Record<string, Army> = JSON.parse(process.env.FOES ?? '{"mirror":[40,14,10,14],"Swarmers":[110,0,0,0],"Shields":[20,36,0,0],"Spears":[20,0,58,0],"Raiders":[20,6,0,110]}');
const BATCHES = (process.env.BATCHES ?? '1,2').split(',').map(Number);
const NAMES = UNIT_STATS.map((s) => s.name);
const worth = (a: Army) => a.reduce((t, n, k) => t + n * UNIT_STATS[k].interval, 0);

/** The army after `b` batches of `from` into `to`, or null when it hasn't the dots for them. */
function converted(a: Army, from: number, to: number, b: number): Army | null {
  const most = Math.floor(CONVERT.batch / UNIT_STATS[from].interval + 1e-6);
  const take = Math.min(a[from], most * b);
  if (take <= most * (b - 1)) return null;
  const out = [...a];
  out[from] -= take;
  out[to] += Math.floor((take * convertWorth(from)) / UNIT_STATS[to].interval + 1e-6);
  return out;
}

function fight(a: Army, b: Army, seed: number): number {
  const w = new World(seed, 1000, 600);
  w.endless = true;
  w.rules = process.env.RULES ? { ...RULES_DEFAULT } : { ...RULESETS.tactical, pace: true };
  for (const f of [0, 1]) (w.factions[f].active = true), w.setTeam(f, f);
  // swap seats every trial
  const sides = seed % 2 ? [b, a] : [a, b];
  sides.forEach((army, f) => {
    let i = seed * 7;
    army.forEach((n, k) => {
      for (let m = 0; m < n; m++, i++) spawnUnit(w, f, k, (f ? 760 : 180) + ((i * 13) % 60), 200 + ((i * 37) % 200), f ? 790 : 210, 300, 60);
    });
  });
  const left = (f: number) => {
    let v = 0;
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === f) v += UNIT_STATS[w.kind[i]].interval;
    return v;
  };
  while (w.tick < 150 * TICK_HZ && w.unitCount[0] && w.unitCount[1]) {
    const out: Command[] = [];
    if (w.tick % (2 * TICK_HZ) === 0) for (const p of [0, 1]) {
      const units: number[] = [];
      let x = 0, y = 0, k = 0;
      for (let i = 0; i < w.n; i++) if (w.alive[i]) w.owner[i] === p ? units.push(w.uid[i]) : ((x += w.x[i]), (y += w.y[i]), k++);
      out.push({ t: 'move', p, units, x: x / k, y: y / k, nest: -1 });
    }
    step(w, out);
    w.fx.length = w.deaths.length = 0;
  }
  const m = left(0) - left(1);
  return seed % 2 ? -m : m;
}
/** what `a` keeps more than `b` after a fight, as a share of ARMY's worth */
const margin = (a: Army, b: Army) => {
  let t = 0;
  for (let s = 0; s < N; s++) t += fight(a, b, 500 + s);
  return t / N / worth(ARMY);
};

console.log(`Army ${ARMY.join('/')} (${worth(ARMY).toFixed(0)} s), fee ${CONVERT.fee}, ${N} fights a cell`);
const foes = Object.entries(FOES);
console.log(`| batch | ${foes.map(([n, a]) => `v ${n} (${worth(a).toFixed(0)} s)`).join(' | ')} |\n|${'---|'.repeat(foes.length + 1)}`);
const before = foes.map(([, f]) => margin(ARMY, f));
console.log(`| none | ${before.map((v) => v.toFixed(2)).join(' | ')} |`);
for (const b of BATCHES) for (const to of [0, 1, 2, 3].map((t) => NEST_KIND[t])) for (const from of [0, 1, 2, 3]) {
  const a = from === to ? null : converted(ARMY, from, to, b);
  if (a) console.log(`| ${b}x ${NAMES[from]} to ${NAMES[to]} | ${foes.map(([, f], i) => { const d = margin(a, f) - before[i]; return `${d > 0 ? '+' : ''}${d.toFixed(2)}`; }).join(' | ')} |`);
}
