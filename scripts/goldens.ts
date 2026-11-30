// Golden outputs (#318): hashes of map generation and campaign run maps over a
// fixed spread of inputs, checked against tests/fixtures/golden/ by
// tests/golden.test.ts and CI, so a refactor that changes either fails. A
// change meant to alter them regenerates the files (README > Tools > Golden outputs).
import { generateMap, MAP_FORMS, MAP_LAYOUTS, type MapParams, type MapSize } from '../src/sim/mapgen';
import { hashString } from '../src/sim/rng';
import { nodeSetup } from '../src/campaign/battle';
import { DIFFICULTIES, newRun } from '../src/campaign/run';

/** A stable hash of any plain value: typed arrays as arrays, floats exactly as JSON writes them. */
export function hashOf(v: unknown): string {
  const json = JSON.stringify(v, (_k, x: unknown) => (ArrayBuffer.isView(x) && !(x instanceof DataView) ? Array.from(x as unknown as ArrayLike<number>) : x));
  return hashString(json ?? 'undefined').toString(16).padStart(8, '0');
}

const SIZES: readonly MapSize[] = ['small', 'medium', 'large'];

/**
 * One line per map: every form × layout × size × player count × keys ×
 * fortress. All of them take over a minute, so the vitest suite checks every
 * `every`th line (`every` > 1 leaves the others out); CI checks them all.
 */
export function mapDump(every = 1): string[] {
  const out: string[] = [];
  let seed = 0;
  for (const form of MAP_FORMS)
    for (const layout of MAP_LAYOUTS)
      for (const size of SIZES)
        for (let players = 2; players <= 6; players++)
          for (const keys of [undefined, 3])
            for (const fortress of [undefined, 0]) {
              const p: MapParams = { seed: ++seed, size, players, terrain: 'standard', events: 'normal', form, layout, keys, fortress };
              if ((seed - 1) % every) continue;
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

/** One line per run: the run map from newRun, and every node's battle setup, over a spread of seeds and difficulties. */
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
