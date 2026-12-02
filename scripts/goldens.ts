// Golden outputs (#318): hashes of map generation and campaign run maps over a
// fixed spread of inputs, checked against tests/fixtures/golden/ by
// tests/golden.test.ts and CI, so a refactor that changes either fails. A
// change meant to alter them regenerates the files (README > Tools > Golden outputs).
import { generateMap, MAP_FORMS, MAP_LAYOUTS, type MapParams, type MapSize } from '../src/sim/mapgen';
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
 * One line per map: every form × layout × size × player count × keys ×
 * fortress. All of them take over a minute, so the vitest suite checks every
 * `every`th line (`every` > 1 leaves the others out); CI checks them all.
 * `offset` picks which of every `every` lines to keep: CI splits the dump
 * into parts this way and runs them at once.
 */
export function mapDump(every = 1, offset = 0): string[] {
  const out: string[] = [];
  let seed = 0;
  for (const form of MAP_FORMS)
    for (const layout of MAP_LAYOUTS)
      for (const size of SIZES)
        for (let players = 2; players <= 6; players++)
          for (const keys of [undefined, 3])
            for (const fortress of [undefined, 0]) {
              const p: MapParams = { seed: ++seed, size, players, terrain: 'standard', events: 'normal', form, layout, keys, fortress };
              if ((seed - 1) % every !== offset) continue;
              const name = `${form} ${layout} ${size} ${players}p${keys ? ` keys ${keys}` : ''}${fortress !== undefined ? ' fortress' : ''}`;
              try {
                const m = generateMap(p);
                out.push(`${name}: ${hashOf(m)} ${m.width}x${m.height} nests ${m.nests.length} fill ${m.fill ?? '-'}`);
              } catch (e) {
                out.push(`${name}: throws ${(e as Error).message}`);
              }
            }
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
