// What is a power worth in a straight fight? Side 1 marches into side 0 in a
// square formation and keeps its spacing up to contact; side 0 holds and
// casts one power at first contact. Measures side 0's surviving share and the
// value margin (its share kept minus side 1's) against a no-power reference
// at the same size and density.
// Density axis (#459): the same count of attackers packed (gap = the kind's
// separation, as tight as it goes) or spread (2.2 times that), so the table
// shows whether packing costs anything. A Spear row prices Spear splash:
// Spears hold against equal-cost Shields, splash on against splash off.
// Then the value of each power per 10 energy, by army size.
// Assault (#459, from playtests): a mixed blob walks onto an equal-value mixed
// army standing at its own level-2 nest (turret and home armor as the sim
// applies them), with or without Surge on contact, while the defenders cast
// nothing, Nova, Barrage or Fortify.
// Surge's price follows its selection when POWER.surgePerDot is on (#469): the
// value table divides by the price at each size. In the assault the attackers
// start with each of the given energies and surge the dots it pays for,
// nearest the defended nest first, as a player picking a subgroup would.
// Every assault fight has its own layout: the blob's approach, both
// formations jittered, and the seed.
// Right type vs whole army (#469): Fortify and Surge cast on all of a typical
// mixed army or on the power's own kinds, value per energy. ONLY=type runs
// just that section.
// Usage: npx vite-node scripts/probes/power-value-probe.ts [sizes] [trials] [assault sizes] [assault trials] [assault energies]
// Games run on WORKERS threads (default 8, threads.ts).
import { mapJobs } from './threads';
//   defaults 40,100,160 10 100,160 40 100. Takes POWER, PIERCE and LINE overrides (README > Tools).
import '../env';
import { applyCommand, groupArrive, surgeCost, surgePick } from '../../src/sim/commands';
import { Kind, NestType, POWER, POWER_NEST, TICK_HZ, TRAITS, UNIT_STATS } from '../../src/sim/constants';
import { step } from '../../src/sim/step';
import { spawnUnit, World, type Nest } from '../../src/sim/world';

const sizes = (process.argv[2] ?? '40,100,160').split(',').map(Number);
const trials = Number(process.argv[3] ?? 10);
const assaultSizes = (process.argv[4] ?? '100,160').split(',').map(Number);
const assaultTrials = Number(process.argv[5] ?? 40);
const energies = (process.argv[6] ?? '100').split(',').map(Number);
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
  let cast2 = false, still = 0, charging = false, met = -1;
  let killedByPower = 0;
  /** side 1's hit points in units' worth (the dead count 0) */
  const pool = () => {
    let h = 0;
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 1) h += Math.max(0, w.hp[i]) / UNIT_STATS[foe].hp;
    return h;
  };
  for (let t = 0; t < 180 * TICK_HZ && w.unitCount[0] > 0 && w.unitCount[1] > 0; t++) {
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
      if (met < 0) met = w.tick;
      continue;
    }
    step(w, []);
    w.fx = [];
    w.deaths = [];
    // Formations hold through first contact and the cast (where density
    // counts), then both sides close in so the fight ends: 5 s after contact,
    // or after a second of nobody fighting.
    if (met < 0 && w.beamCount > 0) met = w.tick;
    if (!charging && met >= 0) {
      still = w.beamCount === 0 ? still + 1 : 0;
      charging = still >= TICK_HZ || w.tick - met >= 5 * TICK_HZ;
    }
    if (charging) charge(w);
  }
  TRAITS.pierce.extra = extra;
  const kept = w.unitCount[0] / size;
  return { kept, margin: kept - w.unitCount[1] / foes, won: w.unitCount[1] === 0, killedByPower };
}

// Assault: the blob hits a defence at its own nest.
type Answer = 'none' | 'nova' | 'barrage' | 'fortify' | 'fortify own';
/** Unit counts by kind for n dots of the typical Swarmer-heavy mix (40/20/20/20 by production time). */
function mix(n: number): number[] {
  const share = [0.4, 0.2, 0.2, 0.2].map((s, k) => s / UNIT_STATS[k].interval);
  const sum = share.reduce((a, b) => a + b, 0);
  return share.map((s) => Math.round((n * s) / sum));
}
function worth(w: World, f: number): number {
  let v = 0;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === f) v += UNIT_STATS[w.kind[i]].interval;
  return v;
}
function holder(id: number, owner: number, x: number, y: number, type: number, level: number): Nest {
  return { id, x, y, r: 26, type, owner, level, control: 1, controller: owner, spawnAcc: -1e9, rallyX: x, rallyY: y, feedProgress: 0, feedIncoming: 0, lastSpawn: 0, contested: false, capital: false, lockedUntil: 0, garrison: 0, visited: 0 };
}

