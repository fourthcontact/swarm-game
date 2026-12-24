// Attuning nests (#461): retype a safe nest toward the counter of what rivals
// field, or to complete a doctrine. Off, and drawing nothing from the rng,
// while ATTUNE is off.
import { ATTUNE, ATTUNE_TYPES, DOCTRINE, Kind, NEUTRAL, NestType } from '../../constants';
import { attuneBlock, doctrineOf } from '../../doctrine';
import type { Nest, World } from '../../world';
import { ATTUNE_BOT, WALL_BOT } from './config';
import type { ThinkCtx } from './context';
import type { Bot } from './index';

/** The kind each attunable type's spawn beats: Swarmers beat Spears, Shields beat Swarmers, Spears beat Shields. Raiders beat nothing in a fight. */
const BEATS: Record<number, number> = { [NestType.Hive]: Kind.Lancer, [NestType.Forge]: Kind.Dot, [NestType.Spire]: Kind.Tank, [NestType.Swift]: -1 };

/** How much a nest of `type` is worth to this bot now: its counter value, plus doctrine. */
export function typeValue(w: World, me: number, type: number, share: (k: number) => number, held: number[]): number {
  let v = 1 + (BEATS[type] >= 0 ? 1.2 * share(BEATS[type]) : 0);
  if (DOCTRINE.need > 0 && type !== NestType.Hive) {
    if (held[type] + 1 === DOCTRINE.need) v += ATTUNE_BOT.pair;
    else if (doctrineOf(w, me) === type) v += ATTUNE_BOT.held;
  }
  return v;
}

export function attune(b: Bot, w: World, t: ThinkCtx): void {
  // Retype (#534): the playtest rule opens attune with its own chance.
  const retype = !ATTUNE.on && !!w.rules.retype;
  if ((!ATTUNE.on && !retype) || t.opening || t.threatened) return;
  const { me, mine, hostile, myTeam } = t;
  if (w.factions[me].energy < ATTUNE.cost + ATTUNE_BOT.spare) return;
  if (b.rng.next() >= b.d.upgradeSkill * (retype ? WALL_BOT.retype : ATTUNE_BOT.chance)) return;

  // What rivals field, as in targeting's counter-picking: all of them, or the nearest one.
  const only = ATTUNE_BOT.nearest ? nearestRival(w, t) : -1;
  const mix = [0, 0, 0, 0];
  let total = 0;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] === NEUTRAL || w.teamOf[w.owner[i]] === myTeam) continue;
    if (only >= 0 && w.owner[i] !== only) continue;
    mix[w.kind[i]]++;
    total++;
  }
  const share = (k: number) => (total > 20 ? mix[k] / total : 0);
  const held = [0, 0, 0, 0, 0];
  for (const n of mine) if (n.control >= 1) held[n.type]++;

  let pick: Nest | null = null, to = -1, best = ATTUNE_BOT.gain;
  for (const n of mine) {
    // Never one under threat, nor a level-3 nest while attuning costs levels.
    if (hostile[n.id] > 0 || (n.level >= 3 && ATTUNE.levels > 0)) continue;
    if (ATTUNE_BOT.keepHive && n.type === NestType.Hive) continue;
    const now = typeValue(w, me, n.type, share, held);
    for (const type of ATTUNE_TYPES) {
      if (attuneBlock(w, me, n, type) || (ATTUNE_BOT.keepHive && type === NestType.Hive)) continue;
      const gain = typeValue(w, me, type, share, held) - now - (n.level >= 2 ? ATTUNE_BOT.level2 * ATTUNE.levels : 0);
      if (gain > best) {
        best = gain;
        pick = n;
        to = type;
      }
    }
  }
  if (pick) b.issue(w, { t: 'attune', p: me, nest: pick.id, type: to });
}

/** The rival faction with a nest nearest this bot's home (t.hx, t.hy), ties to the lower id; -1 if none. */
function nearestRival(w: World, t: ThinkCtx): number {
  let best = -1, bd = Infinity;
  for (const n of w.nests) {
    if (n.owner < 0 || n.owner === NEUTRAL || w.teamOf[n.owner] === t.myTeam) continue;
    const d = (n.x - t.hx) ** 2 + (n.y - t.hy) ** 2;
    if (d < bd || (d === bd && n.owner < best)) {
      bd = d;
      best = n.owner;
    }
  }
  return best;
}
