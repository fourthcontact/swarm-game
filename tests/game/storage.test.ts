import { describe, expect, it } from 'vitest';
import { readJson, readKey, removeKey, storedKeys, writeJson, writeKey } from '../../src/common/storage';
import { stubStorage } from '../storage';

// The one localStorage helper (#324): every caller relies on it never throwing.
describe('common/storage', () => {
  it('reads, writes and removes strings and JSON', () => {
    const mem = stubStorage();
    writeKey('swarm.a', '1');
    writeJson('swarm-b', { x: 2 });
    expect(readKey('swarm.a')).toBe('1');
    expect(mem.get('swarm-b')).toBe('{"x":2}');
    expect(readJson('swarm-b', (v) => v.x as number, 0)).toBe(2);
    expect(storedKeys()).toEqual(['swarm.a', 'swarm-b']);
    removeKey('swarm.a');
    expect(readKey('swarm.a')).toBeNull();
  });

  it('falls back on a missing or empty key, bad JSON, or a parse that throws', () => {
    const mem = stubStorage();
    expect(readJson('none', () => 'parsed', 'fallback')).toBe('fallback');
    mem.set('empty', '');
    expect(readJson('empty', () => 'parsed', 'fallback')).toBe('fallback');
    mem.set('bad', '{nope');
    expect(readJson('bad', () => 'parsed', 'fallback')).toBe('fallback');
    mem.set('null', 'null');
    expect(readJson('null', (v) => v.field as string, 'fallback')).toBe('fallback');
  });

  it('never throws when storage is missing or refuses', () => {
    const g = globalThis as { localStorage?: unknown };
    stubStorage(); // restores localStorage after the test
    delete g.localStorage;
    expect(readKey('k')).toBeNull();
    expect(readJson('k', () => 1, 0)).toBe(0);
    expect(storedKeys()).toEqual([]);
    expect(() => (writeKey('k', 'v'), writeJson('k', 1), removeKey('k'))).not.toThrow();
    g.localStorage = { setItem: () => { throw new Error('QuotaExceededError'); } };
    expect(() => writeJson('k', { big: true })).not.toThrow();
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(() => writeJson('k', cyclic)).not.toThrow();
  });
});
