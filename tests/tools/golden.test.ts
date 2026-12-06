import { describe, expect, it } from 'vitest';
import { mapDump, runDump } from '../../scripts/goldens';

// Golden outputs (#318): refactors must leave maps and run maps bit-identical.
// A change meant to alter them regenerates the files (README > Tools > Golden outputs).
const FILES = import.meta.glob<string>('../fixtures/golden/*.txt', { query: '?raw', import: 'default', eager: true });
const golden = (name: string): string[] => (FILES[`../fixtures/golden/${name}`] ?? '').trimEnd().split(/\r?\n/);

/** Every 7th map here (7 shares no factor with the 20 combos per size, so the sample covers them all); CI checks every map under Node and Bun. */
const MAP_EVERY = 7;

/** On CI the goldens job checks every map, so the sample is skipped there. Tests have no Node types, hence the cast. */
const ON_CI = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CI;

describe('golden outputs (#318)', () => {
  it('campaign run maps and their battle setups match rundump.txt', () => {
    expect(runDump()).toEqual(golden('rundump.txt'));
  });

  it.skipIf(ON_CI)('generated maps match mapdump.txt (a sample)', () => {
    const want = golden('mapdump.txt');
    expect(want.length).toBe(2520);
    expect(mapDump(MAP_EVERY)).toEqual(want.filter((_l, i) => i % MAP_EVERY === 0));
  }, 60_000);
});
