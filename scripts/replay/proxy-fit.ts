// How closely the human proxy plays like a recorded human (#457). For each
// recording: the human's numbers next to the proxy's in the human's seat
// (same map, seed and bots), for the default proxy and a preset; then each
// over many seeds of the same setup (size, bots, player count), since one
// seat run is one sample. Nests/dots are at 30, 60, 90, 120 and 180 s.
// Usage: npx vite-node scripts/replay/proxy-fit.ts recordings/<file>.json [games per setup] [index]
//   PRESET=recorded (default) picks the preset (src/proxy/proxy.ts PROXY_PRESETS); PROXY='{...}' adds knobs to it.
//   games default 200; 0 skips the many-seed table. Games run on WORKERS threads (games.ts).
// Tactical recordings need the code of walls (#534), the slower pace and Convert
import '../../src/sim/playtestLoad';
import type { Command } from '../../src/sim/commands';
import { TICK_HZ } from '../../src/sim/constants';
import { STAT_FIELDS, type Recording } from '../../src/game/replay/recording';
import { preset, type ProxyKnobs } from '../../src/proxy/proxy';
import { playAll } from '../probes/games';
import { CURVE, median, merge, play, stats, type Game, type Stats } from '../probes/proxy-match';
import { loadRecordings } from './recordings';

const recs = loadRecordings(process.argv.slice(2, 3));
const n = Number(process.argv[3] ?? 200);
const only = process.argv[4] === undefined ? null : Number(process.argv[4]);
if (!(n >= 0) || (only !== null && !(only >= 0 && only < recs.length))) {
  console.error(`usage: proxy-fit.ts <recordings.json> [games per setup] [index 0-${recs.length - 1}]`);
  process.exit(2);
}
const name = process.env.PRESET ?? 'recorded';
const knobs: Partial<ProxyKnobs> = { ...preset(name), ...(process.env.PROXY ? JSON.parse(process.env.PROXY) : {}) };
/** a seat run or a seeded game ends here, and goes to whoever holds the most nests */
const CAP = 15 * 60 * TICK_HZ;
const POWERS = new Set<Command['t']>(['surge', 'nova', 'fortify', 'barrage', 'blink', 'lockdown', 'warp']);

type Col = Record<string, string>;
const f0 = (v: number) => (Number.isFinite(v) ? v.toFixed(0) : '-');
const f1 = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '-');

/** The human's numbers, from the recording's trace. */
function human(r: Recording): Col {
  const t = r.trace;
  const mins = r.end.tick / TICK_HZ / 60;
  const at = (k: number) => 1 + r.human * STAT_FIELDS + k;
  const col: Col = {};
  for (const sec of CURVE) {
    // The stats row nearest sec (rows come every 5 s).
    const row = t.stats.reduce<number[] | undefined>((b, s) => (!b || Math.abs(s[0] - sec * TICK_HZ) < Math.abs(b[0] - sec * TICK_HZ) ? s : b), undefined);
    col[`${sec}s nests/dots`] = row && sec * TICK_HZ <= r.end.tick ? `${row[at(0)]}/${row[at(1)]}` : '-';
  }
  const moves = t.orders.filter((o) => o[1] === 'move').map((o) => o[3]);
  col['orders/min'] = f1(t.orders.length / mins);
  col['powers/min'] = f1(t.orders.filter((o) => POWERS.has(o[1])).length / mins);
  col['surges'] = f0(t.orders.filter((o) => o[1] === 'surge').length);
  col['rallies per move'] = f1(t.orders.filter((o) => o[1] === 'rally').length / Math.max(1, moves.length));
  col['move size med/max'] = `${f0(median(moves))}/${f0(Math.max(0, ...moves))}`;
  col['result'] = `${r.end.reason} ${f1(mins)}m`;
  return col;
}

/** The proxy's numbers from one seat run. */
function proxyCol(s: Stats): Col {
  const mins = s.minutes[0];
  const col: Col = {};
  const c = s.curve[0];
  CURVE.forEach((sec, k) => (col[`${sec}s nests/dots`] = sec <= mins * 60 ? `${c[2 * k]}/${c[2 * k + 1]}` : '-'));
  col['orders/min'] = f1(s.orders / mins);
  col['powers/min'] = f1(s.powers / mins);
  col['surges'] = f0(s.surges);
  col['rallies per move'] = f1(s.rallies / Math.max(1, s.moves));
  col['move size med/max'] = `${f0(median(s.moveSizes))}/${f0(Math.max(0, ...s.moveSizes))}`;
  col['result'] = `${s.won ? 'victory' : s.capped ? 'capped, behind' : 'defeat'} ${f1(mins)}m`;
  return col;
}

const seeded = (r: Recording, k: Partial<ProxyKnobs>): Game[] =>
  Array.from({ length: n }, (_, g) => ({ setup: { ...r.setup, seed: 6100 + g * 7 }, seat: r.human, proxy: { skill: 1, knobs: k }, cap: CAP }));

const picked = recs.filter((_, i) => only === null || i === only);
const jobs = picked.flatMap((r) => [...seeded(r, {}), ...seeded(r, knobs)]);
const t0 = performance.now();
const played = n > 0 ? await playAll(jobs) : [];
console.log(`proxy-fit: preset ${name} ${JSON.stringify(knobs)}`);
picked.forEach((r, i) => {
  const bots = r.setup.players.filter((p) => !p.human).map((p) => `${p.bot?.personality} ${p.bot?.difficulty}`);
  console.log(`\n== recording ${recs.indexOf(r)}: ${r.setup.size}, ${r.setup.players.length} players, vs ${bots.join(', ')}`);
  const cols: [string, Col][] = [
    ['human', human(r)],
    ['default seat', proxyCol(play({ setup: r.setup, seat: r.human, proxy: { skill: 1 }, cap: CAP }))],
    [`${name} seat`, proxyCol(play({ setup: r.setup, seat: r.human, proxy: { skill: 1, knobs }, cap: CAP }))],
  ];
  console.log(''.padEnd(20) + cols.map(([h]) => h.padStart(18)).join(''));
  for (const key of Object.keys(cols[0][1])) console.log(key.padEnd(20) + cols.map(([, c]) => (c[key] ?? '-').padStart(18)).join(''));
  if (!n) return;
  console.log(`\n${n} seeds of this setup: win rate (a capped game goes to the most nests), then medians of nests/dots`);
  for (const [k, label] of [
    [0, 'default'],
    [1, name],
  ] as const) {
    const s = stats();
    for (const g of played.slice((2 * i + k) * n, (2 * i + k + 1) * n)) merge(s, g);
    const med = (j: number) => median(s.curve.map((c) => c[j]));
    const cells = CURVE.map((sec, j) => `${sec}s ${f0(med(2 * j))}/${f0(med(2 * j + 1))}`);
    const mins = s.minutes.reduce((a, b) => a + b, 0);
    console.log(`${label.padEnd(10)} win ${((100 * s.won) / s.played).toFixed(0).padStart(3)}%  median ${median(s.minutes).toFixed(1)}m  ${cells.join('  ')}  orders/min ${f1(s.orders / mins)}  surges/min ${f1(s.surges / mins)}  move med ${f0(median(s.moveSizes))}`);
  }
});
if (n) console.log(`\n${played.length} games in ${((performance.now() - t0) / 60_000).toFixed(1)} min`);
