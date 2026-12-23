// How scattered the groups are that bots Blink with, and what it wins them.
// A Blink moves its whole group by one vector, so strays far from the middle
// land off course and look like dots teleporting on their own.
// Usage: npx vite-node scripts/replay/blink-spread.ts [games]        (default 24: 6-player FFAs, 5 min each)
//        npx vite-node scripts/replay/blink-spread.ts duel [games]   (default 200: 4-player FFAs to the end or
//          15 min, two seats on the current BLINK_BOT knobs and two that Blink with the whole attack group)
// BLINKBOT='{"knot":150}' changes the knobs. Runs on WORKERS threads (default 8).
import '../env';
import { mapJobs } from '../probes/threads';
import { BLINK_BOT } from '../../src/sim/ai/bot/config';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import type { World } from '../../src/sim/world';

const args = process.argv.slice(2);
const duel = args[0] === 'duel';
const games = Number(args[duel ? 1 : 0] ?? (duel ? 200 : 24));
const PERS = ['opportunist', 'expander', 'turtler', 'rusher'] as const;
const setup = (g: number, n: number): MatchSetup => ({
  // a duel plays each map twice, the sides swapped
  seed: 1 + (g >> (duel ? 2 : 1)), size: 'medium', terrain: (['light', 'heavy'] as const)[g % 2],
  // in a duel all four seats share a personality
  players: Array.from({ length: n }, (_, f) => ({ faction: f, team: f, human: false, bot: { difficulty: 2, personality: PERS[duel ? (g >> 2) % 4 : f % 3] } })),
});

/** One game's Blinks: casts, dots moved, casts with a dot over 150 px from the middle, the furthest one, dots landing in rock. */
function spread(w: World) {
  const o = { casts: 0, dots: 0, scattered: 0, off: 0, jump: 0, rock: 0 };
  while (w.tick < 300 * 30 && !w.over) {
    const X = w.x.slice(0, w.n), Y = w.y.slice(0, w.n), U = w.uid.slice(0, w.n);
    w.fx = [];
    w.deaths = [];
    step(w, []);
    for (const p of new Set(w.fx.filter((f) => f.type === 'blink').map((f) => f.f))) {
      const m: number[] = [];
      // Blink rewrites px, so a dot whose px isn't where it stood was moved by one
      for (let i = 0; i < X.length; i++) if (w.alive[i] && w.uid[i] === U[i] && w.owner[i] === p && (w.px[i] !== X[i] || w.py[i] !== Y[i])) m.push(i);
      if (!m.length) continue;
      const cx = m.reduce((a, i) => a + X[i], 0) / m.length, cy = m.reduce((a, i) => a + Y[i], 0) / m.length;
      const off = Math.max(...m.map((i) => Math.hypot(X[i] - cx, Y[i] - cy)));
      o.casts++;
      o.dots += m.length;
      if (off > 150) o.scattered++;
      o.off = Math.max(o.off, off);
      for (const i of m) {
        o.jump = Math.max(o.jump, Math.hypot(w.x[i] - X[i], w.y[i] - Y[i]));
        if (w.terrain.clearance(w.x[i], w.y[i]) < 0) o.rock++;
      }
    }
  }
  return o;
}

/** One duel: did a seat on the current knobs win (null: nobody won), and how long it took. */
function fight(w: World, g: number) {
  const now = { ...BLINK_BOT }, whole = { knot: 1e9, close: 0 };
  w.bots.forEach((b) => {
    const think = b.update.bind(b);
    b.update = (x) => {
      Object.assign(BLINK_BOT, b.faction % 2 === (g >> 1) % 2 ? now : whole);
      think(x);
    };
  });
  while (w.tick < 900 * 30 && !w.over) {
    step(w, []);
    w.fx = [];
    w.deaths = [];
  }
  Object.assign(BLINK_BOT, now);
  return { win: w.over && w.winnerTeam >= 0 ? w.winnerTeam % 2 === (g >> 1) % 2 : null, mins: w.tick / 1800 };
}

const res = await mapJobs(import.meta.url, Array.from({ length: games }, (_, g) => g), (g) => (duel ? { d: fight(createWorld(setup(g, 4)), g) } : { s: spread(createWorld(setup(g, 6))) }));
if (duel) {
  const d = res.map((r) => r.d!), done = d.filter((r) => r.win !== null), won = done.filter((r) => r.win).length;
  const p = won / done.length, e = 1.96 * Math.sqrt((p * (1 - p)) / done.length);
  const mins = d.map((r) => r.mins).sort((a, b) => a - b);
  console.log(`current knobs won ${won} of ${done.length} decided (${(p * 100).toFixed(1)}% ±${(e * 100).toFixed(1)}), ${d.length - done.length} undecided, median ${mins[mins.length >> 1].toFixed(1)} min`);
} else {
  const s = res.map((r) => r.s!), sum = (k: 'casts' | 'dots' | 'scattered' | 'rock') => s.reduce((a, r) => a + r[k], 0);
  console.log(`${games} games: ${sum('casts')} casts, ${(sum('dots') / Math.max(1, sum('casts'))).toFixed(1)} dots each; ${sum('scattered')} casts (${((100 * sum('scattered')) / Math.max(1, sum('casts'))).toFixed(0)}%) with a dot over 150 px from the middle; furthest ${Math.max(...s.map((r) => r.off)).toFixed(0)} px; longest jump ${Math.max(...s.map((r) => r.jump)).toFixed(0)} px; ${sum('rock')} dots landed in rock`);
}
