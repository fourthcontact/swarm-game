// Scenario (#534): one level-1 nest, its defenders standing on it (none) or
// holding a ring of drawn wall round it (ring, given `BUILD` s to build first),
// against parties and a blob walking at it from about 380 px.
// Usage: npx vite-node scripts/scen/walls-scen.ts   (WALLS='{...}' to tune, BUILD=15 seconds,
//   SH=10 Shields, GUARD=1 to post the Spears inside as guards with the `guard` order)
import '../env';
import { Kind, TICK_HZ, WALLS } from '../../src/sim/constants';
import { step } from '../../src/sim/step';
import { spawnUnit } from '../../src/sim/world';
import { applyCommand } from '../../src/sim/commands';
import { arena, nest } from '../../tests/helpers';

type Mix = { sw?: number; sh?: number; sp?: number; ra?: number };
const BUILD = Number(process.env.BUILD ?? 15);
const SH = Number(process.env.SH ?? 10);
const GUARD = !!process.env.GUARD;

function trial(name: string, att: Mix, def: { sh: number; sp?: number }, ring: boolean): string {
  const w = arena(3, 1200, 800);
  w.rules.walls = true;
  for (const f of w.factions) f.energy = 100;
  nest(w, 0, 60, 760, { spawnAcc: -1e9 });
  const n = nest(w, 1, 800, 400, { spawnAcc: -1e9 });
  const d: number[] = [];
  let k = 0;
  const put = (kind: number, c: number) => {
    for (let i = 0; i < c; i++, k++) d.push(spawnUnit(w, 1, kind, 770 + (k % 6) * 10, 370 + Math.floor(k / 6) * 10, 800, 400, 20));
  };
  put(Kind.Tank, def.sh);
  put(Kind.Lancer, def.sp ?? 0);
  if (ring) {
    const r = Math.max(n.r + 26, (def.sh * WALLS.space) / (2 * Math.PI));
    const pts: number[] = [];
    for (let i = 0; i <= 16; i++) pts.push(800 + Math.cos((i / 16) * 2 * Math.PI) * r, 400 + Math.sin((i / 16) * 2 * Math.PI) * r);
    const why = applyCommand(w, { t: 'wall', p: 1, units: d.filter((s) => w.kind[s] === Kind.Tank).map((s) => w.uid[s]), pts });
    if (why) return `${name}: wall rejected ${why}`;
  }
  let guard = ring && GUARD;
  for (let t = 0; t < BUILD * TICK_HZ; t++) {
    // once the wall is up: the `guard` order needs a wall to stand behind
    if (guard && t === 60) (guard = false), applyCommand(w, { t: 'guard', p: 1, units: d.filter((s) => w.kind[s] !== Kind.Tank).map((s) => w.uid[s]), x: 800, y: 400 });
    step(w, []);
    w.fx = [];
    w.deaths = [];
  }
  const a0 = w.unitCount[1];
  k = 0;
  const putA = (kind: number, c: number) => {
    for (let i = 0; i < c; i++, k++) spawnUnit(w, 0, kind, 420 + (k % 12) * 8, 330 + Math.floor(k / 12) * 8, 800, 400, 20);
  };
  putA(Kind.Dot, att.sw ?? 0);
  putA(Kind.Tank, att.sh ?? 0);
  putA(Kind.Lancer, att.sp ?? 0);
  putA(Kind.Swift, att.ra ?? 0);
  const A0 = w.unitCount[0];
  let fell = -1, broke = -1;
  const t0 = w.tick;
  for (let t = 0; t < 90 * TICK_HZ; t++) {
    step(w, []);
    if (broke < 0 && w.fx.some((e) => e.type === 'wallBreak' && e.f === 1)) broke = (w.tick - t0) / TICK_HZ;
    w.fx = [];
    w.deaths = [];
    if (n.owner !== 1) {
      fell = (w.tick - t0) / TICK_HZ;
      break;
    }
    if (w.unitCount[0] <= 0) break;
  }
  const f = (v: number) => (v < 0 ? '  never' : `${v.toFixed(1).padStart(6)}s`);
  return `${name.padEnd(30)} ${ring ? 'ring' : 'none'}  first break ${f(broke)}  nest fell ${f(fell)}  attackers left ${w.unitCount[0]}/${A0}  defenders ${w.unitCount[1]}/${a0}  energy ${w.factions[1].energy.toFixed(0)}`;
}

for (const def of [{ sh: SH }, { sh: SH, sp: 8 }]) {
  console.log(`\n--- ${def.sh} Shields${def.sp ? ` + ${def.sp} Spears inside` : ''}, ${BUILD} s to build`);
  for (const [name, att] of [
    ['20 Raiders', { ra: 20 }],
    ['20 Swarmers', { sw: 20 }],
    ['40 Swarmers', { sw: 40 }],
    ['party 8 Sw + 4 Sp + 4 Ra', { sw: 8, sp: 4, ra: 4 }],
    ['20 Spears', { sp: 20 }],
    ['30 Sw + 10 Sp', { sw: 30, sp: 10 }],
    ['blob 110 Sw + 20 Sh + 20 Sp', { sw: 110, sh: 20, sp: 20 }],
  ] as [string, Mix][]) {
    console.log(trial(name, att, def, false));
    console.log(trial(name, att, def, true));
  }
}
