/**
 * localStorage that never throws (#324). Storage can be missing or full
 * (private mode, a sandboxed iframe, Node in tests), and losing a setting is
 * never worth an error. Keys are passed through as they are: they mix `swarm.`
 * and `swarm-` prefixes, and renaming one would orphan players' saves.
 */

/** The stored string, or null if it's missing or storage is unavailable. */
export function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Store a string; a failure means it's kept for this session only. */
export function writeKey(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage full or unavailable */
  }
}

export function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

/**
 * Parse a stored JSON value with `parse`, or return `fallback` if the key is
 * missing or empty, storage is unavailable, the JSON is bad, or `parse` throws.
 * `parse` runs inside the same catch, so it can read fields without guarding.
 */
export function readJson<T>(key: string, parse: (value: any) => T, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? parse(JSON.parse(raw)) : fallback;
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable */
  }
}

/** Every stored key, or none if storage is unavailable. */
export function storedKeys(): string[] {
  const keys: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key !== null) keys.push(key);
    }
  } catch {
    /* storage unavailable */
  }
  return keys;
}
