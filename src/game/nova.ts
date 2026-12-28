/**
 * Who a Nova would hit, for the game view's "wait for it" toast and the
 * tutorial's Nova lesson (#338): one reach check, the radius the sim uses.
 */
import { novaRadius } from '../sim/commands';
import { sizeOf } from '../sim/rules';
import { WILD_SWARM, type World } from '../sim/world';

/**
 * Is a target inside the Nova that `n` dots centered on (cx, cy) would cast?
 * Targets are units hostile to `human`, or with `wild`, the wild swarm only.
 * `mult`: the caster's Nova radius mod.
 */
export function inNova(w: World, human: number, cx: number, cy: number, n: number, mult: number, wild: boolean): boolean {
  const r = novaRadius(n, mult) * sizeOf(w, 'nova');
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || (wild ? w.wild[i] !== WILD_SWARM : !w.hostile(w.owner[i], human))) continue;
    if ((w.x[i] - cx) ** 2 + (w.y[i] - cy) ** 2 < r * r) return true;
  }
  return false;
}
