// Bots and Warp (#407): when a bot opens a gate, and how it reads an enemy's.
// A bot opens one only where the walk is long: to defend a far nest of its
// own, to answer an ally's flag (#403), or to attack a target its team holds a
// nest beside. At most one cast a think; then the bot orders the group as it
// would anyway, and the move routes through the gate (gates.ts). Nothing here
// draws from the rng, and it all runs only where Warp is on, so bots on Small
// and Medium maps play as they did.
import { WARP } from '../../constants';
import { POWER_LOCK } from '../../mods';
import { anchorable, warpAfford, warpEnd, warpWait, type Gate, type WarpEnd } from '../../gates';
import { orderX, orderY, type Nest, type World } from '../../world';
import { WARP_BOT, WARP_DIFFICULTY, WARP_WHY, type WarpWhy } from './config';
import type { ThinkCtx } from './context';
import type { Bot } from './index';

/** Can this bot open a gate for `why` this think: its difficulty allows it, it's free, and it has the energy? */
function canCast(b: Bot, w: World, t: ThinkCtx, why: WarpWhy): boolean {
  if (!w.warpOn || t.warped || !b.d.powers) return false;
  if (!(WARP_DIFFICULTY[b.cfg.difficulty] ?? WARP_DIFFICULTY[1])[why]) return false;
  const f = w.factions[b.faction];
  if (f.mods.noPowers || f.mods.lockedPowers & POWER_LOCK.warp) return false;
  return warpWait(w, b.faction) === 0 && warpAfford(w, b.faction);
}

/**
 * Open a gate for a group at (cx, cy) heading to (x, y), if it saves the
 * walk: the entry at the team nest nearest the group, the exit at a team nest
 * within `nearX` px of the target, pulled toward it. True if it opened.
 */
function cast(b: Bot, w: World, t: ThinkCtx, why: WarpWhy, cx: number, cy: number, x: number, y: number, nearX: number): boolean {
  const tr = w.terrain;
  const walk = tr.pathDist(cx, cy, x, y, w.tick);
  if (walk <= WARP_BOT.far) return false;
  // as the sim will place them from these two points: each beside its nest, facing the other (#452)
  const a = warpEnd(w, b.faction, cx, cy, x, y), e = warpEnd(w, b.faction, x, y, cx, cy);
  if (!a || !e || a.nest === e.nest) return false;
  const exitNest = w.nests[e.nest];
  if ((exitNest.x - x) ** 2 + (exitNest.y - y) ** 2 > nearX * nearX) return false;
  const via = tr.pathDist(cx, cy, a.x, a.y, w.tick) + tr.pathDist(e.x, e.y, x, y, w.tick);
  if (via > walk - WARP_BOT.save || tr.pathDist(a.x, a.y, e.x, e.y, w.tick) < WARP.apart) return false;
  const before = w.gates.length;
  b.issue(w, { t: 'warp', p: b.faction, x: cx, y: cy, tx: x, ty: y, units: [] });
  if (w.gates.length === before) return false;
  t.warped = true;
  b.warps[WARP_WHY.indexOf(why)]++;
  return true;
}

/** The middle of some units. */
function middle(w: World, slots: number[]): [number, number] {
  let x = 0, y = 0;
  for (const s of slots) (x += w.x[s]), (y += w.y[s]);
  return [x / slots.length, y / slots.length];
}

/**
 * Ally help and attack: the group `slots`, already picked, is about to be
 * sent to (x, y). Open a gate first when the walk is long and the team holds
 * a nest near the target; the order then routes through it.
 */
export function warpFor(b: Bot, w: World, t: ThinkCtx, why: 'ally' | 'attack', slots: number[], x: number, y: number): void {
  if (slots.length < WARP_BOT.group || !canCast(b, w, t, why)) return;
  const [cx, cy] = middle(w, slots);
  cast(b, w, t, why, cx, cy, x, y, WARP_BOT.near);
}

/**
 * Guard: an end of an enemy gate near one of this bot's nests counts as a
 * threat there, so `defend` meets the arrivals at the ring: `guardShare` of
 * the enemy dots headed out at that end, up to what it can still carry. A gate
 * nobody is using is no threat. Gates work both ways, so each end is checked
 * for the dots going in at the other. Runs before `defend`.
 */
