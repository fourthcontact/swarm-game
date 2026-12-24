// The start of a think (#344): what the bot has, how strong each nest's
// surroundings are, and defending the nests under threat.
import { LEVEL, NEUTRAL, NestType, bastionTurret, UNIT_STATS } from '../../constants';
import { queryRadius } from '../../spatial';
import { UNIT_FEEDING, type Nest, type World } from '../../world';
import { nestMouths } from '../chokes';
import { CHOKE_BOT, CITADEL_BOT } from './config';
import { scratch, type ThinkCtx } from './context';
import type { Bot } from './index';
import { mouthUnderAttack } from './staging';
import { wallsBot } from '../../playtest';

/** Idle units, strength around each nest, owned nests and mouths: a new think's context. */
export function assess(b: Bot, w: World): ThinkCtx {
  const me = b.faction;
  const myTeam = w.teamOf[me];

  // Idle units: arrived at their order point and not fighting.
  const idle: number[] = [];
  let total = 0;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== me) continue;
    total++;
    // Dots queued at a gate (#407) sit by their order point, but aren't idle: they're on their way.
    // A Shield holding a wall (#534) stays on it: not idle, or defend and attack lift the wall.
    if (w.state[i] === UNIT_FEEDING || w.engaged[i] || w.via[i] || w.wallHold[i]) continue;
    const dx = w.ox[i] - w.x[i], dy = w.oy[i] - w.y[i];
    if (dx * dx + dy * dy <= (w.arrive[i] * 1.8 + 6) ** 2) idle.push(i);
  }

  // Strength around each nest. Drawn walls (#534) count as defence.
  const hostile: number[] = [];
  const friendly: number[] = [];
  const walls = w.walls?.length ? wallsBot().wallDefence(w, me) : null;
  for (const n of w.nests) {
    let h = 0, f = 0;
    queryRadius(w, n.x, n.y, n.r + 70, scratch);
    for (const s of scratch) {
      const wt = UNIT_STATS[w.kind[s]].weight;
      if (w.teamOf[w.owner[s]] === myTeam) f += wt;
      else h += wt;
    }
    if (n.type === NestType.Bastion && n.owner >= 0 && w.teamOf[n.owner] !== myTeam && n.control > 0.5) {
      // Roughly the dots a turret kills during a ~5s capture.
      const t = bastionTurret(n.owner, n.level);
      h += t.dps * t.targets * 0.5;
    }
    if (n.capital && n.owner >= 0 && n.owner !== NEUTRAL && w.teamOf[n.owner] !== myTeam) h += 10;
    // Upgraded nests shoot back too.
    else if (n.level >= 2 && n.type !== NestType.Bastion && n.owner >= 0 && n.owner !== NEUTRAL && w.teamOf[n.owner] !== myTeam) {
      h += LEVEL.turret.dps * LEVEL.turret.targets * 0.5;
    }
    if (walls) h += walls[n.id];
    hostile.push(h);
    friendly.push(f);
  }

  const mine = w.nests.filter((n) => n.owner === me);
  // Chokepoints: only on maps with walls, and only for bots that ever play them.
  const mouths = b.choke > 0 && w.terrain.hasWalls ? nestMouths(w) : null;
  const used = new Set<number>();
  const take = (cx: number, cy: number, count: number, maxDist: number): number[] => {
    const d2 = (s: number) => (w.x[s] - cx) ** 2 + (w.y[s] - cy) ** 2;
    const near: number[] = [];
    for (const s of idle) if (!used.has(s) && d2(s) <= maxDist * maxDist) near.push(s);
    near.sort((a, b) => d2(a) - d2(b) || a - b);
    const out = near.slice(0, Math.max(0, Math.ceil(count)));
    for (const s of out) used.add(s);
    return out;
  };
  const send = (slots: number[], nest: Nest) => {
    if (slots.length === 0) return;
    b.issue(w, { t: 'move', p: me, units: slots.map((s) => w.uid[s]), x: nest.x, y: nest.y, nest: nest.id });
  };
  return { me, myTeam, idle, total, hostile, friendly, mine, mouths, used, take, send, cit: null, threatened: false, hx: 0, hy: 0, opening: false, reserve: 0, guard: 0, keyFocus: -1, keyUrgency: 0, warped: false, danger: [], guarded: 0 };
}

/** 1) Defend threatened nests, the citadel first and from anywhere. */
export function defend(b: Bot, w: World, t: ThinkCtx): void {
  const { me, mine, hostile, friendly, mouths, take, send } = t;
  const cit = b.cfg.citadel && w.citadel >= 0 && w.nests[w.citadel].owner === me ? w.nests[w.citadel] : null;
  t.cit = cit;
  for (const n of cit ? [cit, ...mine.filter((o) => o !== cit)] : mine) {
    const h = hostile[n.id];
    if (h <= 0) continue;
    t.threatened = true;
    const need = h * 1.3 + 3 - friendly[n.id];
    if (need <= 0) continue;
    const slots = n === cit ? take(n.x, n.y, need * CITADEL_BOT.defend, CITADEL_BOT.reach) : take(n.x, n.y, need * 1.3, 480);
    // Meet them at the mouth they're coming through, not on the nest.
    const m = mouths && CHOKE_BOT.defend && slots.length ? mouthUnderAttack(b, w, n, mouths[n.id]) : null;
    if (m) b.issue(w, { t: 'move', p: me, units: slots.map((s) => w.uid[s]), x: m.gx, y: m.gy, nest: -1 });
    else send(slots, n);
  }
}
