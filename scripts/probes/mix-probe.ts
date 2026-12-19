// Mixed-army check for the strategy review (#456, docs/reviews/2026-12-strategy-diversity.md): do unit types matter once armies are mixed?
// Equal production-time budgets, split by share across kinds, fight in the open.
// Usage: npx vite-node scripts/probes/mix-probe.ts [budgetSeconds] [trials]
// Positioning rules (#467), on by default (counter lean and Spear close damage; local taunt measured worse): POS=0 turns them all off, POS=1 sets the approved set; POS_TAUNT, POS_COUNTER and POS_SPEAR (close damage) override one each.
// Formation moves (#505): the last sections send one side's charge as real move orders (re-sent every 2 s, as bots do), with the formation (FORMATION in constants.ts) or loose.
// MIXES and BASE (#511) set the rows and the blob they fight: see below.
// FORM_AHEAD, FORM_BEHIND, FORM_WIDTH, FORM_WING, FORM_LANE set its knobs. ONLY=formation skips the earlier sections.
import '../env';
import { World, spawnUnit } from '../../src/sim/world';
import { step } from '../../src/sim/step';
import { FORMATION, POSITIONING, TICK_HZ, UNIT_STATS } from '../../src/sim/constants';
import type { Command } from '../../src/sim/commands';

if (process.env.POS === '1') Object.assign(POSITIONING, { counter: 0.5, spearCloseDmg: 0.7 });
if (process.env.POS === '0') Object.assign(POSITIONING, { tauntRange: 0, counter: 0, spearCloseDmg: 1 });
if (process.env.POS_TAUNT) POSITIONING.tauntRange = Number(process.env.POS_TAUNT);
if (process.env.POS_COUNTER) POSITIONING.counter = Number(process.env.POS_COUNTER);
if (process.env.POS_SPEAR) POSITIONING.spearCloseDmg = Number(process.env.POS_SPEAR);
if (process.env.FORM_AHEAD) FORMATION.shieldAhead = Number(process.env.FORM_AHEAD);
if (process.env.FORM_BEHIND) FORMATION.spearBehind = Number(process.env.FORM_BEHIND);
if (process.env.FORM_WIDTH) FORMATION.width = Number(process.env.FORM_WIDTH);
if (process.env.FORM_WING) FORMATION.wing = Number(process.env.FORM_WING);
if (process.env.FORM_LANE) FORMATION.perLane = Number(process.env.FORM_LANE);
const only = process.env.ONLY;
const budget = Number(process.argv[2] ?? 120);
const trials = Number(process.argv[3] ?? 8);
type Mix = [number, number, number, number]; // Dot Tank Lancer Swift budget shares

