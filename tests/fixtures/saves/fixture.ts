/**
 * Save fixtures (#319): browser-storage entries written by older builds,
 * kept as they were so today's loaders are tested against real old saves.
 * See README.md in this folder.
 */

export interface SaveFixture {
  /** what it is; the tests pick their checks by it */
  kind: string;
  about: string;
  /** the build that wrote it */
  captured: { tag: string; date: string };
  storage: 'localStorage' | 'sessionStorage' | 'indexedDB';
  /** the storage key (IndexedDB: `db/store/key`) */
  key: string;
  /** the entry, parsed, when it's a JSON object or array; byte arrays as `{ $bytes: base64 }` */
  value?: unknown;
  /** the entry's text as stored, when it isn't */
  raw?: string;
}

/** A Storage held in memory. */
export function memoryStorage(): Storage {
  const mem = new Map<string, string>();
  return {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() {
      return mem.size;
    },
  };
}

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export const fromBase64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** A fixture's value with every `{ $bytes }` turned back into a Uint8Array, as IndexedDB hands it back. */
export function revive<T>(v: unknown): T {
  if (Array.isArray(v)) return v.map((x) => revive(x)) as T;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.$bytes === 'string' && Object.keys(o).length === 1) return fromBase64(o.$bytes) as T;
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, revive(x)])) as T;
  }
  return v as T;
}

/** The entry's text as the game stored it. */
export const rawOf = (f: SaveFixture): string => f.raw ?? JSON.stringify(f.value);

const FILES = import.meta.glob<SaveFixture>('./*.json', { import: 'default', eager: true });

/** Every fixture in this folder, by file name. */
export function allFixtures(): { file: string; f: SaveFixture }[] {
  return Object.keys(FILES)
    .sort()
    .map((p) => ({ file: p.slice(2), f: FILES[p] }));
}
