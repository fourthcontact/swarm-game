// Do upgrades pay? Mirror matches between the same personality, where one
// side upgrades eagerly and the other never does. Seats swap every game.
// Usage: npx vite-node scripts/probes/upgrade-probe.ts [personality] [size] [games] [difficulty]
// Env: WIDE='{"reserve":0.05}' changes the never-upgrader's personality knobs
// (only that side), e.g. a thinner home reserve so the dots the upgrader feeds
// to its nests go out to take nests instead (#460). FAIR=1 is the fair setting
// measured in #460. Plus the shared options (scripts/env.ts), e.g.
// SUPPLY='{"perLevel":8}' LEVEL='{"handover":"capture"}'.
// Per side and minute it prints nests held, dots spent on upgrades so far,
// idle dots (standing at their order point, not fighting or feeding), the
// supply cap and the army: so you can check the never-upgrader really spends
// its spare dots rather than idling them.
// Games run on WORKERS threads (default 8, threads.ts).
import { mapJobs } from './threads';
import type { MapSize } from '../../src/sim/mapgen';
import { CAVES, EVENTS, LAYOUT, TERRAIN } from '../env';
import { type Personality } from '../../src/sim/ai/bot';
import { TICK_HZ, UPGRADE_COST } from '../../src/sim/constants';
import { supplyCap } from '../../src/sim/nests';
import { createWorld } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { UNIT_FEEDING, type World } from '../../src/sim/world';

const pers = (process.argv[2] ?? 'expander') as Personality;
const size = (process.argv[3] ?? 'medium') as MapSize;
const games = Number(process.argv[4] ?? 40);
const difficulty = Number(process.argv[5] ?? 2);
/** The fair setting (#460): no home reserve outside a threat, so spare dots go to attacks. */
const FAIR = { reserve: 0 };
const wide: Record<string, unknown> = process.env.WIDE ? JSON.parse(process.env.WIDE) : process.env.FAIR === '1' ? FAIR : {};

const MINUTES = [2, 4, 6, 8];
type Row = { n: number; nests: number; spent: number; idle: number; cap: number; army: number };
const row = (): Row => ({ n: 0, nests: 0, spent: 0, idle: 0, cap: 0, army: 0 });
// [side: 0 upgrader, 1 never][minute]
const rows = [MINUTES.map(row), MINUTES.map(row)];

/** Dots standing at their order point, not fighting or feeding (as a bot's think sees them). */
function idleDots(w: World, f: number): number {
  let k = 0;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== f || w.state[i] === UNIT_FEEDING || w.engaged[i] || w.via[i]) continue;
    const dx = w.ox[i] - w.x[i], dy = w.oy[i] - w.y[i];
    if (dx * dx + dy * dy <= (w.arrive[i] * 1.8 + 6) ** 2) k++;
  }
  return k;
}

/** One game: the upgrader's seat, its level-ups, the length, the winner and the per-minute rows by side. */
function playOne(g: number) {
  const rows = [MINUTES.map(row), MINUTES.map(row)];
  const w = createWorld({
    terrain: TERRAIN, caves: CAVES, layout: LAYOUT, events: EVENTS, seed: 4000 + g, size,
    players: [0, 1].map((i) => ({ faction: i, team: i, human: false, bot: { difficulty, personality: pers } })),
  });
  const up = g % 2; // which seat upgrades
  for (const b of w.bots) {
    const k = b as unknown as { p: { upgrade: number } };
    k.p = b.faction === up ? { ...k.p, upgrade: 2 } : { ...k.p, ...wide, upgrade: 0 };
  }
  let lv = 0;
  const spent = [0, 0];
  while (!w.over && w.tick < 12 * 60 * TICK_HZ) {
    step(w, []);
    for (const e of w.fx) {
      if (e.type !== 'levelup') continue;
      if (e.f === up) lv++;
      if (e.f === 0 || e.f === 1) spent[e.f] += UPGRADE_COST[w.nests[e.nest].level - 1];
    }
    w.fx = [];
    w.deaths = [];
    const m = MINUTES.indexOf(w.tick / TICK_HZ / 60);
    if (m < 0) continue;
    for (const f of [0, 1]) {
      const r = rows[f === up ? 0 : 1][m];
      r.n++;
      r.nests += w.nests.filter((n) => n.owner === f).length;
      r.spent += spent[f];
      r.idle += idleDots(w, f);
      r.cap += supplyCap(w, f);
      r.army += w.unitCount[f];
    }
  }
  return { up, lv, minutes: w.tick / TICK_HZ / 60, over: w.over, winner: w.winnerTeam, rows };
}

const played = await mapJobs(import.meta.url, Array.from({ length: games }, (_, g) => g), playOne);
let upWins = 0, decided = 0, levels = 0, minutes = 0, capped = 0;
for (const r of played) {
  levels += r.lv;
  minutes += r.minutes;
  if (!r.over) capped++;
  if (r.winner >= 0) {
    decided++;
    if (r.winner === r.up) upWins++;
  }
  r.rows.forEach((side, k) =>
    side.forEach((m, j) => {
      const t = rows[k][j];
      if (!m.n) return;
      t.n += m.n;
      t.nests += m.nests;
      t.spent += m.spent;
      t.idle += m.idle;
      t.cap += m.cap;
      t.army += m.army;
    }),
  );
}
console.log(`${pers} mirror, ${size}, ${games} games (${decided} decided, ${capped} hit the 12 min cap), avg ${(minutes / games).toFixed(1)} min${Object.keys(wide).length ? `, never-upgrader ${JSON.stringify(wide)}` : ''}`);
console.log(`upgrader wins ${upWins}/${decided} (${Math.round((100 * upWins) / Math.max(1, decided))}%), ${(levels / games).toFixed(1)} level-ups per game`);
console.log('per side, averaged over the games still going: nests held, dots spent on upgrades, idle dots, supply cap, army');
for (const [k, m] of MINUTES.entries()) {
  const fmt = (r: Row) =>
    r.n ? `nests ${(r.nests / r.n).toFixed(1).padStart(4)} spent ${(r.spent / r.n).toFixed(0).padStart(3)} idle ${(r.idle / r.n).toFixed(0).padStart(3)} cap ${(r.cap / r.n).toFixed(0).padStart(3)} army ${(r.army / r.n).toFixed(0).padStart(3)}` : 'over';
  console.log(`${m}m (${rows[0][k].n} games)  upgrader: ${fmt(rows[0][k])}  |  never: ${fmt(rows[1][k])}`);
}
