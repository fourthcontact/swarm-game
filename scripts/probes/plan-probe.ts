// The blob against other plans (#457): the human proxy (src/proxy/proxy.ts)
// plays the dominant human style, one box-selected blob. This pits it against
// proxy variants and bots and prints, per row: the row plan's win rate (a draw
// counts half; with a 95% Wilson interval), the share of games that reached
// the cap and were drawn, the median match length, K/L and orders per minute.
// A capped game goes to whoever holds the most nests.
// Every row also prints detachments: the median of each game's largest single
// detachment (units in touching 40 px cells; proxy-match.ts largestGroup) for
// the row's proxy and for the largest among its opponents, and the share of
// games where any seat fielded 100 or more.
// Usage: npx vite-node scripts/probes/plan-probe.ts [mode] [games per row] [sizes] [difficulties]
//   1v1, seats swapped, sizes default small,medium:
//     plans: each plan in PLANS against the blob
//     rate:  the blob deciding every RATES seconds (its `every` knob) against the blob at 2 s
//     bots:  each plan in BOTPLANS against each bot personality, at each difficulty (1 Normal, 2 Hard, 3 Brutal)
//     all:   plans, rate and bots
//   4-player FFA, the seat rotating, sizes default medium,large. Conquest is the main case: it's
//   where playtesters see the blob win. dom and dommix are the same in Domination.
//     ffa, dom:       each plan in FFAPLANS in one seat against three bots at the first difficulty (default Hard);
//                     also nests at 60 s and 120 s against the bots' average, and who first fields a 100+ detachment
//     ffamix, dommix: four proxies of different plans in one match, each MIX lineup rotated through the seats
//   Bots playing the blob plan (#487), no proxy; the row is the measured bot's:
//     mirror:         1v1, a bot with the plan (mass MIRROR, default 1) vs the same bot without it,
//                     each personality at each difficulty
//     botffa, botdom: 4-player FFA (Conquest, Domination), a bot with the plan or without (the
//                     `plain` row; PLAIN=0 skips it) in a rotating seat against three plain bots
//                     of the same difficulty, at each difficulty
//   defaults: all, 40 games, 1,2,3 (FFA modes: 2)
// PLANS=blob,split,raid (default: every named plan), BOTPLANS=blob, RATES=0.5,1,2,4,6,10,
// FFAPLANS (default: the named plans, every 0.5 to 10 s and hesitate 5 to 40),
// MIX='blob,split,raid,raid3;{"every":1},blob,{"every":4},{"every":10}' (lineups of four, split by ;).
// A plan is a name below or JSON knobs, e.g. PLANS='{"raid":0.25}'.
// Every row also prints the bots' orders (#487): dots per move order, and the median of each
// game's biggest single order, for the row's seat (proxy or bot) and for the bots against it.
// The bots' blob plan follows BLOBMASS, BLOBPERS and BLOBBOT (scripts/env.ts).
// Games run on WORKERS threads (default 8, games.ts). 40 games is about ±15%; use 200 for a baseline.
import { CAVES, EVENTS, TERRAIN } from '../env';
import { DIFFICULTY_NAMES, PERSONALITIES } from '../../src/sim/ai/bot/config';
import { TICK_HZ } from '../../src/sim/constants';
import type { MatchSetup } from '../../src/sim/setup';
import { applyMode } from '../../src/game/matchSetup';
import type { ProxyKnobs, ProxyOptions } from '../../src/proxy/proxy';
import { playAll } from './games';
import { BIG, avg, median, merge, stats, type Game, type SeatResult, type Stats } from './proxy-match';

const what = process.argv[2] ?? 'all';
/** 4-player FFA modes, and whether it's Domination (else Conquest) */
const multi = ['ffa', 'ffamix', 'dom', 'dommix', 'botffa', 'botdom'].includes(what);
const dom = what.startsWith('dom') || what === 'botdom';
const modeName = dom ? 'Domination' : 'Conquest';
const sizes = (process.argv[4] ?? (multi ? 'medium,large' : 'small,medium')).split(',') as MatchSetup['size'][];
// FFA rows rotate the seats: round up so every rotation gets each seed and size.
const asked = Number(process.argv[3] ?? 40);
const games = multi ? Math.ceil(asked / (4 * sizes.length)) * 4 * sizes.length : asked;
const difficulties = (process.argv[5] ?? (multi ? '2' : '1,2,3')).split(',').map(Number);
const CAP = 12 * 60 * TICK_HZ;
/** 4-player matches run longer: dom-bot-probe's cap */
const DOM_CAP = 30 * 60 * TICK_HZ;

