// Choke play (#25, split out in #344): meeting attackers at a nest's mouth,
// gathering an attack outside a mouth before pushing in, and pushing staged
// attacks once they've gathered.
import { UNIT_STATS } from '../../constants';
import { moveOf } from '../../playtest';
import { queryRadius } from '../../spatial';
import { inArmy, type Nest, type World } from '../../world';
import type { Mouth } from '../chokes';
import { CHOKE_BOT } from './config';
import { scratch } from './context';
import type { Bot } from './index';
import { supportAttack } from './powers';

/** How long a staged attack waits at most, in ticks: longer when dots walk slower. */
export const stageTicks = (w: World): number => Math.round(CHOKE_BOT.stageTicks / moveOf(w));

/** An attack waiting at a staging point before pushing through a mouth. */
export interface Staged {
  uids: number[];
  size: number;
  target: number;
  x: number;
  y: number;
  until: number;
  /** the slower pace: ticks it stands there once gathered, so it's seen; 0 while it does. Absent: it goes as soon as it has gathered */
  hold?: number;
}

/** The mouth of a threatened nest its attackers are coming through, if they're still out at it. */
export function mouthUnderAttack(b: Bot, w: World, n: Nest, ms: Mouth[]): Mouth | null {
  if (!ms.length || !b.chokeRoll()) return null;
  queryRadius(w, n.x, n.y, n.r + 70, scratch);
  let cx = 0, cy = 0, k = 0;
  for (const s of scratch) {
    if (!w.hostile(w.owner[s], b.faction)) continue;
    cx += w.x[s];
    cy += w.y[s];
    k++;
  }
  if (!k) return null;
  cx /= k;
  cy /= k;
  let best: Mouth | null = null, bd = Infinity;
  for (const m of ms) {
    // Past the guard post, measured along the nest -> mouth line.
    const dx = m.gx - n.x, dy = m.gy - n.y;
    const L2 = dx * dx + dy * dy;
    if (L2 < 1 || (cx - n.x) * dx + (cy - n.y) * dy < L2) continue;
    const d = (cx - m.x) ** 2 + (cy - m.y) ** 2;
    if (d < bd) {
      bd = d;
      best = m;
    }
  }
  return best;
}

/** Where to gather an attack on `target`: outside its cheapest (least held, with flanking) mouth, or null to go straight in. */
export function stageFor(b: Bot, w: World, group: number[], target: Nest, ms: Mouth[]): Mouth | null {
  if (!ms.length || !b.chokeRoll()) return null;
  const t = w.terrain;
  let cx = 0, cy = 0;
  for (const s of group) {
    cx += w.x[s];
    cy += w.y[s];
  }
  cx /= group.length;
  cy /= group.length;
  const direct = t.pathDist(cx, cy, target.x, target.y, w.tick);
  let best: Mouth | null = null, bestCost = Infinity;
  for (const m of ms) {
    const toStage = t.pathDist(cx, cy, m.sx, m.sy, w.tick);
    const stageIn = t.pathDist(m.sx, m.sy, target.x, target.y, w.tick);
    // Already past this staging point, or the way there runs through the target.
    if (direct <= stageIn + 60 || toStage > direct + stageIn * 0.9) continue;
    let cost = toStage + stageIn;
    if (CHOKE_BOT.flank) {
      queryRadius(w, m.x, m.y, 100, scratch);
      let held = 0;
      for (const s of scratch) if (w.hostile(w.owner[s], b.faction)) held += UNIT_STATS[w.kind[s]].weight;
      cost += held * CHOKE_BOT.flankCost;
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = m;
    }
  }
  return best;
}

/** Push staged attacks that have gathered (or waited long enough); keep the rest out of other plans. */
export function advanceStaged(b: Bot, w: World, used: Set<number>): void {
  const me = b.faction;
  const keep: Staged[] = [];
  for (const st of b.staged) {
    const target = w.nests[st.target];
    const slots: number[] = [];
    for (const u of st.uids) {
      const s = w.uidToSlot.get(u);
      if (s !== undefined && w.owner[s] === me && !used.has(s) && inArmy(w, s)) slots.push(s);
    }
    if ((target.owner >= 0 && w.teamOf[target.owner] === w.teamOf[me]) || slots.length < st.size * CHOKE_BOT.minLeft) continue;
    let near = 0;
    for (const s of slots) if ((w.x[s] - st.x) ** 2 + (w.y[s] - st.y) ** 2 <= CHOKE_BOT.gatherRadius ** 2) near++;
    const gathered = near >= slots.length * CHOKE_BOT.gather;
    if (st.hold && gathered) {
      st.until = Math.min(st.until, w.tick + st.hold);
      st.hold = 0;
    }
    if ((st.hold === undefined && gathered) || w.tick >= st.until) {
      b.issue(w, { t: 'move', p: me, units: slots.map((s) => w.uid[s]), x: target.x, y: target.y, nest: target.id });
      for (const s of slots) used.add(s);
      if (b.d.powers) supportAttack(b, w, slots, target);
      continue;
    }
    for (const s of slots) used.add(s);
    keep.push(st);
  }
  b.staged = keep;
}
