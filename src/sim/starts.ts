import { Kind, NEST_KIND, NestType, START } from './constants';
import { hashString } from './rng';
import type { NestSpec } from './mapgen/params';
import type { MatchSetup } from './setup';
import type { Nest, World } from './world';

/** The bot rule's start type (#514): seeded by seat, never the world's rng, so the map's draws don't shift. */
export function startPick(setup: MatchSetup, seat: number): number {
  if (setup.players[seat].human && START.human >= 0) return START.human;
  const t = START.types[seat];
  if (t !== undefined && t >= 0) return t;
  if (START.rule === 'hive') return NestType.Hive;
  if (START.rule === 'personality') {
    const p = setup.players[seat].bot?.personality;
    return p === 'rusher' ? NestType.Swift : p === 'turtler' ? NestType.Forge : p === 'opportunist' ? NestType.Spire : NestType.Hive;
  }
  return START.pool[hashString(`${setup.seed}:${seat}`) % START.pool.length];
}

/** The map's nests with START applied (#514). Hand-made maps (tutorial) keep theirs. */
export function startSpecs(setup: MatchSetup, nests: NestSpec[]): NestSpec[] {
  if (START.mode === 'off' || START.mode === 'mix' || setup.map) return nests;
  const out = nests.map((s) => ({ ...s }));
  const open = (seat: number, t: number) => (setup.players[seat].nestTypes ?? ~0) & (1 << t);
  for (let seat = 0; seat < setup.players.length; seat++) {
    const t = startPick(setup, seat);
    if (!open(seat, t)) continue;
    const cap = out.find((s) => s.player === seat && s.capital !== false);
    if (!cap) continue;
    if (START.mode === 'pick') cap.type = t;
    else {
      // natural: the nearest neutral nest to the start, ties by index
      let best = -1, bd = Infinity;
      out.forEach((s, i) => {
        if (s.player >= 0 || s.key || s.type === NestType.Bastion) return;
        const d = (s.x - cap.x) ** 2 + (s.y - cap.y) ** 2;
        if (d < bd) (bd = d), (best = i);
      });
      if (best >= 0) out[best].type = t;
    }
  }
  return out;
}

/** The kind a mixed start spawns next (#514), or -1 for its own. `spawned` advances the cycle. */
export function peekStartKind(w: World, n: Nest): number {
  if (START.mode !== 'mix' || !n.capital) return -1;
  if (START.mix === 'cycle') return START.cycle[(n.startSpawns ?? 0) % START.cycle.length];
  // follow: the Forge, Spire or Den type its owner holds most (fully held), ties to the lower type
  const count = [0, 0, 0, 0];
  for (const m of w.nests) if (m.owner === n.owner && m.control >= 1 && m.type >= NestType.Forge && m.type <= NestType.Swift) count[m.type]++;
  let best = 0;
  for (let t = NestType.Forge; t <= NestType.Swift; t++) if (count[t] > count[best]) best = t;
  return best ? NEST_KIND[best] : Kind.Dot;
}

/** A mixed start spawned one (#514): next in its cycle. */
export function startSpawned(n: Nest): void {
  if (START.mode === 'mix' && START.mix === 'cycle' && n.capital) n.startSpawns = (n.startSpawns ?? 0) + 1;
}