/** A small seeded generator for the layout (#469), apart from the sim's own. */
function layoutRng(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assault(seed: number, n: number, density: number, surge: boolean, answer: Answer, energy: number) {
  const w = new World(seed, 1400, 700);
  const rnd = layoutRng(seed);
  const jit = (r: number) => (rnd() * 2 - 1) * r;
  for (const f of [0, 1]) {
    w.factions[f].active = true;
    w.setTeam(f, f);
  }
  // The defended nest (level 2: a light turret), and nests far behind it for the defenders' powers.
  const nx = 1000, ny = 350;
  w.nests.push(holder(0, 1, nx, ny, NestType.Hive, 2));
  w.nests.push(holder(1, 1, 1350, 80, POWER_NEST.barrage, 1));
  w.nests.push(holder(2, 1, 1350, 620, POWER_NEST.fortify, 1));
  const counts = mix(n);
  const order = counts.flatMap((c, k) => Array.from({ length: c }, () => k));
  // Interleave kinds through the square, so each formation is a scrambled blob.
  const kinds = order.map((_, i) => order[(i * 37) % order.length]);
  const side = Math.ceil(Math.sqrt(kinds.length));
  const gap = 7.5 * density;
  const attackers: number[] = [], defenders: number[] = [];
  // Each fight its own layout: where the blob comes from (up to 180 px off the
  // line, up to 80 px nearer or farther), and both formations jittered.
  const ax = 300 + jit(40), ay = 350 + jit(180);
  kinds.forEach((k, i) => {
    const dx = ((i % side) - (side - 1) / 2), dy = (Math.floor(i / side) - (side - 1) / 2);
    // Attackers as a player moves a box-selected blob: one point, the group's arrive radius.
    attackers.push(w.uid[spawnUnit(w, 0, k, ax + dx * 7.5 + jit(2), ay + dy * 7.5 + jit(2), nx, ny, groupArrive(kinds.length))]);
    const x = nx - 20 + dx * gap + jit(gap * 0.3), y = ny + dy * gap + jit(gap * 0.3);
    defenders.push(w.uid[spawnUnit(w, 1, k, x, y, x, y, 0)]);
  });
  const v0 = worth(w, 0), v1 = worth(w, 1);
  w.factions[0].energy = energy;
  w.factions[1].energy = 100;
  let surged = 0, spent1 = 0;
  let cast = false, still = 0, met = false;
  for (let t = 0; t < 120 * TICK_HZ && w.unitCount[0] > 0 && w.unitCount[1] > 0; t++) {
    // Cast once the main body is in the fight (a mixed blob strings out on the
    // march: Raiders arrive first), as a player would.
    let engaged = 0;
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0 && w.engaged[i]) engaged++;
    if (!cast && engaged >= w.unitCount[0] * 0.3) {
      cast = true;
      w.grid.build(w);
      if (surge) {
        // What the energy pays for, nearest the defended nest first.
        const slots = attackers.map((u) => w.uidToSlot.get(u)).filter((s): s is number => s !== undefined);
        const g = surgePick(w, 0, (c) => energy >= c, slots, nx, ny);
        if (g.length) applyCommand(w, { t: 'surge', p: 0, units: g.map((s) => w.uid[s]) });
        for (const s of g) if (w.surge[s] > w.tick) surged++;
        surged /= Math.max(1, slots.length);
      }
      if (answer === 'nova') applyCommand(w, { t: 'nova', p: 1, units: defenders });
      if (answer === 'fortify') applyCommand(w, { t: 'fortify', p: 1, units: defenders });
      // Only the Shields (#469), as a player selecting them would.
      if (answer === 'fortify own') applyCommand(w, { t: 'fortify', p: 1, units: defenders.filter((u) => {
        const s = w.uidToSlot.get(u);
        return s !== undefined && w.kind[s] === Kind.Tank;
      }) });
      spent1 = 100 - w.factions[1].energy;
      if (answer === 'barrage') {
        // At the attackers already at the defence.
        let ex = 0, ey = 0, m = 0;
        for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === 0 && (w.x[i] - nx) ** 2 + (w.y[i] - ny) ** 2 < 200 * 200) (ex += w.x[i]), (ey += w.y[i]), m++;
        if (m) applyCommand(w, { t: 'barrage', p: 1, x: ex / m, y: ey / m });
      }
    }
    step(w, []);
    w.fx = [];
    w.deaths = [];
    met ||= w.beamCount > 0;
    still = met && w.beamCount === 0 ? still + 1 : 0;
    // A stall (spread defenders out of reach): both sides close in, as players would.
    if (still >= TICK_HZ) charge(w);
  }
  return { won: w.unitCount[1] === 0, margin: worth(w, 0) / v0 - worth(w, 1) / v1, surged, spent1 };
}

