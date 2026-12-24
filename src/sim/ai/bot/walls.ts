// Drawn walls for bots (#534), only with Rules.walls on (nothing here runs,
// and no rng is drawn, without it):
// - wallUp: ring a threatened nest with idle Shields nearby; now and then
//   ring a quiet upgraded nest for shelter;
// - wallDefence: a standing enemy wall near a nest counts as defence, less
//   so for a bot with many Spears;
// - spearsFirst and wallAim: an attack on a walled nest takes Spears first,
//   and goes for the weakest segment of a closed ring.
import { firstWall } from '../../wallRoute';
import { Kind, NEUTRAL, WALLS } from '../../constants';
import { TAU, dcos, dsin } from '../../mathx';
import { planWall, segCount, type Wall } from '../../walls';
import { queryRadius } from '../../spatial';
import { nestMouths, type Mouth } from '../chokes';
import type { Nest, World } from '../../world';
import { WALL_BOT } from './config';
import { PLAYTEST } from '../../playtest';
import { scratch, type ThinkCtx } from './context';
import type { Bot } from './index';

const near = (L: Wall, n: Nest, r: number): boolean => L.posts.some((q) => (q.x - n.x) ** 2 + (q.y - n.y) ** 2 <= r * r);

/** Does p already have a wall within 100 px of nest n? */
function walled(w: World, p: number, n: Nest): boolean {
  for (const L of w.walls ?? []) if (L.p === p && near(L, n, n.r + 100)) return true;
  return false;
}

/** A ring stroke round n for `count` Shields, as the player's ring tap makes it. */
function ring(n: Nest, count: number): number[] {
  const r = Math.max(n.r + WALLS.clear + 1, Math.min(130, (Math.min(count, WALL_BOT.max) * WALLS.space) / TAU));
  const pts: number[] = [];
  for (let k = 0; k <= 16; k++) pts.push(n.x + r * dcos((k / 16) * TAU), n.y + r * dsin((k / 16) * TAU));
  return pts;
}

/** n's mouths that p has no wall across yet, clear of the nest's keep-out. */
function openMouths(w: World, p: number, n: Nest): Mouth[] {
  if (!w.terrain.hasWalls) return [];
  return nestMouths(w)[n.id].filter((m) => {
    if ((m.x - n.x) ** 2 + (m.y - n.y) ** 2 < (n.r + WALLS.clear + 12) ** 2) return false;
    for (const L of w.walls ?? []) if (L.p === p && L.posts.some((q) => (q.x - m.x) ** 2 + (q.y - m.y) ** 2 <= (m.width / 2 + 20) ** 2)) return false;
    return true;
  });
}

/**
 * A line across one of the nest's mouths (#534): rock holds both ends, so a few
 * Shields seal the way in. The mouth with the most enemies by it first. True
 * if the bot drew one.
 */
function chokeLine(b: Bot, w: World, t: ThinkCtx, n: Nest): boolean {
  const { me, idle, used } = t;
  let pick: Mouth | null = null, most = -1;
  for (const m of openMouths(w, me, n)) {
    let foes = 0;
    queryRadius(w, m.x, m.y, WALL_BOT.mouthWatch, scratch);
    for (const s of scratch) if (w.hostile(me, w.owner[s])) foes++;
    if (foes > most) (most = foes), (pick = m);
  }
  if (!pick) return false;
  // across the way in: square to the line from the guard post out to the gap
  let dx = pick.x - pick.gx, dy = pick.y - pick.gy;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 1) return false;
  (dx /= d), (dy /= d);
  const half = pick.width / 2 + WALL_BOT.mouthPad;
  const pts = [pick.x + dy * half, pick.y - dx * half, pick.x - dy * half, pick.y + dx * half];
  const plan = planWall(w, me, pts, 99);
  // both ends must reach rock, or it is only a fence in the open
  if (!plan || plan.cut || plan.posts[0].anchor !== 1 || plan.posts[plan.posts.length - 1].anchor !== 1) return false;
  const need = Math.max(WALLS.min, plan.need);
  const shields: number[] = [];
  const r2 = WALL_BOT.reach * WALL_BOT.reach;
  const at = pick;
  for (const s of idle) if (!used.has(s) && w.kind[s] === Kind.Tank && !w.wallHold[s] && (w.x[s] - at.x) ** 2 + (w.y[s] - at.y) ** 2 <= r2) shields.push(s);
  if (shields.length < need) return false;
  shields.sort((a, c) => (w.x[a] - at.x) ** 2 + (w.y[a] - at.y) ** 2 - ((w.x[c] - at.x) ** 2 + (w.y[c] - at.y) ** 2) || a - c);
  const take = shields.slice(0, need + WALL_BOT.mouthSpare);
  for (const s of take) used.add(s);
  b.issue(w, { t: 'wall', p: me, units: take.map((s) => w.uid[s]), pts });
  return true;
}