/** The plans (#457). `blob` is the default proxy; the rest add one knob each. */
const PLAN: Record<string, Partial<ProxyKnobs>> = {
  blob: {},
  split: { split: 0.5 },
  split3: { split: 0.33 },
  raid: { raid: 0.2 },
  raid3: { raid: 0.33 },
};
const fail = (m: string): never => {
  throw new Error(m);
};
const plans = (list: string): [string, Partial<ProxyKnobs>][] =>
  list.split(/,(?![^{]*})/).map((p) => (p.startsWith('{') ? [p, JSON.parse(p)] : [p, PLAN[p] ?? fail(`unknown plan ${p}`)]));
const opts = (knobs: Partial<ProxyKnobs>): ProxyOptions => ({ skill: 1, knobs });

type Seat = MatchSetup['players'][number];

/**
 * One 1v1 row's games: sizes alternate, then seats, so each seed is played
 * from both seats on each size. Every row uses the same seeds.
 */
function duel(rival: (seat: number) => { players: Seat[]; rivals?: Game['rivals'] }, knobs: Partial<ProxyKnobs> | null): Game[] {
  const out: Game[] = [];
  for (let g = 0; g < games; g++) {
    const si = g % sizes.length;
    const seat = Math.floor(g / sizes.length) % 2;
    const pair = Math.floor(g / (2 * sizes.length));
    const { players, rivals } = rival(seat);
    out.push({
      setup: { seed: 5700 + pair * 7 + si * 1000, size: sizes[si], terrain: TERRAIN, caves: CAVES, events: EVENTS, players },
      seat,
      proxy: knobs ? opts(knobs) : undefined,
      rivals,
      cap: CAP,
    });
  }
  return out;
}
const vsBlob = (seat: number) => ({
  players: [0, 1].map((i) => ({ faction: i, team: i, human: true })),
  rivals: [[1 - seat, opts({})]] as Game['rivals'],
});
const vsBot = (difficulty: number, personality: (typeof PERSONALITIES)[number]) => (seat: number) => ({
  players: [0, 1].map((i) => (i === seat ? { faction: i, team: i, human: true } : { faction: i, team: i, human: false, bot: { difficulty, personality } })),
});

/**
 * An FFA's seeds and sizes for game g: sizes alternate, then the
 * rotation (0-3), so each seed is played with every seat rotation.
 */
function ffa(g: number): { setup: (players: Seat[]) => MatchSetup; turn: number; round: number } {
  const si = g % sizes.length;
  const turn = Math.floor(g / sizes.length) % 4;
  const round = Math.floor(g / (4 * sizes.length));
  const seed = 8100 + round * 7 + si * 1000;
  return { setup: (players) => applyMode({ seed, size: sizes[si], terrain: TERRAIN, caves: CAVES, events: EVENTS, players }, dom ? 'domination' : 'conquest'), turn, round };
}
/** One plan in a rotating seat against three bots. */
function domRow(knobs: Partial<ProxyKnobs>, difficulty: number): Game[] {
  return Array.from({ length: games }, (_, g) => {
    const { setup, turn, round } = ffa(g);
    const players = [0, 1, 2, 3].map((i): Seat => (i === turn ? { faction: i, team: i, human: true } : { faction: i, team: i, human: false, bot: { difficulty, personality: PERSONALITIES[(i + round) % 4] } }));
    return { setup: setup(players), seat: turn, proxy: opts(knobs), cap: DOM_CAP };
  });
}
/** The bot modes (#487): bot `seat` plays the blob plan at `mass`, the rest without it. */
const blobBots = (difficulty: number, personality: (f: number) => (typeof PERSONALITIES)[number], seat: number, mass: number) => (f: number): Seat => ({
  faction: f,
  team: f,
  human: false,
  bot: { difficulty, personality: personality(f), blob: f === seat ? mass : 0 },
});
const MIRROR = Number(process.env.MIRROR ?? 1);
/** One bot in a rotating seat, with the plan at `mass` or without, against three plain bots. */
function botRow(mass: number, difficulty: number): Game[] {
  return Array.from({ length: games }, (_, g) => {
    const { setup, turn, round } = ffa(g);
    return { setup: setup([0, 1, 2, 3].map(blobBots(difficulty, (f) => PERSONALITIES[(f + round) % 4], turn, mass))), seat: turn, cap: DOM_CAP };
  });
}
/** Four plans in one match; plan k sits in seat (k + turn) % 4. */
function mixGames(lineup: [string, Partial<ProxyKnobs>][]): Game[] {
  return Array.from({ length: games }, (_, g) => {
    const { setup, turn } = ffa(g);
    const players = [0, 1, 2, 3].map((i): Seat => ({ faction: i, team: i, human: true }));
    const planAt = (f: number) => lineup[(f - turn + 4) % 4][1];
    return { setup: setup(players), seat: 0, proxy: opts(planAt(0)), rivals: [1, 2, 3].map((f) => [f, opts(planAt(f))]), cap: DOM_CAP };
  });
}

