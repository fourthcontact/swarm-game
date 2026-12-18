// Why one kind beats another at some army sizes and not others (#511).
// One pairing at one budget, as in matchup-probe (equal production time, in
// the open, sides alternate), plus what the fight looked like: how long it
// took, what share of each side was firing, the Swarmer pack bonus while
// firing, how many shooters each target had, and who dealt the damage.
// Usage: npx vite-node scripts/probes/hierarchy-probe.ts <rowKind> <colKind> <budgetSeconds> [trials]
//   kinds: 0 Swarmer, 1 Shield, 2 Spear, 3 Raider
// Env, on top of scripts/env.ts (UNITS, DVS, PACK, POSITIONING, PIERCE, ...):
//   MODS='{"1":{"spikes":0.3}}' faction kind mods (src/sim/mods.ts) for both sides, by kind
//   TAUNT=0.45                  Shield taunt factor (1 = no taunt)
//   SHAPE=probe|line|disc       how each army starts: matchup-probe's 50x160 block, a one-deep-per-sep line 400 px wide, or a packed disc
//   ARENA=800x500  TIMEOUT=90   arena size and fight time limit, seconds
// margin: the row's surviving share of its army minus the other's, averaged (+1 a flawless win, -1 a flawless loss).
// side0: fights the left-hand army won; near trials/2 at 50% means the side, not the kind, decided.
import '../env';
import { World, spawnUnit } from '../../src/sim/world';
import { step } from '../../src/sim/step';
import { DAMAGE_VS, Kind, TICK_HZ, TRAITS, UNIT_STATS } from '../../src/sim/constants';

const NAMES = ['Swarmer', 'Shield', 'Spear', 'Raider'];
const a = Number(process.argv[2] ?? 1), b = Number(process.argv[3] ?? 0);
const budget = Number(process.argv[4] ?? 90);
const trials = Number(process.argv[5] ?? 40);

const mods = JSON.parse(process.env.MODS ?? '{}') as Record<string, object>;
// combat.ts squares TRAITS.taunt once at load, so a new value goes in through the faction's Shield mod.
const tauntMod = process.env.TAUNT ? (Number(process.env.TAUNT) / TRAITS.taunt) ** 2 : 1;
const shape = process.env.SHAPE ?? 'probe';
const [AW, AH] = (process.env.ARENA ?? '800x500').split('x').map(Number);
const timeout = Number(process.env.TIMEOUT ?? 90);

function settled(w: World): boolean {
  for (let i = 0; i < w.n; i++) if (w.alive[i] && (w.engaged[i] || Math.abs(w.x[i] - w.px[i]) + Math.abs(w.y[i] - w.py[i]) > 0.05)) return false;
  return true;
}
function charge(w: World): void {
  const sx = [0, 0], sy = [0, 0], c = [0, 0];
  for (let i = 0; i < w.n; i++) if (w.alive[i]) { const f = w.owner[i]; sx[f] += w.x[i]; sy[f] += w.y[i]; c[f]++; }
  for (let i = 0; i < w.n; i++) if (w.alive[i]) { const e = 1 - w.owner[i]; w.ox[i] = sx[e] / c[e]; w.oy[i] = sy[e] / c[e]; w.arrive[i] = 0; }
}

interface Fight { winner: number; left: number; margin: number; side0: boolean; secs: number; timeout: boolean; n: [number, number]; firing: [number, number]; packMult: number; shooters: [number, number]; dealt: [number, number] }