type TypeCast = 'none' | 'surge all' | 'surge own';
const casts: TypeCast[] = ['none', 'surge all', 'surge own'];
function duel(cast: TypeCast, seed: number, n: number) {
  const w = new World(seed, 1200, 700);
  for (const f of [0, 1]) {
    w.factions[f].active = true;
    w.setTeam(f, f);
  }
  w.nests.push({ id: 0, x: 120, y: 40, r: 28, type: NestType.Forge, owner: 0, level: 1, control: 1, controller: 0, spawnAcc: -1e9, rallyX: 120, rallyY: 40, feedProgress: 0, feedIncoming: 0, lastSpawn: 0, contested: false, capital: false, lockedUntil: 0, garrison: 0, visited: 0 });
  const order = mix(n).flatMap((c, k) => Array.from({ length: c }, () => k));
  const kinds = order.map((_, i) => order[(i * 37) % order.length]);
  const side = Math.ceil(Math.sqrt(kinds.length));
  const half = (side * 7.5) / 2;
  // Mirror images marching to meet in the middle, so neither side has the holder's edge.
  const mid = 600 + (seed % 5) - 2;
  const mine: number[] = [];
  kinds.forEach((k, i) => {
    const dx = ((i % side) - (side - 1) / 2) * 7.5, dy = (Math.floor(i / side) - (side - 1) / 2) * 7.5;
    mine.push(spawnUnit(w, 0, k, 300 + dx, 350 + dy, mid - half - 3 + dx, 350 + dy, 0));
    spawnUnit(w, 1, k, 900 - dx, 350 + dy, mid + half + 3 - dx, 350 + dy, 0);
  });
  const v0 = worth(w, 0), v1 = worth(w, 1);
  w.factions[0].energy = 100;
  let spent = 0, done = false, met = -1, still = 0, charging = false;
  for (let t = 0; t < 180 * TICK_HZ && w.unitCount[0] > 0 && w.unitCount[1] > 0; t++) {
    if (!done && w.beamCount > 10 && cast !== 'none') {
      done = true;
      w.grid.build(w);
      const own = (k: number) => k === Kind.Dot || k === Kind.Swift;
      const g = mine.filter((s) => w.alive[s] && w.owner[s] === 0 && (cast === 'surge all' || own(w.kind[s])));
      if (g.length) applyCommand(w, { t: 'surge', p: 0, units: g.map((s) => w.uid[s]) });
      spent = 100 - w.factions[0].energy;
    }
    step(w, []);
    w.fx = [];
    w.deaths = [];
    if (met < 0 && w.beamCount > 0) met = w.tick;
    if (!charging && met >= 0) {
      still = w.beamCount === 0 ? still + 1 : 0;
      charging = still >= TICK_HZ || w.tick - met >= 5 * TICK_HZ;
    }
    if (charging) charge(w);
  }
  return { margin: worth(w, 0) / v0 - worth(w, 1) / v1, spent };
}

/** One simulated fight: plain data in, plain data out, so it can run on a worker. */
type Job = { k: 'fight'; a: Parameters<typeof fight> } | { k: 'assault'; a: Parameters<typeof assault> } | { k: 'duel'; a: Parameters<typeof duel> };
const runJob = (j: Job) => (j.k === 'fight' ? fight(...j.a) : j.k === 'assault' ? assault(...j.a) : duel(...j.a));
// The report asks for results in print order. A first pass (planning) only records what it asks for, so every
// fight goes into one mapJobs call (a worker answers one call only); the second pass prints from the results.
const jobs: Job[] = [], slot = new Map<string, number>();
let results: unknown[] = [], planning = true;
function ask(j: Job): any {
  const key = JSON.stringify(j);
  if (planning) {
    if (!slot.has(key)) slot.set(key, jobs.push(j) - 1);
    return {};
  }
  return results[slot.get(key)!];
}
const doFight = (...a: Parameters<typeof fight>): ReturnType<typeof fight> => ask({ k: 'fight', a });
const doAssault = (...a: Parameters<typeof assault>): ReturnType<typeof assault> => ask({ k: 'assault', a });
const doDuel = (...a: Parameters<typeof duel>): ReturnType<typeof duel> => ask({ k: 'duel', a });
const say = (s: string) => { if (!planning) console.log(s); };

