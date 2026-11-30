/** Disjoint sets over 0..n-1, with path compression (#325). */
export class UnionFind {
  private readonly parent: Int32Array;

  constructor(n: number) {
    this.parent = new Int32Array(n);
    for (let i = 0; i < n; i++) this.parent[i] = i;
  }

  find(i: number): number {
    const p = this.parent;
    let root = i;
    while (p[root] !== root) root = p[root];
    while (p[i] !== root) {
      const next = p[i];
      p[i] = root;
      i = next;
    }
    return root;
  }

  /** Join a's set into b's. False if they were already one set. */
  union(a: number, b: number): boolean {
    const ra = this.find(a), rb = this.find(b);
    if (ra === rb) return false;
    this.parent[ra] = rb;
    return true;
  }
}
