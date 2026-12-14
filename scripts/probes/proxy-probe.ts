// The human proxy (src/proxy/proxy.ts) against bots, measured like the recordings (#29, #37):
// win rate, K/L, where each side dies, nest timing, tempo, group size, powers and upgrades.
// Usage: npx vite-node scripts/probes/proxy-probe.ts [duel|ffa] [games] [difficulty] [skill]
//   duel: 1v1 against each personality on small and medium maps, seats swapped
//   ffa:  4 players on medium maps, the proxy against three random personalities
// Knob overrides: PROXY='{"react":4}', on top of PRESET=recorded if given (src/proxy/proxy.ts PROXY_PRESETS). Games run on WORKERS threads (default 8, games.ts).
import { CAVES, EVENTS, TERRAIN } from '../env';
import { PERSONALITIES, type Personality } from '../../src/sim/ai/bot';
import { TICK_HZ } from '../../src/sim/constants';
import { Rng } from '../../src/sim/rng';
import { preset, type ProxyKnobs } from '../../src/proxy/proxy';
import { playAll } from './games';
import { merge, report, stats, type Game } from './proxy-match';

const mode = (process.argv[2] ?? 'duel') as 'duel' | 'ffa';
const games = Number(process.argv[3] ?? 6);
const difficulty = Number(process.argv[4] ?? 2);
const skill = Number(process.argv[5] ?? 1);
const knobs: Partial<ProxyKnobs> = { ...preset(process.env.PRESET ?? 'default'), ...(process.env.PROXY ? JSON.parse(process.env.PROXY) : {}) };
const CAP = 12 * 60 * TICK_HZ;
const proxy = { skill, knobs };

console.log(`${mode}, difficulty ${difficulty}, skill ${skill}, ${games} games per row, terrain ${TERRAIN}, caves ${CAVES}, events ${EVENTS}${Object.keys(knobs).length ? `, knobs ${JSON.stringify(knobs)}` : ''}`);
const all = stats();
if (mode === 'duel') {
  const rows: Game[][] = [];
  for (const pers of PERSONALITIES as readonly Personality[]) {
    const row: Game[] = [];
    for (const [si, size] of (['small', 'medium'] as const).entries()) {
      for (let g = 0; g < games; g++) {
        const seat = g % 2;
        row.push({
          setup: {
            seed: 9100 + g * 7 + si * 1000,
            size,
            terrain: TERRAIN,
            caves: CAVES,
            events: EVENTS,
            players: [0, 1].map((i) => (i === seat ? { faction: i, team: i, human: true } : { faction: i, team: i, human: false, bot: { difficulty, personality: pers } })),
          },
          seat,
          proxy,
          cap: CAP,
        });
      }
    }
    rows.push(row);
  }
  const played = await playAll(rows.flat());
  rows.forEach((row, r) => {
    const s = stats();
    for (const g of played.slice(r * row.length, (r + 1) * row.length)) merge(s, g);
    report(PERSONALITIES[r], s, false);
    merge(all, s);
  });
} else {
  const list: Game[] = [];
  for (let g = 0; g < games; g++) {
    const rng = new Rng(4400 + g);
    const seat = g % 4;
    list.push({
      setup: {
        seed: 4400 + g * 13,
        size: 'medium',
        terrain: TERRAIN,
        caves: CAVES,
        events: EVENTS,
        players: [0, 1, 2, 3].map((i) => (i === seat ? { faction: i, team: i, human: true } : { faction: i, team: i, human: false, bot: { difficulty, personality: rng.pick(PERSONALITIES) } })),
      },
      seat,
      proxy,
      cap: CAP,
    });
  }
  for (const s of await playAll(list)) merge(all, s);
}
report('ALL', all, mode === 'ffa');
