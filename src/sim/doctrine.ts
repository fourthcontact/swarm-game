// Doctrine (#461): the nest type a player holds most of gives its kind a
// strain. Derived each tick from nest owner, type and control, and kept on the
// faction only so a tie can keep the doctrine already held. It never touches
// FactionMods: those come from the match setup, and a snapshot or replay
// restores from them.
import { ATTUNE, ATTUNE_TYPES, DOCTRINE, Kind, NEUTRAL, NestType, RETYPE } from './constants';
import { pushFx, type Nest, type World } from './world';

/** The types that make a doctrine, and the kind each one's strain is for. */
const TYPES = [NestType.Forge, NestType.Spire, NestType.Swift] as const;
const held = new Int32Array(NEUTRAL * TYPES.length);

/** Recount every faction's doctrine. Called at the top of updateNests; does nothing while DOCTRINE.need is 0. */
export function updateDoctrine(w: World): void {
  if (DOCTRINE.need <= 0) return;
  held.fill(0);
  for (const n of w.nests) {
    if (n.owner < 0 || n.owner >= NEUTRAL || n.control < 1) continue;
    const k = TYPES.indexOf(n.type as (typeof TYPES)[number]);
    // A type the faction hasn't unlocked spawns Swarmers, so it makes no doctrine (campaign).
    if (k >= 0 && w.factions[n.owner].nestTypes & (1 << n.type)) held[n.owner * TYPES.length + k]++;
  }
  for (const f of w.factions) {
    // The wild swarms hold nests but play no doctrine.
    if (f.id >= NEUTRAL) continue;
    const base = f.id * TYPES.length;
    let best = -1, most = DOCTRINE.need - 1;
    for (let k = 0; k < TYPES.length; k++) {
      const c = held[base + k];
      // Ties keep the doctrine held, else the first type: no flicker between equal sets.
      if (c > most || (c === most && c >= DOCTRINE.need && TYPES[k] === f.doctrine)) {
        most = c;
        best = TYPES[k];
      }
    }
    if (best >= 0 || f.doctrine !== undefined) f.doctrine = best;
  }
}

/** The doctrine type faction `f` holds, or -1. */
export function doctrineOf(w: World, f: number): number {
  return w.factions[f]?.doctrine ?? -1;
}

/** Phalanx for a unit of kind `k` of faction `f`: the campaign strain, or a Forge doctrine's if larger. */
export function phalanxOf(w: World, f: number, k: number, own: number): number {
  return k === Kind.Tank && doctrineOf(w, f) === NestType.Forge ? Math.max(own, DOCTRINE.phalanx) : own;
}

/** Piercing for faction `f`'s Spears: the campaign strain, or a Spire doctrine. */
export function pierceLineOf(w: World, f: number, own: boolean): boolean {
  return own || doctrineOf(w, f) === NestType.Spire;
}

/** Arsonist for faction `f`'s Raiders: the campaign strain, or a Den doctrine's if larger. */
export function arsonOf(w: World, f: number, own: number): number {
  return doctrineOf(w, f) === NestType.Swift ? Math.max(own, DOCTRINE.arson) : own;
}

/**
 * Why player `p` can't attune nest `n` to `type` right now (#461), or null if
 * it can (energy aside: the command pays). The UI and bots ask this too.
 */
export function attuneBlock(w: World, p: number, n: Nest | undefined, type: number): 'locked' | 'target' | 'needless' | null {
  // Retype (#534): the playtest rule turns attune on for its match.
  if (!ATTUNE.on && !w.rules.retype) return 'locked';
  if (!n || n.owner !== p) return 'target';
  // The capital keeps everyone some Swarmers; a Bastion's Lockdown stays tied to its place on the map.
  if (n.capital || n.type === NestType.Bastion || !ATTUNE_TYPES.includes(type)) return 'target';
  // Only types this faction has unlocked (campaign), and only from a nest that has recovered.
  if (!(w.factions[p].nestTypes & (1 << type))) return 'locked';
  if (n.type === type) return 'needless';
  if (n.control < 1) return 'target';
  return null;
}

/** Retype nest `n` (#461): ATTUNE.levels down, control to ATTUNE.control, spawning starts over. The caller has paid. */
export function attuneNest(w: World, n: Nest, type: number, p: number): void {
  const prev = n.type;
  n.type = type;
  // Retype (#534): a changeover, so the nest stops spawning a few seconds.
  n.control = w.rules.retype ? RETYPE.control : ATTUNE.control;
  n.controller = p;
  n.spawnAcc = 0;
  n.feedProgress = 0;
  const level = Math.max(1, n.level - ATTUNE.levels);
  if (level < n.level) {
    n.level = level;
    pushFx(w, 'leveldown', n.x, n.y, p, n.r, n.id);
  }
  pushFx(w, 'attune', n.x, n.y, p, n.r, n.id, prev);
}