const pct = (x: number) => `${String(Math.round(x * 100)).padStart(4)}%`;

function report(): void {
  if (process.env.ONLY === 'type') {
    typeCasts();
    return;
  }
  const POWERS: Cast[] = ['none', 'nova', 'barrage', 'barrage x1.5', 'surge'];
  const cases: [string, number, number, Cast[]][] = [
    ['Swarmers', Kind.Dot, Kind.Dot, POWERS],
    ['Shields', Kind.Tank, Kind.Tank, POWERS],
    ['Spears vs equal-cost Shields', Kind.Lancer, Kind.Tank, ['no splash', 'none']],
  ];
  const perEnergy = new Map<string, number>();
  say(`${trials} trials per row. win: side 0 wiped side 1 within 180 s. kept: side 0's surviving share.`);
  say('margin: kept minus side 1\'s share kept. value: margin minus the first row\'s at the same size and density. power hit: enemy hit points the power took, in units\' worth.');
  for (const [kname, kind, foe, casts] of cases) {
    for (const size of sizes) {
      for (const [dname, density] of DENSITY) {
        say(`${kname}, ${size} vs ${dname} attackers`);
        let ref = 0;
        for (const cast of casts) {
          let kept = 0, margin = 0, won = 0, kp = 0;
          for (let t = 0; t < trials; t++) {
            const r = doFight(cast, 200 + t, kind, foe, size, density);
            kept += r.kept;
            margin += r.margin;
            won += r.won ? 1 : 0;
            kp += r.killedByPower;
          }
          kept /= trials;
          margin /= trials;
          if (cast === casts[0]) ref = margin;
          const v = (margin - ref) * 100;
          perEnergy.set(`${kname}|${size}|${dname}|${cast}`, v);
          const value = cast === casts[0] ? ''.padEnd(11) : `  value ${(v >= 0 ? '+' : '') + v.toFixed(0)}`.padEnd(11);
          const kills = cast === casts[0] || cast === 'surge' || kind !== foe ? '' : `  power hit ${(kp / trials).toFixed(1)}`;
          say(`  ${cast.padEnd(13)} win ${pct(won / trials)}  kept ${pct(kept)}  margin ${(margin >= 0 ? '+' : '') + margin.toFixed(2)}${value}${kills}`);
        }
      }
    }
  }

  // What each power buys per 10 energy: its value (margin points) over its cost.
  // Surge's cost at each size is its price on that many dots (#469).
  const priced = new World(1, 10, 10);
  const COST = (cast: Cast, n: number) => (cast === 'nova' ? POWER.novaCost : cast === 'barrage' ? POWER.barrageCost : surgeCost(priced, 0, n));
  say(`\nValue per 10 energy (margin points), packed attackers. Surge price ${POWER.surgeCost} + ${POWER.surgePerDot} per dot.`);
  say('dots: the same for Surge in dots of the caster\'s army (margin points times its size).');
  for (const kname of ['Swarmers', 'Shields']) {
    say(`  ${kname.padEnd(10)}${sizes.map((n) => String(n).padStart(8)).join('')}  dots`);
    for (const cast of ['nova', 'barrage', 'surge'] as Cast[]) {
      const row = sizes.map((n) => ((perEnergy.get(`${kname}|${n}|packed|${cast}`) ?? 0) / COST(cast, n)) * 10);
      say(`  ${cast.padEnd(10)}${row.map((v) => ((v >= 0 ? '+' : '') + v.toFixed(1)).padStart(8)).join('')}`);
    }
    const dots = sizes.map((n) => ((perEnergy.get(`${kname}|${n}|packed|surge`) ?? 0) / COST('surge', n)) * 10 * (n / 100));
    say(`  ${'  dots'.padEnd(10)}${dots.map((v) => ((v >= 0 ? '+' : '') + v.toFixed(1)).padStart(8)).join('')}`);
    say(`  ${'  price'.padEnd(10)}${sizes.map((n) => String(COST('surge', n)).padStart(8)).join('')}`);
  }
  say(`\nAssault: a typical blob attacks an equal-value typical army at its level-2 nest, ${assaultTrials} layouts per cell. win: attackers wiped the defence in 120 s.`);
  say('margin: attackers\' value kept minus the defenders\'. +1 is a clean attacking win, -1 a clean defence.');
  say('Surge rows: the attackers\' energy, and the share of the blob (alive at the cast) it surged (Surge price follows POWER.surgePerDot).');
  for (const n of assaultSizes) {
    for (const [dname, density] of DENSITY) {
      say(`${n} dots each, ${dname} defenders`);
      for (const e of [-1, ...energies]) {
        const surge = e >= 0;
        let share = 0;
        const cells = (['none', 'nova', 'barrage', 'fortify'] as Answer[]).map((answer) => {
          let won = 0, margin = 0;
          for (let t = 0; t < assaultTrials; t++) {
            const r = doAssault(400 + t, n, density, surge, answer, surge ? e : 100);
            won += r.won ? 1 : 0;
            margin += r.margin;
            share += r.surged / (4 * assaultTrials);
          }
          return `${answer} ${pct(won / assaultTrials)} ${((margin >= 0 ? '+' : '') + (margin / assaultTrials).toFixed(2)).padStart(5)}`;
        });
        const label = surge ? `Surge ${e}, ${Math.round(share * 100)}%` : 'no power';
        say(`  ${label.padEnd(16)} defence: ${cells.join('   ')}`);
      }
    }
  }
}

