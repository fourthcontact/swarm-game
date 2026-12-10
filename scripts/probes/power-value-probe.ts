// What is a power worth in a straight fight? Side 1 marches into side 0 in a
// square formation and keeps its spacing up to contact; side 0 holds and
// casts one power at first contact. Measures side 0's surviving share and the
// value margin (its share kept minus side 1's) against a no-power reference
// at the same size and density.
// Density axis (#459): the same count of attackers packed (gap = the kind's
// separation, as tight as it goes) or spread (2.2 times that), so the table
// shows whether packing costs anything. A Spear row prices Spear splash:
// Spears hold against equal-cost Shields, splash on against splash off.
// Usage: npx vite-node scripts/probes/power-value-probe.ts [sizes] [trials]
//   e.g. 40,160 20. Takes POWER, PIERCE and LINE overrides (README > Tools).
import '../env';
import { applyCommand } from '../../src/sim/commands';
import { Kind, NestType, TICK_HZ, TRAITS, UNIT_STATS } from '../../src/sim/constants';
import { step } from '../../src/sim/step';
import { spawnUnit, World } from '../../src/sim/world';

const sizes = (process.argv[2] ?? '40,160').split(',').map(Number);
const trials = Number(process.argv[3] ?? 10);
const DENSITY = [['packed', 1], ['spread', 2.2]] as const;

type Cast = 'none' | 'nova' | 'barrage' | 'barrage x1.5' | 'surge' | 'no splash';

/** Square formation for faction f centred on (x, y), `gap` apart; each unit ordered to its own slot moved by dx. */
function square(w: World, f: number, kind: number, n: number, x: number, y: number, gap: number, dx: number): number[] {
  const side = Math.ceil(Math.sqrt(n));
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const ux = x + ((i % side) - (side - 1) / 2) * gap, uy = y + (Math.floor(i / side) - (side - 1) / 2) * gap;
    out.push(w.uid[spawnUnit(w, f, kind, ux, uy, ux + dx, uy, 0)]);
  }
  return out;
}

function centre(w: World, f: number): [number, number, number] {
  let x = 0, y = 0, n = 0;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === f) (x += w.x[i]), (y += w.y[i]), n++;
  return [x / n, y / n, n];
}

/** Nobody fighting for a second: both sides walk at the other's middle (as matchup-probe does). */
function charge(w: World): void {
  const c = [centre(w, 0), centre(w, 1)];
  for (let i = 0; i < w.n; i++) if (w.alive[i]) (w.ox[i] = c[1 - w.owner[i]][0]), (w.oy[i] = c[1 - w.owner[i]][1]), (w.arrive[i] = 0);
}

