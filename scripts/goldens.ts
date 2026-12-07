// Golden outputs (#318): hashes of map generation and campaign run maps over a
// fixed spread of inputs, checked against tests/fixtures/golden/ by
// tests/tools/golden.test.ts and CI, so a refactor that changes either fails. A
// change meant to alter them regenerates the files (README > Tools > Golden outputs).
import { CLASSIC_LAYOUTS, generateMap, MAP_FORMS, MAP_LAYOUTS, type MapParams, type MapSize } from '../src/sim/mapgen';
import { hashString } from '../src/sim/rng';
import { nodeSetup } from '../src/campaign/battle';
import { DIFFICULTIES, newRun } from '../src/campaign/run';

/** A number JSON can't tell apart from another (NaN, ±Infinity, -0), as a string. */
const num = (x: number): number | string => (Object.is(x, -0) ? '-0' : Number.isFinite(x) ? x : String(x));

/**
 * A stable hash of any plain value. Object keys are sorted, so building the
 * same object in another order hashes the same. Typed arrays hash as arrays,
 * floats exactly as JSON writes them, and NaN, ±Infinity and -0 apart.
 */
export function hashOf(v: unknown): string {
  const json = JSON.stringify(v, (_k, x: unknown) => {
    if (typeof x === 'number') return num(x);
    if (ArrayBuffer.isView(x) && !(x instanceof DataView)) return Array.from(x as unknown as ArrayLike<number>, num);
    if (x && typeof x === 'object' && !Array.isArray(x)) return Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as Record<string, unknown>)[k]]));
    return x;
  });
  return hashString(json ?? 'undefined').toString(16).padStart(8, '0');
}

const SIZES: readonly MapSize[] = ['small', 'medium', 'large'];

/**
 * Giant maps (#389), after the rest so their seeds leave the other lines as
 * they were: every form × layout at 6, 9 and 12 players, the 9 with key nests
 * and the 12 with a fortress. 120 lines, so the dump stays a multiple of 60.
 */
const GIANT: readonly { players: number; keys?: number; fortress?: number }[] = [{ players: 6 }, { players: 9, keys: 3 }, { players: 12, fortress: 0 }];

/**
 * The layouts #409 added, after the rest so their seeds leave those lines as
 * they were: every form × new layout × size, for a 1v1, even teams (which
 * these layouts read), a 4-player FFA and teams with key nests. 480 lines.
 */
const NEW_LAYOUTS = MAP_LAYOUTS.filter((l) => !CLASSIC_LAYOUTS.includes(l));
const NEW_SIZES: readonly MapSize[] = ['medium', 'large', 'giant'];
/**
 * Fixed gates (#408), after the rest: sides and strip on Large and Giant, with
 * the seed picking the form, for even teams, five seeds each. 60 lines.
 */
const GATED: readonly { size: MapSize; teams: number[]; keys?: number }[] = [
  { size: 'large', teams: [0, 0, 1, 1] },
  { size: 'large', teams: [0, 0, 0, 1, 1, 1], keys: 3 },
  { size: 'giant', teams: [0, 0, 0, 1, 1, 1] },
];
const TEAMED: readonly { teams: number[]; keys?: number }[] = [{ teams: [0, 1] }, { teams: [0, 0, 1, 1] }, { teams: [0, 0, 0, 1, 1, 1] }, { teams: [0, 1, 2, 3] }, { teams: [0, 0, 1, 1, 2, 2], keys: 3 }];

/**
 * One line per map: every form × layout × size × player count × keys ×
 * fortress, then the GIANT ones. All of them take over a minute, so the vitest suite checks every
 * `every`th line (`every` > 1 leaves the others out); CI checks them all.
 * `offset` picks which of every `every` lines to keep: CI splits the dump
 * into parts this way and runs them at once.
 */
export function mapDump(every = 1, offset = 0): string[] {
  const out: string[] = [];
  let seed = 0, line = 0;
  const dump = (p: MapParams) => {
    if (line++ % every !== offset) return;
    const name = `${p.form ?? 'any'} ${p.layout} ${p.size} ${p.players}p${p.teams ? ` teams ${p.teams.join('')}` : ''}${p.keys ? ` keys ${p.keys}` : ''}${p.fortress !== undefined ? ' fortress' : ''}${p.gates ? ' gates' : ''}`;
    try {
      const m = generateMap(p);
      out.push(`${name}: ${hashOf(m)} ${m.width}x${m.height} nests ${m.nests.length} fill ${m.fill ?? '-'}${m.gates ? ` gates ${m.gates.length}` : ''}`);
    } catch (e) {
      out.push(`${name}: throws ${(e as Error).message}`);
    }
  };
  for (const form of MAP_FORMS)
    for (const layout of CLASSIC_LAYOUTS)
      for (const size of SIZES)
        for (let players = 2; players <= 6; players++)
          for (const keys of [undefined, 3])
            for (const fortress of [undefined, 0]) dump({ seed: ++seed, size, players, terrain: 'standard', events: 'normal', form, layout, keys, fortress });
  seed = 100_000;
  for (const form of MAP_FORMS)
    for (const layout of CLASSIC_LAYOUTS)
      for (const g of GIANT) dump({ seed: ++seed, size: 'giant', terrain: 'standard', events: 'normal', form, layout, ...g });
  seed = 200_000;
  for (const form of MAP_FORMS)
    for (const layout of NEW_LAYOUTS)
      for (const size of NEW_SIZES)
        for (const t of TEAMED) dump({ seed: ++seed, size, players: t.teams.length, terrain: 'standard', events: 'normal', form, layout, ...t });
  seed = 300_000;
  for (const layout of ['sides', 'strip'] as const)
    for (const g of GATED)
      for (let k = 0; k < 10; k++) dump({ seed: ++seed, players: g.teams.length, terrain: 'standard', events: 'normal', layout, gates: true, ...g });
  return out;
}

/**
 * One line per run: the run map from newRun, and every node's battle setup, over a spread of
 * seeds and difficulties. The run map uses Math.sin, Math.atan2 and friends
 * (src/campaign/ is not the sim), so this golden is checked on Node only; it
 * matched under Bun 1.4.4 when it was made.
 */
export function runDump(): string[] {
  const out: string[] = [];
  for (let k = 0; k < 12; k++)
    for (const difficulty of DIFFICULTIES) {
      const seedText = `golden ${k}`;
      const run = newRun(seedText, k % 6, 'swarm', 0, difficulty);
      const setups = run.nodes.map((_n, id) => nodeSetup(run, id));
      const kinds = run.nodes.map((n) => n.kind[0]).join('');
      out.push(`${seedText} ${difficulty}: run ${hashOf(run)} setups ${hashOf(setups)} nodes ${run.nodes.length} heart ${run.heart} ${kinds}`);
    }
  return out;
}
