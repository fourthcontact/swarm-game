import type { World } from '../sim/world';

/** Client-only selection state. The sim never sees it; commands carry uids. */
export class Selection {
  units = new Set<number>();
  nests = new Set<number>();
  /**
   * With group labels (#456) dots lead a mixed selection: its orders leave the nests'
   * rally points alone, and the nests go when the dots do (else the next order
   * would move the rally points after all).
   */
  dotsLead = false;
  private groups = new Map<number, { units: number[]; nests: number[] }>();

  get empty(): boolean {
    return this.units.size === 0 && this.nests.size === 0;
  }

  /** An order moves the selected nests' rally points. */
  get rallies(): boolean {
    return this.nests.size > 0 && !(this.dotsLead && this.units.size);
  }

  clear(): void {
    this.units.clear();
    this.nests.clear();
  }

  set(units: Iterable<number>, nests: Iterable<number>, additive: boolean): void {
    if (!additive) this.clear();
    for (const u of units) this.units.add(u);
    for (const n of nests) this.nests.add(n);
  }

  /** Drop dead units and nests we no longer own. */
  prune(w: World, human: number): void {
    const had = this.units.size;
    for (const u of this.units) if (!w.uidToSlot.has(u)) this.units.delete(u);
    for (const n of this.nests) if (w.nests[n]?.owner !== human) this.nests.delete(n);
    if (this.dotsLead && had && !this.units.size) this.nests.clear();
  }

  mask(w: World, out: Uint8Array): Uint8Array {
    out.fill(0, 0, w.n);
    for (const u of this.units) {
      const s = w.uidToSlot.get(u);
      if (s !== undefined) out[s] = 1;
    }
    return out;
  }

  saveGroup(k: number): void {
    this.groups.set(k, { units: [...this.units], nests: [...this.nests] });
  }

  /** Its dead dots stay out: `prune` would take them for dots that just died, and drop the nests with them. */
  recallGroup(k: number, w: World): boolean {
    const g = this.groups.get(k);
    if (!g) return false;
    this.set(g.units.filter((u) => w.uidToSlot.has(u)), g.nests, false);
    return true;
  }
}
