import { describe, expect, it } from 'vitest';

// The lobby screens ride in the lazy net/mp chunk (#162). ui/lobby/ also holds
// roomExit.ts, which the main chunk imports by its own path (#340). A value
// import of ui/lobby/index from anywhere but net/mp would pull the whole lobby
// (and qrcode-generator) into the main chunk without any error, so check for it.
const SOURCES = import.meta.glob<string>('../../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
const LOBBY = 'src/ui/lobby';

/** `from` resolved against the importing file, as a repo path. */
function resolve(file: string, from: string): string {
  const parts = file.replace(/^(\.\.\/)+/, '').split('/').slice(0, -1);
  for (const p of from.split('/')) {
    if (p === '..') parts.pop();
    else if (p !== '.') parts.push(p);
  }
  return parts.join('/');
}

describe('lobby chunk (#340)', () => {
  it('only net/mp imports values from ui/lobby; others use import type or ui/lobby/roomExit', () => {
    const bad: string[] = [];
    for (const [f, src] of Object.entries(SOURCES)) {
      if (f === '../../src/net/mp.ts' || f.startsWith(`../../${LOBBY}/`)) continue;
      for (const m of src.matchAll(/^(?:import|export)\s+(type\s+)?[^;]*?from\s+'(\.[^']*)'/gms)) {
        if (!m[1] && resolve(f, m[2]) === LOBBY) bad.push(`${f}: ${m[0].split('\n')[0]}`);
      }
    }
    expect(Object.keys(SOURCES).length).toBeGreaterThan(50);
    expect(bad).toEqual([]);
  });
});
