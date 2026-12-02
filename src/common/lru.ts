/**
 * A Map that keeps only its `max` most recently used entries (#317): for
 * caches keyed by something that keeps changing, like each run's node seeds.
 */
export class Lru<K, V> {
  private m = new Map<K, V>();
  constructor(readonly max: number) {}

  get size(): number {
    return this.m.size;
  }

  has(k: K): boolean {
    return this.m.has(k);
  }

  /** The value, now the most recently used. */
  get(k: K): V | undefined {
    const v = this.m.get(k);
    if (v === undefined) return undefined;
    // A Map iterates in insertion order: re-insert to move it to the back.
    this.m.delete(k);
    this.m.set(k, v);
    return v;
  }

  set(k: K, v: V): this {
    this.m.delete(k);
    this.m.set(k, v);
    while (this.m.size > this.max) this.m.delete(this.m.keys().next().value as K);
    return this;
  }
}