function fight(ka: number, kb: number, seed: number): Fight {
  const w = new World(seed, AW, AH);
  w.endless = true;
  for (const f of [0, 1]) { w.factions[f].active = true; w.setTeam(f, f); w.factions[f].mods.kind[Kind.Tank].taunt = tauntMod; for (const [k, m] of Object.entries(mods)) Object.assign(w.factions[f].mods.kind[Number(k)], m); }
  const cy = AH / 2;
  const army = (f: number, k: number, x: number) => {
    const n = Math.round(budget / UNIT_STATS[k].interval);
    const dir = f === 0 ? -1 : 1, sep = UNIT_STATS[k].sep;
    for (let i = 0; i < n; i++) {
      let px: number, py: number;
      if (shape === 'line') {
        const per = Math.max(1, Math.floor(400 / sep));
        px = x + dir * Math.floor(i / per) * sep;
        py = cy - 200 + (i % per) * sep + ((seed * 7) % 3);
      } else if (shape === 'disc') {
        const r = sep * 0.55 * Math.sqrt(i), t = i * 2.39996;
        px = x + dir * 60 + r * Math.cos(t);
        py = cy + r * Math.sin(t);
      } else {
        px = x + ((i * 13) % 50);
        py = cy + ((i * 37 + seed * 11) % 160) - 80;
      }
      spawnUnit(w, f, k, px, py, AW / 2, cy, 40);
    }
    return n;
  };
  const na = army(0, ka, AW * 0.1875), nb = army(1, kb, AW * 0.75);
  let still = 0, charging = false;
  const sum = { fireTicks: [0, 0], aliveTicks: [0, 0], pack: 0, packN: 0, shooters: [0, 0], shotTargets: [0, 0], dealt: [0, 0] };
  const hits = new Map<number, number>();
  let contact = -1;
  while (w.tick < timeout * TICK_HZ && w.unitCount[0] > 0 && w.unitCount[1] > 0) {
    step(w, []);
    w.fx = [];
    w.deaths = [];
    hits.clear();
    let anyFire = false;
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i]) continue;
      const f = w.owner[i];
      sum.aliveTicks[f]++;
      if (!w.engaged[i]) continue;
      anyFire = true;
      sum.fireTicks[f]++;
      const t = w.tgt[i];
      hits.set(t, (hits.get(t) ?? 0) + 1);
      const k = w.kind[i];
      let m = DAMAGE_VS[k][w.kind[t]];
      if (k === Kind.Dot) {
        const p = 1 + Math.min(TRAITS.pack.max, w.pack[i] * TRAITS.pack.perAlly);
        sum.pack += p;
        sum.packN++;
        m *= p;
      }
      sum.dealt[f] += UNIT_STATS[k].dps * m;
    }
    if (anyFire && contact < 0) contact = w.tick;
    for (const [t, c] of hits) { const f = 1 - (w.owner[t] ?? 0); sum.shooters[f] += c; sum.shotTargets[f]++; }
    if (!charging) { still = settled(w) ? still + 1 : 0; charging = still >= TICK_HZ; }
    if (charging) charge(w);
  }
  const winner = w.unitCount[0] > w.unitCount[1] ? 0 : w.unitCount[1] > w.unitCount[0] ? 1 : -1;
  const left = winner === 0 ? w.unitCount[0] / na : winner === 1 ? w.unitCount[1] / nb : 0;
  // Shares and averages are taken from first contact on.
  return {
    winner, left, margin: w.unitCount[0] / na - w.unitCount[1] / nb, side0: winner === 0, secs: (w.tick - Math.max(0, contact)) / TICK_HZ, timeout: w.unitCount[0] > 0 && w.unitCount[1] > 0, n: [na, nb],
    firing: [sum.fireTicks[0] / Math.max(1, sum.aliveTicks[0]), sum.fireTicks[1] / Math.max(1, sum.aliveTicks[1])],
    packMult: sum.packN ? sum.pack / sum.packN : 0,
    shooters: [sum.shooters[0] / Math.max(1, sum.shotTargets[0]), sum.shooters[1] / Math.max(1, sum.shotTargets[1])],
    dealt: [sum.dealt[0] / TICK_HZ, sum.dealt[1] / TICK_HZ],
  };
}

let wins = 0, left = 0, margin = 0, side0 = 0, secs = 0, outs = 0, pack = 0, packN = 0;
const firing = [0, 0], shooters = [0, 0], dealt = [0, 0];
let counts: [number, number] = [0, 0];
for (let t = 0; t < trials; t++) {
  const flip = t % 2 === 1;
  const r = flip ? fight(b, a, 100 + t) : fight(a, b, 100 + t);
  const me = flip ? 1 : 0, them = 1 - me;
  counts = [r.n[me], r.n[them]];
  if (r.winner === me) { wins++; left += r.left; }
  margin += flip ? -r.margin : r.margin;
  if (r.side0) side0++;
  secs += r.secs;
  if (r.timeout) outs++;
  if (r.packMult) { pack += r.packMult; packN++; }
  firing[0] += r.firing[me]; firing[1] += r.firing[them];
  shooters[0] += r.shooters[me]; shooters[1] += r.shooters[them];
  dealt[0] += r.dealt[me]; dealt[1] += r.dealt[them];
}
const pct = (x: number) => `${Math.round(x * 100)}%`;
const f1 = (x: number) => x.toFixed(1);
console.log([
  `${NAMES[a]} vs ${NAMES[b]} ${budget}s`, `${counts[0]} v ${counts[1]}`, `win ${pct(wins / trials)}`, `left ${wins ? pct(left / wins) : '-'}`, `margin ${(margin / trials >= 0 ? '+' : '') + (margin / trials).toFixed(2)}`, `side0 ${side0}/${trials}`,
  `fight ${f1(secs / trials)}s`, `timeouts ${outs}`, `firing ${pct(firing[0] / trials)}/${pct(firing[1] / trials)}`,
  `shooters/target ${f1(shooters[0] / trials)}/${f1(shooters[1] / trials)}`, `dealt ${Math.round(dealt[0] / trials)}/${Math.round(dealt[1] / trials)}`,
  packN ? `pack x${(pack / packN).toFixed(2)}` : '',
].join(' | '));