export function guardGates(b: Bot, w: World, t: ThinkCtx): void {
  if (!w.gates.length || !(WARP_DIFFICULTY[b.cfg.difficulty] ?? WARP_DIFFICULTY[1]).defend) return;
  const r2 = WARP_BOT.guardNear ** 2;
  for (const g of w.gates) {
    if (g.fixed) {
      guardFixed(w, t, g, r2);
      continue;
    }
    if (!w.hostile(g.p, t.me) || g.left <= 0) continue;
    // out at b: via +id; out at a: via -id
    for (const [x, y, via] of [[g.bx, g.by, g.id], [g.ax, g.ay, -g.id]]) {
      let near = false;
      for (const n of t.mine) if ((n.x - x) ** 2 + (n.y - y) ** 2 <= r2) near = true;
      if (!near) continue;
      let coming = 0;
      for (let i = 0; i < w.n; i++) if (w.alive[i] && w.via[i] === via && w.teamOf[w.owner[i]] === g.team) coming++;
      const threat = Math.min(coming, g.left) * WARP_BOT.guardShare;
      for (const n of t.mine) if ((n.x - x) ** 2 + (n.y - y) ** 2 <= r2) t.hostile[n.id] += threat;
    }
  }
}

/** Guard a map's fixed gate (#408): any enemy dots headed out near this bot's nests, no capacity to cap them. */
function guardFixed(w: World, t: ThinkCtx, g: Gate, r2: number): void {
  for (const [x, y, via] of [[g.bx, g.by, g.id], [g.ax, g.ay, -g.id]]) {
    if (!t.mine.some((n) => (n.x - x) ** 2 + (n.y - y) ** 2 <= r2)) continue;
    let coming = 0;
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.via[i] === via && w.hostile(w.owner[i], t.me)) coming++;
    if (!coming) continue;
    for (const n of t.mine) if ((n.x - x) ** 2 + (n.y - y) ** 2 <= r2) t.hostile[n.id] += coming * WARP_BOT.guardShare;
  }
}

/**
 * Defend a far nest: after `defend`, a nest of this bot's still under threat
 * that its dots within `cover` px (or on their way to it) can't hold gets a gate from the team
 * nest with the biggest idle group (16+) more than `far` px of walking away,
 * and that group goes through.
 */
export function warpDefend(b: Bot, w: World, t: ThinkCtx): void {
  if (!canCast(b, w, t, 'defend')) return;
  const { idle, used, hostile, friendly } = t;
  const cover2 = WARP_BOT.cover ** 2, gather2 = WARP_BOT.gather ** 2;
  for (const n of t.cit ? [t.cit, ...t.mine.filter((o) => o !== t.cit)] : t.mine) {
    const h = hostile[n.id];
    if (h <= 0) continue;
    // as `defend` reckons it, counting the dots it just sent from nearby
    const need = h * 1.3 + 3 - friendly[n.id];
    if (need <= 0) continue;
    // covered: enough of its dots near it, or already ordered onto it (by `defend` now or an earlier think)
    let near = 0;
    const on2 = (n.r + 30) ** 2;
    for (let i = 0; i < w.n; i++) {
      if (!w.alive[i] || w.owner[i] !== t.me) continue;
      if ((w.x[i] - n.x) ** 2 + (w.y[i] - n.y) ** 2 <= cover2 || (orderX(w, i) - n.x) ** 2 + (orderY(w, i) - n.y) ** 2 <= on2) near++;
    }
    if (near >= need) continue;
    // the team nest with the most free idle dots around it, far enough away (ties: lower id)
    let from: Nest | null = null, most = WARP_BOT.group - 1;
    for (const o of w.nests) {
      if (o === n || !anchorable(w, t.me, o)) continue;
      let k = 0;
      for (const s of idle) if (!used.has(s) && (w.x[s] - o.x) ** 2 + (w.y[s] - o.y) ** 2 <= gather2) k++;
      if (k > most && w.terrain.pathDist(o.x, o.y, n.x, n.y, w.tick) > WARP_BOT.far) (most = k), (from = o);
    }
    if (!from) continue;
    if (!cast(b, w, t, 'defend', from.x, from.y, n.x, n.y, 0)) continue;
    t.send(t.take(from.x, from.y, Math.min(Math.max(need * 1.3, WARP_BOT.group), WARP.capacity), WARP_BOT.gather), n);
    return;
  }
}