function settled(w: World): boolean {
  for (let i = 0; i < w.n; i++) if (w.alive[i] && (w.engaged[i] || Math.abs(w.x[i] - w.px[i]) + Math.abs(w.y[i] - w.py[i]) > 0.05)) return false;
  return true;
}
/** How a side goes in: the probe's own (meet in the middle, then charge the enemy's centre), or by move order onto the enemy's centre (#505). */
/** flank: the main body by formation move, then its Swarmers by their own order, as a player splitting them off would */
type Order = 'charge' | 'form' | 'loose' | 'flank';
function centres(w: World): [number, number][] {
  const sx = [0, 0], sy = [0, 0], c = [0, 0];
  for (let i = 0; i < w.n; i++) if (w.alive[i]) { const f = w.owner[i]; sx[f] += w.x[i]; sy[f] += w.y[i]; c[f]++; }
  return [0, 1].map((f) => [sx[f] / c[f], sy[f] / c[f]] as [number, number]);
}
function charge(w: World, by: [Order, Order]): void {
  const m = centres(w);
  for (let i = 0; i < w.n; i++) if (w.alive[i] && by[w.owner[i]] === 'charge') { const e = 1 - w.owner[i]; [w.ox[i], w.oy[i]] = m[e]; w.arrive[i] = 0; }
}
/** A side by order: from the start, a move order onto the enemy's centre every 2 s, as bots re-send theirs. */
function orders(w: World, by: [Order, Order]): Command[] {
  const out: Command[] = [];
  if (w.tick % (2 * TICK_HZ)) return out;
  const m = centres(w);
  for (const f of [0, 1]) {
    if (by[f] === 'charge') continue;
    const units: number[] = [], split: number[] = [];
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === f) (by[f] === 'flank' && w.kind[i] === 0 ? split : units).push(w.uid[i]);
    const [x, y] = m[1 - f];
    if (units.length) out.push({ t: 'move', p: f, units, x, y, nest: -1, ...(by[f] === 'loose' ? { loose: true } : {}) });
    // a plain order in the same tick: a timed flank (#505), so it paces itself to the main body
    if (split.length) out.push({ t: 'move', p: f, units: split, x, y, nest: -1 });
  }
  return out;
}
function value(w: World, f: number): number {
  let v = 0;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === f) v += UNIT_STATS[w.kind[i]].interval;
  return v;
}
let layerA = false;
// Flank (#467): the layered side's Swarmers start 200 px off to the side and come in on the enemy's flank.
let flankA = false;
/** how the row side and the other side charge (#505) */
let orderRow: Order = 'charge', orderOther: Order = 'charge';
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
  // the row side is faction seed % 2 (duel swaps seats each trial)
  const by: [Order, Order] = seed % 2 === 0 ? [orderRow, orderOther] : [orderOther, orderRow];
  let still = 0, charging = false;
  while (w.tick < 120 * TICK_HZ && w.unitCount[0] > 0 && w.unitCount[1] > 0) {
    step(w, orders(w, by)); w.fx = []; w.deaths = [];
    if (!charging) { still = settled(w) ? still + 1 : 0; charging = still >= TICK_HZ; }
    if (charging) charge(w, by);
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
// MIXES='[["swap",[0.2,0.4,0.2,0.2]]]' replaces the rows below, and BASE='[0.4,0.2,0.2,0.2]' the blob they fight (#511).
const mixes: [string, Mix][] = process.env.MIXES ? JSON.parse(process.env.MIXES) : [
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
const base: Mix = process.env.BASE ? JSON.parse(process.env.BASE) : [0.4, 0.2, 0.2, 0.2];
// ONLY=roundrobin (#514): every row against every other row, then each row's average; nothing else runs.
if (only === 'roundrobin') {
  console.log(`budget ${budget}s (~${Math.round(budget / 1.6)} dots), ${trials} trials. Round robin: row's win rate against each column`);
  const res = mixes.map(([, a]) => mixes.map(([, b]) => (a === b ? null : duel(a, b))));
  const w = Math.max(...mixes.map(([n]) => n.length));
  console.log(''.padEnd(w) + mixes.map((_, j) => String(j + 1).padStart(5)).join('') + '   avg  beats');
  mixes.forEach(([n], i) => {
    const row = res[i];
    const vals = row.filter((r): r is { win: number; margin: number } => r !== null);
    const avg = vals.reduce((x, r) => x + r.win, 0) / vals.length;
    const beats = vals.filter((r) => r.win > 0.5).length;
    console.log(`${String(i + 1).padStart(2)} ${n.padEnd(w - 3)}` + row.map((r) => (r ? `${Math.round(r.win * 100)}`.padStart(5) : '    -')).join('') + `  ${Math.round(avg * 100)}%`.padStart(6) + `  ${beats}/${vals.length}`);
  });
  process.exit(0);
}
if (only !== 'formation') {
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
}

console.log('\nFormation moves (#505): the row side charges by move order, re-sent every 2 s, vs the typical blob charging');
layerA = flankA = false;
const fmix: [string, Mix][] = [['typical', base], ['Shield 40 Swarmer 30 Spear 30', [0.3, 0.4, 0.3, 0]]];
for (const [name, m] of fmix) {
  orderRow = 'loose';
  const lo = duel(m, base);
  orderRow = 'form';
  FORMATION.on = true;
  const fo = duel(m, base);
  FORMATION.on = false;
  console.log(`${(name + ', move order').padEnd(38)} win ${Math.round(lo.win * 100)}%  margin ${lo.margin.toFixed(2)}`);
  console.log(`${(name + ', formation move').padEnd(38)} win ${Math.round(fo.win * 100)}%  margin ${fo.margin.toFixed(2)}`);
}
// Everyone gets the formation (bots send the same order): a plain move order against a formation-moving blob.
orderOther = 'form';
FORMATION.on = true;
for (const [name, m] of fmix) {
  orderRow = 'loose';
  const lo = duel(m, base);
  orderRow = 'form';
  const fo = duel(m, base);
  console.log(`${(name + ', move order vs formation').padEnd(38)} win ${Math.round(lo.win * 100)}%  margin ${lo.margin.toFixed(2)}`);
  console.log(`${(name + ', formation vs formation').padEnd(38)} win ${Math.round(fo.win * 100)}%  margin ${fo.margin.toFixed(2)}`);
}
FORMATION.on = false;
orderRow = orderOther = 'charge';

console.log('\nFlank vs formation (#505): layered armies with Swarmers from the side, vs the typical blob by formation move');
layerA = flankA = true;
orderOther = 'form';
FORMATION.on = true;
for (const [name, m] of [['typical flanked', base], ['Shield 40 Swarmer 30 Spear 30 flanked', [0.3, 0.4, 0.3, 0] as Mix]] as [string, Mix][]) {
  orderRow = 'charge';
  const ch = duel(m, base);
  // the flanking side by order too: its main body in formation, its Swarmers split off
  orderRow = 'flank';
  const fl = duel(m, base);
  console.log(`${(name + ', charging').padEnd(38)} win ${Math.round(ch.win * 100)}%  margin ${ch.margin.toFixed(2)}`);
  console.log(`${(name + ', by order').padEnd(38)} win ${Math.round(fl.win * 100)}%  margin ${fl.margin.toFixed(2)}`);
}
orderRow = 'charge';
FORMATION.on = false;
orderOther = 'charge';
layerA = flankA = false;