/** Wall one nest this think, if there's a reason and the Shields to do it: a line across a mouth first, else a ring. Before `defend`, so it keeps its Shields. */
export function wallUp(b: Bot, w: World, t: ThinkCtx): void {
  if (!w.rules.walls) return;
  const { me, mine, hostile, idle, used } = t;
  if (w.factions[me].energy < WALL_BOT.energy) return;
  const roll = b.rng.next();
  let pick: Nest | null = null, best = 0;
  for (const n of mine) {
    const threat = hostile[n.id];
    // threatened first; a quiet upgraded nest only on the calm roll
    const score = threat > 0 ? 10 + threat : n.level >= 2 ? 1 : 0;
    if (score <= best || (walled(w, me, n) && !openMouths(w, me, n).length)) continue;
    pick = n;
    best = score;
  }
  if (!pick || roll >= b.d.upgradeSkill * (best >= 10 ? WALL_BOT.chance : WALL_BOT.calm)) return;
  if (chokeLine(b, w, t, pick)) return;
  if (walled(w, me, pick)) return;
  const shields: number[] = [];
  const r2 = WALL_BOT.reach * WALL_BOT.reach;
  for (const s of idle) if (!used.has(s) && w.kind[s] === Kind.Tank && !w.wallHold[s] && (w.x[s] - pick.x) ** 2 + (w.y[s] - pick.y) ** 2 <= r2) shields.push(s);
  // enough to close the smallest ring that keeps clear of the nest: an arc defends nothing
  if (shields.length < Math.max(WALL_BOT.min, Math.ceil((TAU * (pick.r + WALLS.clear + 1)) / WALLS.space))) return;
  shields.sort((a, c) => (w.x[a] - pick!.x) ** 2 + (w.y[a] - pick!.y) ** 2 - ((w.x[c] - pick!.x) ** 2 + (w.y[c] - pick!.y) ** 2) || a - c);
  const take = shields.slice(0, WALL_BOT.max);
  for (const s of take) used.add(s);
  b.issue(w, { t: 'wall', p: me, units: take.map((s) => w.uid[s]), pts: ring(pick, take.length) });
}

/**
 * Defence that p's rivals' standing walls add to each nest as a target, by
 * nest id; null without walls. A wall costs what its weakest standing segment
 * takes to open. It counts for its owner's nests beside it, and for any nest
 * the bot's route crosses it to reach, from the bot's nearest nest (a wall the
 * route goes round costs nothing):
 * so a bot sends enough to open it, or picks another target, and doesn't feed
 * dots into it a few at a time (#534).
 */
export function wallDefence(w: World, me: number): Float64Array | null {
  if (!w.walls?.length) return null;
  const myTeam = w.teamOf[me];
  // Spears break walls: the more of them, the less a wall counts.
  let spears = 0, all = 0;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== me) continue;
    all++;
    if (w.kind[i] === Kind.Lancer) spears++;
  }
  const cut = 1 - WALL_BOT.spearCut * (all ? spears / all : 0);
  const mine = w.nests.filter((n) => n.owner === me);
  const out = new Float64Array(w.nests.length);
  /** what each wall costs to open: its weakest standing segment */
  const cost = w.walls.map((L) => {
    if (L.p === NEUTRAL || w.teamOf[L.p] === myTeam) return 0;
    let low = Infinity;
    for (let k = 0; k < L.hp.length; k++) if (L.up[k] === 1 && L.hp[k] > 0 && L.hp[k] < low) low = L.hp[k];
    return low === Infinity ? 0 : low * WALL_BOT.perHp * cut;
  });
  for (const n of w.nests) {
    if (n.owner === me) continue;
    let beside = -1;
    w.walls.forEach((L, wi) => {
      if (!cost[wi] || n.owner !== L.p || !near(L, n, n.r + 140)) return;
      out[n.id] += cost[wi];
      beside = wi;
    });
    // in the way: the first wall my route there crosses, from my nearest nest
    let from: Nest | null = null, bd = Infinity;
    for (const m of mine) {
      const d = (m.x - n.x) ** 2 + (m.y - n.y) ** 2;
      if (d < bd) (bd = d), (from = m);
    }
    if (!from) continue;
    // walked from the target back to my nest: the fields toward my few nests serve every target
    const wi = firstWall(w, me, n.x, n.y, from.x, from.y);
    if (wi >= 0 && wi !== beside && !(n.owner === w.walls[wi].p && near(w.walls[wi], n, n.r + 140))) out[n.id] += cost[wi];
  }
  return out;
}

/** An attack on a walled nest: up to WALL_BOT.spears of `count` as the nearest idle Spears, marked used. */
export function spearsFirst(w: World, t: ThinkCtx, n: Nest, count: number): number[] {
  const want = Math.floor(count * WALL_BOT.spears);
  if (want <= 0) return [];
  const sp = t.idle.filter((s) => !t.used.has(s) && w.kind[s] === Kind.Lancer);
  sp.sort((a, c) => (w.x[a] - n.x) ** 2 + (w.y[a] - n.y) ** 2 - ((w.x[c] - n.x) ** 2 + (w.y[c] - n.y) ** 2) || a - c);
  const out = sp.slice(0, want);
  for (const s of out) t.used.add(s);
  return out;
}

/**
 * Where to send an attack on n: outside the weakest segment of a closed
 * enemy ring round it that has no gap yet, else null (go for the nest: a
 * stopped dot walks to a gap or round an open end by itself).
 */
export function wallAim(w: World, me: number, n: Nest): [number, number] | null {
  let best: [number, number] | null = null, low = Infinity;
  for (const L of w.walls ?? []) {
    if (!L.closed || !w.hostile(me, L.p) || !near(L, n, n.r + 140)) continue;
    let gap = false;
    for (let k = 0; k < L.hp.length; k++) if (!L.rock[k] && !(L.up[k] === 1 && L.hp[k] > 0)) gap = true;
    if (gap) return null;
    const m = segCount(L);
    for (let k = 0; k < m; k++) {
      // rock stands in for this one: nothing there to break
      if (L.rock[k] || L.hp[k] >= low) continue;
      const a = L.posts[k], c = L.posts[(k + 1) % L.posts.length];
      const mx = (a.x + c.x) / 2, my = (a.y + c.y) / 2;
      const dx = mx - n.x, dy = my - n.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      low = L.hp[k];
      best = [mx + (dx / d) * 24, my + (dy / d) * 24];
    }
  }
  return best;
}

PLAYTEST.bot = { wallUp, wallDefence, spearsFirst, wallAim, walled: (w, me, fx, fy, tx, ty) => firstWall(w, me, fx, fy, tx, ty) >= 0 };