interface Row {
  name: string;
  games: Game[];
  /** FFA rows print expansion and first-to-100 columns */
  ffa?: boolean;
}
const rows: { title: string; rows: Row[] }[] = [];
const mixes: { lineup: [string, Partial<ProxyKnobs>][]; games: Game[] }[] = [];
if (what === 'plans' || what === 'all') rows.push({ title: 'Plans vs the blob, 1v1', rows: plans(process.env.PLANS ?? Object.keys(PLAN).join(',')).map(([name, k]) => ({ name: `${name} vs blob`, games: duel(vsBlob, k) })) });
if (what === 'rate' || what === 'all')
  rows.push({ title: 'Action rate vs the blob at 2 s, 1v1', rows: (process.env.RATES ?? '0.5,1,2,4,6,10').split(',').map(Number).map((every) => ({ name: `every ${every}s vs blob`, games: duel(vsBlob, { every }) })) });
if (what === 'bots' || what === 'all') {
  const r: Row[] = [];
  for (const [name, knobs] of plans(process.env.BOTPLANS ?? 'blob'))
    for (const d of difficulties) for (const p of PERSONALITIES) r.push({ name: `${name} vs ${DIFFICULTY_NAMES[d]} ${p}`, games: duel(vsBot(d, p), knobs) });
  rows.push({ title: 'Plans vs bots, 1v1', rows: r });
}
if (what === 'ffa' || what === 'dom') {
  const list = process.env.FFAPLANS ?? 'blob,split,split3,raid,raid3,{"every":0.5},{"every":1},{"every":4},{"every":6},{"every":10},{"hesitate":5},{"hesitate":10},{"hesitate":20},{"hesitate":40}';
  rows.push({ title: `${modeName} FFA: one proxy vs three ${DIFFICULTY_NAMES[difficulties[0]]} bots (fair: 25%)`, rows: plans(list).map(([name, k]) => ({ name, games: domRow(k, difficulties[0]), ffa: true })) });
}
if (what === 'mirror') {
  const r: Row[] = [];
  for (const d of difficulties) for (const p of PERSONALITIES) r.push({ name: `blob ${DIFFICULTY_NAMES[d]} ${p} vs plain`, games: duel((seat) => ({ players: [0, 1].map(blobBots(d, () => p, seat, MIRROR)) }), null) });
  rows.push({ title: 'A bot with the blob plan vs the same bot without it, 1v1', rows: r });
}
if (what === 'botffa' || what === 'botdom') {
  const r: Row[] = [];
  for (const d of difficulties) for (const mass of process.env.PLAIN === '0' ? [MIRROR] : [0, MIRROR]) r.push({ name: `${mass ? 'blob' : 'plain'} ${DIFFICULTY_NAMES[d]}`, games: botRow(mass, d), ffa: true });
  rows.push({ title: `${modeName} FFA: one bot with the blob plan (mass ${MIRROR}) or without, vs three plain bots (fair: 25%)`, rows: r });
}
if (what === 'ffamix' || what === 'dommix')
  for (const l of (process.env.MIX ?? 'blob,split,raid,raid3;{"every":1},blob,{"every":4},{"every":10}').split(';')) {
    const lineup = plans(l);
    if (lineup.length !== 4) fail(`a MIX lineup needs four plans: ${l}`);
    mixes.push({ lineup, games: mixGames(lineup) });
  }
if (!rows.length && !mixes.length) fail(`unknown mode ${what}: plans, rate, bots, all, ffa, ffamix, dom, dommix, mirror, botffa or botdom`);

console.log(`plan-probe ${what}: ${games} games per row on ${sizes.join(', ')}, ${multi ? `${modeName}, seats rotated, cap 30` : 'seats swapped, cap 12'} min, terrain ${TERRAIN}, caves ${CAVES}, events ${EVENTS}`);
const t0 = performance.now();
const all = [...rows.flatMap((t) => t.rows.flatMap((r) => r.games)), ...mixes.flatMap((m) => m.games)];
const played = await playAll(all);

