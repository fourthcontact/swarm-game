// Feeding nests (#344): repairing a damaged nest once the threat is gone, and
// levelling up a safe one while the match is young enough for it to pay back.
import { ESCALATION, MAX_LEVEL, NestType, UPGRADE_COST, UPGRADE_PICK_RADIUS } from '../../constants';
import { paceOf } from '../../playtest';
import { feedNeed } from '../../commands';
import type { Nest, World } from '../../world';
import { UPGRADE_BOT } from './config';
import type { ThinkCtx } from './context';
import type { Bot } from './index';

/**
 * 3) Feed nests when there is slack: repair a damaged nest once the
 * threat is gone, or level up a safe one while the match is young enough
 * for it to pay back. Pick the nest that has idle dots close by.
 */
export function feed(b: Bot, w: World, t: ThinkCtx): void {
  const { me, idle, hostile, mine, used, threatened } = t;
  // Counted once per nest: the upgrade orders below move nobody and free no dots (#315).
  const nearCount = new Map<number, number>();
  const nearIdle = (n: Nest) => {
    let k = nearCount.get(n.id);
    if (k !== undefined) return k;
    k = 0;
    for (const s of idle) {
      if (!used.has(s) && (w.x[s] - n.x) ** 2 + (w.y[s] - n.y) ** 2 <= UPGRADE_PICK_RADIUS ** 2) k++;
    }
    nearCount.set(n.id, k);
    return k;
  };
  for (const n of mine) {
    if (n.control < UPGRADE_BOT.repairBelow && hostile[n.id] === 0 && n.feedIncoming === 0 && nearIdle(n) >= feedNeed(n)) {
      b.issue(w, { t: 'upgrade', p: me, nest: n.id });
    }
  }
  const young = w.tick < (paceOf(w)?.escalationAt(UPGRADE_BOT.lateRamp) ?? ESCALATION.start + ESCALATION.ramp * UPGRADE_BOT.lateRamp);
  if (!threatened && young && mine.length > 0 && b.rng.next() < b.d.upgradeSkill * b.p.upgrade * 0.5) {
    let pick: Nest | null = null, pickScore = 0;
    for (const n of mine) {
      if (n.level >= MAX_LEVEL || n.control < 1 || n.feedIncoming > 0 || hostile[n.id] > 0) continue;
      const cost = UPGRADE_COST[n.level] - n.feedProgress;
      const near = nearIdle(n);
      if (near < cost * UPGRADE_BOT.slack) continue;
      // Cheap levels first; Turtlers favor Bastions; a level-3 power nest is a bonus.
      let score = 1 / cost;
      if (n.type === NestType.Bastion) score *= b.p.bastion;
      if (n.level === 2 && n.type !== NestType.Hive) score *= 1.2;
      if (score > pickScore) {
        pickScore = score;
        pick = n;
      }
    }
    if (pick) b.issue(w, { t: 'upgrade', p: me, nest: pick.id });
  }
}
