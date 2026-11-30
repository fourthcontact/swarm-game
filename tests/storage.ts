import { onTestFinished } from 'vitest';

// Kept out of helpers.ts (#322): probe scripts import botMatch from there under
// vite-node, and importing vitest outside its runner throws.

/**
 * A Map-backed localStorage on globalThis, as the browser has (#322). It is
 * put back as it was when the test ends, pass or fail, so it can't leak into
 * the next test. Call it inside a test. Returns the backing map.
 */
export function stubStorage(): Map<string, string> {
  const mem = new Map<string, string>();
  const g = globalThis as { localStorage?: unknown };
  const had = 'localStorage' in g;
  const before = g.localStorage;
  g.localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() {
      return mem.size;
    },
  };
  onTestFinished(() => {
    if (had) g.localStorage = before;
    else delete g.localStorage;
  });
  return mem;
}
