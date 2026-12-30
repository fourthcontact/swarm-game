// Spears and their counters in Tactical (#456): staged fights between armies that took the same nest time to make,
// for any number of rule changes side by side.
// Usage: npx vite-node scripts/probes/spear-probe.ts [fights per cell]
//   VARS='{"now":{},"splash":{"pierce":{"damage":0.2}},"charge":{"pace":{"trial":{"charge":{"speed":1}}}}}'
//     each row's changes: pace (PACE), small (SMALL), pierce (TRAITS.pierce), pos (POSITIONING), units (UNIT_STATS by kind);
//     "rules":"old" plays Tactical before the pace and the small scale
//   PAIRS=spear:swarm,...  army A against army B (MIX below)   BUDGET=120  seconds of one nest's work a side
//   T0=0,1200  match clocks to fight at (s)   MODE=meet (both march) or hold (B stands)   BYCOUNT=80  equal dots instead
//   JSON=out.json   WORKERS=8
// Cells: A's win rate, and what A keeps less what B keeps, in points of its starting value.
import { mainThread, mapJobs } from './threads';
import { mergeKnobs } from '../env';
import { writeFileSync } from 'node:fs';
import type { Command } from '../../src/sim/commands';
import { POSITIONING, TICK_HZ, TRAITS, UNIT_STATS } from '../../src/sim/constants';
import { PACE } from '../../src/sim/pace';
import { SMALL } from '../../src/sim/small';
import { ruleset } from '../../src/sim/rules';
import { step } from '../../src/sim/step';
import { spawnUnit, World } from '../../src/sim/world';

/** shares of the army's nest time: Swarmer, Shield, Spear, Raider */
const MIX: Record<string, number[]> = {
  swarm: [1, 0, 0, 0], shield: [0, 1, 0, 0], spear: [0, 0, 1, 0], raid: [0, 0, 0, 1], blob: [0.4, 0.2, 0.2, 0.2],
  shsp: [0, 0.5, 0.5, 0], swsh: [0.5, 0.5, 0, 0], nosp: [0.5, 0.25, 0, 0.25], bots: [0.22, 0.5, 0.2, 0.08],
};
interface Vary { pace?: object; small?: object; pierce?: object; pos?: object; units?: object; rules?: string }
const N = Number(process.argv[2] ?? 40), BUDGET = Number(process.env.BUDGET ?? 120), COUNT = Number(process.env.BYCOUNT ?? 0), HOLD = process.env.MODE === 'hold';
const VARS = JSON.parse(process.env.VARS ?? '{"now":{}}') as Record<string, Vary>;
const PAIRS = (process.env.PAIRS ?? 'spear:swarm,spear:raid,spear:shield,shield:swarm,swarm:raid,shsp:blob,swsh:blob,nosp:blob,spear:blob').split(',');
const T0 = (process.env.T0 ?? '0,1200').split(',').map(Number);
const TABLES = { pace: PACE, small: SMALL, pierce: TRAITS.pierce, pos: POSITIONING, units: UNIT_STATS };
const DEFAULTS = JSON.stringify(TABLES);

function fight(v: Vary, pair: string, t0: number, seed: number): number {
  mergeKnobs(TABLES, JSON.parse(DEFAULTS));
  const { rules, ...knobs } = v;
  mergeKnobs(TABLES, knobs);
  const w = new World(seed, 900, 560);
  Object.assign(w.rules, ruleset('tactical'), { startPick: false }, rules === 'old' ? {} : { pace: true, small: true, gaps: true });
  w.endless = true;
  w.tick = t0 * TICK_HZ;
  const [a, b] = pair.split(':').map((k) => MIX[k]), flip = seed % 2, start = [0, 0], cnt = [0, 0];
  for (const f of [0, 1]) { w.factions[f].active = true; w.setTeam(f, f); }
  for (const f of [0, 1]) {
    const mix = f === flip ? a : b, x = f ? 560 : 300;
    for (let k = 0, i = 0; k < 4; k++) {
      const n = Math.round(COUNT ? COUNT * mix[k] : (BUDGET * mix[k]) / UNIT_STATS[k].interval);
      for (let m = 0; m < n; m++, i++) {
        spawnUnit(w, f, k, x + ((i * 13) % 40), 235 + ((i * 37 + seed * 11) % 90), x + 20, 280, 40);
        start[f] += UNIT_STATS[k].interval;
        cnt[f]++;
      }
    }
  }
  for (let t = 0; t < 240 * TICK_HZ && w.unitCount[0] > 0.1 * cnt[0] && w.unitCount[1] > 0.1 * cnt[1]; t++) {
    const orders: Command[] = [];
    if (t % (2 * TICK_HZ) === 0) for (const f of [0, 1]) {
      if (HOLD && f !== flip) continue;
      let sx = 0, sy = 0, n = 0;
      const units: number[] = [];
      for (let i = 0; i < w.n; i++) if (w.alive[i]) { if (w.owner[i] === f) units.push(w.uid[i]); else { sx += w.x[i]; sy += w.y[i]; n++; } }
      if (n && units.length) orders.push({ t: 'move', p: f, units, x: sx / n, y: sy / n, nest: -1 });
    }
    step(w, orders);
    w.fx = [];
    w.deaths = [];
  }
  const left = [0, 0];
  for (let i = 0; i < w.n; i++) if (w.alive[i]) left[w.owner[i]] += UNIT_STATS[w.kind[i]].interval;
  return left[flip] / start[flip] - left[1 - flip] / start[1 - flip];
}

const jobs = Object.keys(VARS).flatMap((v) => T0.flatMap((t0) => PAIRS.flatMap((p) => Array.from({ length: N }, (_, g) => ({ v, t0, p, g })))));
const res = await mapJobs(import.meta.url, jobs, (j) => fight(VARS[j.v], j.p, j.t0, 900 + j.g));
if (mainThread) {
  console.log(`${N} fights a cell, ${COUNT ? `${COUNT} dots` : `${BUDGET} s of nest time`} a side, ${HOLD ? 'B stands' : 'both march'}. A's win rate (A keeps less B keeps, points)`);
  const wide = Math.max(...Object.keys(VARS).map((v) => v.length)) + 7;
  const out: Record<string, unknown> = {};
  let at = 0;
  console.log(''.padEnd(wide) + PAIRS.map((p) => p.padEnd(13)).join(''));
  for (const v of Object.keys(VARS)) for (const t0 of T0) {
    const cells = PAIRS.map((p) => {
      const r = res.slice(at, (at += N)), win = Math.round((100 * r.filter((x) => x > 0).length) / N), net = Math.round((100 * r.reduce((s, x) => s + x, 0)) / N);
      out[`${v} ${t0} ${p}`] = { win, net };
      return `${win}% (${net > 0 ? '+' : ''}${net})`.padEnd(13);
    });
    console.log(`${v} @${t0 / 60}m`.padEnd(wide) + cells.join(''));
  }
  if (process.env.JSON) writeFileSync(process.env.JSON, JSON.stringify(out, null, 1));
}