function typeCasts(): void {
  say(`\nRight type vs whole army (#469): typical mixed armies meeting in the open, ${trials} trials. Side 0 casts at contact on all its dots or on the power's own kinds.`);
  say(`Fortify ${POWER.fortifyCost} + ${POWER.fortifyPerDot}/dot, ${POWER.fortifyPerOwn}/Shield. Surge ${POWER.surgeCost} + ${POWER.surgePerDot}/dot, ${POWER.surgePerOwn}/Swarmer or Raider.`);
  say('value: margin points over no cast. /10e: value per 10 energy spent. own/all: how much more each energy buys on the right type.');
  for (const n of sizes) {
    say(`${n} dots each`);
    const per = new Map<TypeCast, number>();
    let ref = 0;
    for (const cast of casts) {
      let margin = 0, spent = 0;
      for (let t = 0; t < trials; t++) {
        const r = doDuel(cast, 600 + t, n);
        margin += r.margin / trials;
        spent += r.spent / trials;
      }
      if (cast === 'none') ref = margin;
      const v = (margin - ref) * 100;
      per.set(cast, spent > 0 ? (v / spent) * 10 : 0);
      const extra = cast === 'none' ? '' : `  value ${((v >= 0 ? '+' : '') + v.toFixed(0)).padStart(4)}  spent ${spent.toFixed(1).padStart(5)}  /10e ${((v >= 0 ? '+' : '') + per.get(cast)!.toFixed(1)).padStart(6)}`;
      say(`  ${cast.padEnd(12)} margin ${(margin >= 0 ? '+' : '') + margin.toFixed(2)}${extra}`);
    }
    const all = per.get('surge all')!, own = per.get('surge own')!;
    say(`  surge own/all per energy: ${all !== 0 ? (own / all).toFixed(2) : 'n/a'}`);
  }
  // Fortify holds ground (a cast while marching only slows the march), so it's
  // measured where it's used: the defence of the assault below, packed.
  say(`Fortify: the defence at its level-2 nest against the typical blob (the assault below), packed, ${assaultTrials} layouts. value: the defenders' margin points over no cast.`);
  for (const n of assaultSizes) {
    say(`${n} dots each`);
    const per = new Map<Answer, number>();
    let ref = 0;
    for (const answer of ['none', 'fortify', 'fortify own'] as Answer[]) {
      let margin = 0, spent = 0;
      for (let t = 0; t < assaultTrials; t++) {
        const r = doAssault(400 + t, n, 1, false, answer, 100);
        margin -= r.margin / assaultTrials;
        spent += r.spent1 / assaultTrials;
      }
      if (answer === 'none') ref = margin;
      const v = (margin - ref) * 100;
      per.set(answer, spent > 0 ? (v / spent) * 10 : 0);
      const extra = answer === 'none' ? '' : `  value ${((v >= 0 ? '+' : '') + v.toFixed(0)).padStart(4)}  spent ${spent.toFixed(1).padStart(5)}  /10e ${((v >= 0 ? '+' : '') + per.get(answer)!.toFixed(1)).padStart(6)}`;
      say(`  ${(answer === 'fortify' ? 'fortify all' : answer).padEnd(12)} margin ${(margin >= 0 ? '+' : '') + margin.toFixed(2)}${extra}`);
    }
    const all = per.get('fortify')!, own = per.get('fortify own')!;
    say(`  fortify own/all per energy: ${all !== 0 ? (own / all).toFixed(2) : 'n/a'}`);
  }
}

report();
planning = false;
results = await mapJobs(import.meta.url, jobs, runJob);
report();
