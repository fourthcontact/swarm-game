// Attune from a box select (#534): the nests a selection can retype. A box
// drag that catches your dots usually catches the nest under them too, so the
// strip works on the selection's nests whether or not dots came with them.
import { ATTUNE, NestType } from '../sim/constants';
import { attuneBlock } from '../sim/doctrine';
import type { Nest, World } from '../sim/world';

/**
 * The selected nests p could retype at all: p's own, not a capital or a
 * Bastion, in id order. Others in the box (enemy, neutral, allied, capital,
 * Bastion) are left out; none left means no strip. Empty with attune off.
 */
export function attuneTargets(w: World, p: number, nests: Iterable<number>): Nest[] {
  if (!(ATTUNE.on || w.rules.retype) || p < 0) return [];
  const out: Nest[] = [];
  for (const id of nests) {
    const n = w.nests[id];
    if (n && n.owner === p && !n.capital && n.type !== NestType.Bastion) out.push(n);
  }
  return out.sort((a, b) => a.id - b.id);
}

/** Of `targets`, those an attune to `type` would change now (not already that type, recovered, unlocked). */
export function attuneChanges(w: World, p: number, targets: readonly Nest[], type: number): Nest[] {
  return targets.filter((n) => attuneBlock(w, p, n, type) === null);
}