function fight(cast: Cast, seed: number, kind: number, foe: number, size: number, density: number) {
  const w = new World(seed, 1200, 700);
  for (const f of [0, 1]) {
    w.factions[f].active = true;
    w.setTeam(f, f);
  }
  // Side 0 holds a Spire off to the side, in Barrage range of the fight (it never spawns).
  w.nests.push({ id: 0, x: 420, y: 40, r: 26, type: NestType.Spire, owner: 0, level: 1, control: 1, controller: 0, spawnAcc: -1e9, rallyX: 420, rallyY: 40, feedProgress: 0, feedIncoming: 0, lastSpawn: 0, contested: false, capital: false, lockedUntil: 0, garrison: 0, visited: 0 });
  const foes = kind === foe ? size : Math.round((size * UNIT_STATS[kind].interval) / UNIT_STATS[foe].interval);
  const g0 = UNIT_STATS[kind].sep * 1.15, g1 = UNIT_STATS[foe].sep * 1.15 * density;
  const half0 = (Math.ceil(Math.sqrt(size)) * g0) / 2, half1 = (Math.ceil(Math.sqrt(foes)) * g1) / 2;
  const mine = square(w, 0, kind, size, 300, 350, g0, 0);
  // Side 1's front stops just inside side 0's front, so its formation holds up to contact.
  const x1 = 900 + (seed % 5);
  square(w, 1, foe, foes, x1, 350, g1, 300 + half0 + 6 - (x1 - half1));
  w.factions[0].energy = 100;
  const extra = TRAITS.pierce.extra;
  if (cast === 'no splash') TRAITS.pierce.extra = 0;
  let cast2 = false, still = 0, charging = false;
  let killedByPower = 0;
  /** side 1's hit points in units' worth (the dead count 0) */
  const pool = () => {
    let h = 0;
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 1) h += Math.max(0, w.hp[i]) / UNIT_STATS[foe].hp;
    return h;
  };
  for (let t = 0; t < 90 * TICK_HZ && w.unitCount[0] > 0 && w.unitCount[1] > 0; t++) {
    // cast when the fronts meet
    if (!cast2 && w.beamCount > 10 && cast !== 'none' && cast !== 'no splash') {
      cast2 = true;
      const before = pool();
      const [ex, ey] = centre(w, 1);
      w.grid.build(w);
      if (cast === 'nova') applyCommand(w, { t: 'nova', p: 0, units: mine });
      if (cast === 'surge') applyCommand(w, { t: 'surge', p: 0, units: mine });
      if (cast.startsWith('barrage')) applyCommand(w, { t: 'barrage', p: 0, x: ex, y: ey });
      // spend the same 60 energy as a Nova: a second, half-value strike later
      if (cast === 'barrage x1.5') w.factions[0].energy += 20;
      // What the power itself takes: a Nova over the tick after the cast, a
      // Barrage over the tick its shell lands (one tick of fighting rides along).
      if (cast === 'nova') {
        step(w, []);
        killedByPower = before - pool();
      }
      const until = (w.barrages[0]?.impact ?? w.tick) + 3;
      while (w.tick < until && w.unitCount[1] > 0) {
        const was = pool();
        w.fx = [];
        step(w, []);
        if (w.fx.some((e) => e.type === 'barrageHit')) killedByPower = was - pool();
      }
      if (cast === 'barrage x1.5' && w.unitCount[1] > 0) {
        const [fx, fy] = centre(w, 1);
        w.grid.build(w);
        applyCommand(w, { t: 'barrage', p: 0, x: fx, y: fy });
      }
      continue;
    }
    step(w, []);
    w.fx = [];
    w.deaths = [];
    if (!charging) {
      still = w.beamCount === 0 ? still + 1 : 0;
      charging = still >= TICK_HZ;
    }
    if (charging) charge(w);
  }
  TRAITS.pierce.extra = extra;
  const kept = w.unitCount[0] / size;
  return { kept, margin: kept - w.unitCount[1] / foes, won: w.unitCount[1] === 0, killedByPower };
}

const pct = (x: number) => `${String(Math.round(x * 100)).padStart(4)}%`;
const POWERS: Cast[] = ['none', 'nova', 'barrage', 'barrage x1.5', 'surge'];
const cases: [string, number, number, Cast[]][] = [
  ['Swarmers', Kind.Dot, Kind.Dot, POWERS],
  ['Shields', Kind.Tank, Kind.Tank, POWERS],
  ['Spears vs equal-cost Shields', Kind.Lancer, Kind.Tank, ['no splash', 'none']],
];
console.log(`${trials} trials per row. win: side 0 wiped side 1 within 90 s. kept: side 0's surviving share.`);
console.log('margin: kept minus side 1\'s share kept. value: margin minus the first row\'s at the same size and density. power hit: enemy hit points the power took, in units\' worth.');
for (const [kname, kind, foe, casts] of cases) {
  for (const size of sizes) {
    for (const [dname, density] of DENSITY) {
      console.log(`${kname}, ${size} vs ${dname} attackers`);
      let ref = 0;
      for (const cast of casts) {
        let kept = 0, margin = 0, won = 0, kp = 0;
        for (let t = 0; t < trials; t++) {
          const r = fight(cast, 200 + t, kind, foe, size, density);
          kept += r.kept;
          margin += r.margin;
          won += r.won ? 1 : 0;
          kp += r.killedByPower;
        }
        kept /= trials;
        margin /= trials;
        if (cast === casts[0]) ref = margin;
        const v = (margin - ref) * 100;
        const value = cast === casts[0] ? ''.padEnd(11) : `  value ${(v >= 0 ? '+' : '') + v.toFixed(0)}`.padEnd(11);
        const kills = cast === casts[0] || cast === 'surge' || kind !== foe ? '' : `  power hit ${(kp / trials).toFixed(1)}`;
        console.log(`  ${cast.padEnd(13)} win ${pct(won / trials)}  kept ${pct(kept)}  margin ${(margin >= 0 ? '+' : '') + margin.toFixed(2)}${value}${kills}`);
      }
    }
  }
}
