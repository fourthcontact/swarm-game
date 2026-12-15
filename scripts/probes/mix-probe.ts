// Mixed-army check for the strategy review (#456, docs/reviews/2026-12-strategy-diversity.md): do unit types matter once armies are mixed?
// Equal production-time budgets, split by share across kinds, fight in the open.
// Usage: npx vite-node scripts/probes/mix-probe.ts [budgetSeconds] [trials]
// Positioning rules (#467), on by default (counter lean and Spear close damage; local taunt measured worse): POS=0 turns them all off, POS=1 sets the approved set; POS_TAUNT, POS_COUNTER and POS_SPEAR (close damage) override one each.
import { World, spawnUnit } from '../../src/sim/world';
import { step } from '../../src/sim/step';
import { POSITIONING, TICK_HZ, UNIT_STATS } from '../../src/sim/constants';

if (process.env.POS === '1') Object.assign(POSITIONING, { counter: 0.5, spearCloseDmg: 0.7 });
if (process.env.POS === '0') Object.assign(POSITIONING, { tauntRange: 0, counter: 0, spearCloseDmg: 1 });
if (process.env.POS_TAUNT) POSITIONING.tauntRange = Number(process.env.POS_TAUNT);
if (process.env.POS_COUNTER) POSITIONING.counter = Number(process.env.POS_COUNTER);
if (process.env.POS_SPEAR) POSITIONING.spearCloseDmg = Number(process.env.POS_SPEAR);
const budget = Number(process.argv[2] ?? 120);
const trials = Number(process.argv[3] ?? 8);
type Mix = [number, number, number, number]; // Dot Tank Lancer Swift budget shares

function settled(w: World): boolean {
  for (let i = 0; i < w.n; i++) if (w.alive[i] && (w.engaged[i] || Math.abs(w.x[i] - w.px[i]) + Math.abs(w.y[i] - w.py[i]) > 0.05)) return false;
  return true;
}
function charge(w: World): void {
  const sx = [0, 0], sy = [0, 0], c = [0, 0];
  for (let i = 0; i < w.n; i++) if (w.alive[i]) { const f = w.owner[i]; sx[f] += w.x[i]; sy[f] += w.y[i]; c[f]++; }
  for (let i = 0; i < w.n; i++) if (w.alive[i]) { const e = 1 - w.owner[i]; w.ox[i] = sx[e] / c[e]; w.oy[i] = sy[e] / c[e]; w.arrive[i] = 0; }
}
function value(w: World, f: number): number {
  let v = 0;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === f) v += UNIT_STATS[w.kind[i]].interval;
  return v;
}
let layerA = false;
// Flank (#467): the layered side's Swarmers start 200 px off to the side and come in on the enemy's flank.
let flankA = false;
function fight(a: Mix, ba: number, b: Mix, bb: number, seed: number): number {
  const w = new World(seed, 900, 560);
  w.endless = true;
  for (const f of [0, 1]) { w.factions[f].active = true; w.setTeam(f, f); }
  const army = (f: number, mix: Mix, bud: number, x: number, layer = false) => {
    const dir = f === 0 ? 1 : -1;
    const depth = [0, 50, -50, 0];
    let i = 0;
    for (let k = 0; k < 4; k++) {
      const n = Math.round((bud * mix[k]) / UNIT_STATS[k].interval);
      const side = layer && flankA && k === 0 ? 200 : 0;
      for (let m = 0; m < n; m++, i++) spawnUnit(w, f, k, x + (layer ? dir * depth[k] + ((i * 13) % 20) : (i * 13) % 60), 280 + side + ((i * 37 + seed * 11) % (side ? 60 : 200)) - (side ? 30 : 100), 450, 280, 40);
    }
  };
  army(0, a, ba, 150, layerA && seed % 2 === 0); army(1, b, bb, 680, layerA && seed % 2 === 1);
  let still = 0, charging = false;
  while (w.tick < 120 * TICK_HZ && w.unitCount[0] > 0 && w.unitCount[1] > 0) {
    step(w, []); w.fx = []; w.deaths = [];
    if (!charging) { still = settled(w) ? still + 1 : 0; charging = still >= TICK_HZ; }
    if (charging) charge(w);
  }
  // share of starting value the row side keeps, minus the other side's: +1 = clean win
  return value(w, 0) / ba - value(w, 1) / bb;
}
function duel(a: Mix, b: Mix, ratio = 1): { win: number; margin: number } {
  let win = 0, margin = 0;
  for (let t = 0; t < trials; t++) {
    const r = t % 2 === 0 ? fight(a, budget * ratio, b, budget, 300 + t) : -fight(b, budget, a, budget * ratio, 300 + t);
    if (r > 0) win++;
    margin += r;
  }
  return { win: win / trials, margin: margin / trials };
}
const mixes: [string, Mix][] = [
  ['even', [0.25, 0.25, 0.25, 0.25]],
  ['typical (Swarmer-heavy)', [0.4, 0.2, 0.2, 0.2]],
  ['pure Swarmer', [1, 0, 0, 0]],
  ['pure Shield', [0, 1, 0, 0]],
  ['pure Spear', [0, 0, 1, 0]],
  ['pure Raider', [0, 0, 0, 1]],
  ['Shield-heavy 60/0/40/0', [0, 0.6, 0.4, 0]],
  ['Shield+Spear 50/50', [0, 0.5, 0.5, 0]],
  ['Swarmer+Shield 50/50', [0.5, 0.5, 0, 0]],
  ['Shield 40 Swarmer 30 Spear 30', [0.3, 0.4, 0.3, 0]],
];
const base: Mix = [0.4, 0.2, 0.2, 0.2];
console.log(`budget ${budget}s (~${Math.round(budget / 1.6)} dots), ${trials} trials. Row vs typical Swarmer-heavy blob: win rate, mean value margin`);
for (const [name, m] of mixes) { const r = duel(m, base); console.log(`${name.padEnd(32)} win ${String(Math.round(r.win * 100)).padStart(3)}%  margin ${r.margin.toFixed(2)}`); }
console.log('\nNumbers vs composition: typical blob with extra budget vs typical blob');
for (const ratio of [1.1, 1.2, 1.35]) { const r = duel(base, base, ratio); console.log(`+${Math.round((ratio - 1) * 100)}% size`.padEnd(32) + ` win ${Math.round(r.win * 100)}%  margin ${r.margin.toFixed(2)}`); }

console.log('\nFormation: same typical blob, Shields 50px forward and Spears 50px back, vs scrambled');
layerA = true;
for (const [name, m] of [['typical layered', base], ['Shield 40 Swarmer 30 Spear 30 layered', [0.3, 0.4, 0.3, 0] as Mix]] as [string, Mix][]) { const r = duel(m, base); console.log(`${name.padEnd(38)} win ${Math.round(r.win * 100)}%  margin ${r.margin.toFixed(2)}`); }

console.log('\nFlank: same layered armies, Swarmers coming in from the side (#467)');
flankA = true;
for (const [name, m] of [['typical flanked', base], ['Shield 40 Swarmer 30 Spear 30 flanked', [0.3, 0.4, 0.3, 0] as Mix]] as [string, Mix][]) { const r = duel(m, base); console.log(`${name.padEnd(38)} win ${Math.round(r.win * 100)}%  margin ${r.margin.toFixed(2)}`); }