const pc = (v: number) => `${(100 * v).toFixed(0).padStart(3)}%`;
/** win rate with a draw as half, and its 95% Wilson interval */
function winRate(won: number, drawn: number, n: number): string {
  const p = (won + drawn / 2) / n;
  // Wilson interval: unlike p ± 1.96·se, it doesn't shrink to nothing at 0% or 100%.
  const z = 1.96, mid = (p + (z * z) / (2 * n)) / (1 + (z * z) / n), half = (z / (1 + (z * z) / n)) * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return `win ${pc(p)} (${pc(Math.max(0, mid - half)).trim()}-${pc(Math.min(1, mid + half)).trim()})`.padEnd(20);
}
const f1 = (v: number) => v.toFixed(1);
function line(r: Row, s: Stats): string {
  const n = s.played;
  const mins = s.minutes.reduce((a, b) => a + b, 0);
  const cols = [
    r.name.padEnd(28),
    winRate(s.won, s.drawn, n),
    `capped ${pc(s.capped / n)} drawn ${pc(s.drawn / n)}`,
    `median ${median(s.minutes).toFixed(1).padStart(4)}m`,
    `K/L ${(s.kills / Math.max(1, s.lost)).toFixed(2)}`,
    `orders/min ${(s.orders / mins).toFixed(1).padStart(4)}`,
    `detach ${median(s.peakGroup).toFixed(0).padStart(3)}/${median(s.rivalPeakGroup).toFixed(0).padStart(3)}`,
    `${BIG}+ ${pc(s.big / n)}`,
    `dots/move ${(s.moveUnits / Math.max(1, s.moves)).toFixed(1).padStart(4)}/${(s.botMoveUnits / Math.max(1, s.botMoves)).toFixed(1).padStart(4)}`,
    `biggest order ${median(s.peakMove).toFixed(0).padStart(3)}/${median(s.botPeakMove).toFixed(0).padStart(3)}`,
  ];
  if (r.ffa)
    cols.push(
      `nests@60s ${f1(avg(s.n60))}/${f1(avg(s.rivalN60))}`,
      `@120s ${f1(avg(s.n120))}/${f1(avg(s.rivalN120))}`,
      `first to ${BIG}: the row seat ${pc(s.bigFirst / Math.max(1, s.big))}; that seat won ${pc(s.bigFirstWon / Math.max(1, s.big))}`,
    );
  return cols.join('  ');
}
let at = 0;
for (const t of rows) {
  console.log(`\n${t.title}. detach: median largest detachment, row seat/largest opponent; ${BIG}+: games where any seat fields ${BIG} or more${t.rows.some((r) => r.ffa) ? '; nests: row proxy/bots average' : ''}`);
  for (const r of t.rows) {
    const s = stats();
    for (const g of played.slice(at, at + r.games.length)) merge(s, g);
    at += r.games.length;
    console.log(line(r, s));
  }
}
for (const m of mixes) {
  console.log(`\n${modeName} FFA, four proxies: ${m.lineup.map(([n]) => n).join(' vs ')} (fair: 25%)`);
  const results = played.slice(at, at + m.games.length);
  at += m.games.length;
  // Seat f of game g played plan (f - turn) mod 4, as mixGames placed them.
  const byPlan: SeatResult[][] = m.lineup.map(() => []);
  results.forEach((s, g) => {
    const turn = Math.floor(g / sizes.length) % 4;
    for (const r of s.seats) byPlan[(r.faction - turn + 4) % 4].push(r);
  });
  let big = 0, firstWon = 0;
  for (const s of results) (big += s.big), (firstWon += s.bigFirstWon);
  m.lineup.forEach(([name], k) => {
    const rs = byPlan[k];
    const won = rs.filter((r) => r.won).length, drawn = rs.filter((r) => r.drawn).length;
    console.log(
      [
        name.padEnd(28),
        winRate(won, drawn, rs.length),
        `nests@60s ${f1(avg(rs.map((r) => r.n60)))}  @120s ${f1(avg(rs.map((r) => r.n120)))}`,
        `detach ${median(rs.map((r) => r.peak)).toFixed(0).padStart(3)}`,
      ].join('  '),
    );
  });
  const mins = results.flatMap((s) => s.minutes);
  console.log(`median ${median(mins).toFixed(1)}m; ${BIG}+ in ${pc(big / results.length).trim()} of games; whoever got there first won ${pc(firstWon / Math.max(1, big)).trim()} of those`);
}
console.log(`\n${played.length} games in ${((performance.now() - t0) / 60_000).toFixed(1)} min`);
