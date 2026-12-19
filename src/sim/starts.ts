/**
 * Choose your start (#514). Every start used to be a Hive, so about half of
 * every army's Swarmers came from a nest nobody chose (origin-probe, #511).
 * With MatchSetup.startPick on, a player retypes their start by the `start`
 * command during the opening and the first START_PICK.secs seconds after
 * GO, as often as they like in that time. Bots pick at GO.
 */
import { NEST_RADIUS, START_PICK } from './constants';
import { hashString } from './rng';
import { pushFx, type Nest, type World } from './world';

/** p's start nest, while it is still p's. */
export function startNest(w: World, p: number): Nest | undefined {
  return w.nests.find((n) => n.capital && n.owner === p);
}

/** Whether p may pick a start type now. */
export function canPickStart(w: World, p: number): boolean {
  if (!w.startUntil || w.tick > w.startUntil || w.over) return false;
  const n = startNest(w, p);
  // a stronghold's citadel stays what it is
  return !!n && n.id !== w.citadel;
}

/** Why a pick does nothing, as commands.ts's rejects, or null once done. */
export function pickStart(w: World, p: number, type: number): 'locked' | 'target' | 'needless' | null {
  if (!canPickStart(w, p)) return 'locked';
  if (!START_PICK.types.includes(type) || !(w.factions[p].nestTypes & (1 << type))) return 'target';
  const n = startNest(w, p)!;
  if (n.type === type) return 'needless';
  n.type = type;
  n.r = NEST_RADIUS[type];
  pushFx(w, 'retype', n.x, n.y, p, n.r, n.id);
  return null;
}

/** A bot's pick: one of START_PICK.types, seeded by the match and faction, so it draws nothing from any rng. */
export function botStartPick(w: World, f: number): number {
  return START_PICK.types[hashString(`start:${w.seed}:${f}`) % START_PICK.types.length];
}
