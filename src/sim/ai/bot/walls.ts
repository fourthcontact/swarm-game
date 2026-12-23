// Drawn walls for bots (#534), only with Rules.walls on (nothing here runs,
// and no rng is drawn, without it):
// - wallUp: ring a threatened nest with idle Shields nearby; now and then
//   ring a quiet upgraded nest for shelter;
// - wallDefence: a standing enemy wall near a nest counts as defence, less
//   so for a bot with many Spears;
// - spearsFirst and wallAim: an attack on a walled nest takes Spears first,
//   and goes for the weakest segment of a closed ring.
import { Kind, NEUTRAL, WALLS } from '../../constants';
import { TAU, dcos, dsin } from '../../mathx';
import { segCount, type Wall } from '../../walls';
import type { Nest, World } from '../../world';
import { WALL_BOT } from './config';
import { PLAYTEST } from '../../playtest';
import type { ThinkCtx } from './context';
import type { Bot } from './index';

const near = (L: Wall, n: Nest, r: number): boolean => L.posts.some((q) => (q.x - n.x) ** 2 + (q.y - n.y) ** 2 <= r * r);

/** Does p already have a wall within 100 px of nest n? */
function walled(w: World, p: number, n: Nest): boolean {
  for (const L of w.walls ?? []) if (L.p === p && near(L, n, n.r + 100)) return true;
  return false;
}

/** A ring stroke round n for `count` Shields, as the player's ring tap makes it. */
function ring(n: Nest, count: number): number[] {
  const r = Math.max(n.r + 26, Math.min(130, (Math.min(count, WALL_BOT.max) * WALLS.space) / TAU));
  const pts: number[] = [];
  for (let k = 0; k <= 16; k++) pts.push(n.x + r * dcos((k / 16) * TAU), n.y + r * dsin((k / 16) * TAU));
  return pts;
}

/** Ring one nest this think, if there's a reason and the Shields to do it. Before `defend`, so it keeps its Shields. */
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
    if (score <= best || walled(w, me, n)) continue;
    pick = n;
    best = score;
  }
  if (!pick || roll >= b.d.upgradeSkill * (best >= 10 ? WALL_BOT.chance : WALL_BOT.calm)) return;
  const shields: number[] = [];
  const r2 = WALL_BOT.reach * WALL_BOT.reach;
  for (const s of idle) if (!used.has(s) && w.kind[s] === Kind.Tank && !w.wallHold[s] && (w.x[s] - pick.x) ** 2 + (w.y[s] - pick.y) ** 2 <= r2) shields.push(s);
  if (shields.length < WALL_BOT.min) return;
  shields.sort((a, c) => (w.x[a] - pick!.x) ** 2 + (w.y[a] - pick!.y) ** 2 - ((w.x[c] - pick!.x) ** 2 + (w.y[c] - pick!.y) ** 2) || a - c);
  const take = shields.slice(0, WALL_BOT.max);
  for (const s of take) used.add(s);
  b.issue(w, { t: 'wall', p: me, units: take.map((s) => w.uid[s]), pts: ring(pick, take.length) });
}

/** Do segments a-b and c-d cross? */
function cross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx), d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  const d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax), d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/**
 * Defence that p's rivals' standing walls add to each nest as a target, by
 * nest id; null without walls. A wall costs what its weakest standing segment
 * takes to open. It counts for its owner's nests beside it, and for any nest
 * it stands in the way of, on the straight line from the bot's nearest nest:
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
  for (const L of w.walls) {
    if (L.p === NEUTRAL || w.teamOf[L.p] === myTeam) continue;
    let low = Infinity;
    for (let k = 0; k < L.hp.length; k++) if (L.up[k] === 1 && L.hp[k] > 0 && L.hp[k] < low) low = L.hp[k];
    if (low === Infinity) continue;
    const cost = low * WALL_BOT.perHp * cut;
    const np = L.posts.length;
    for (const n of w.nests) {
      if (n.owner === me) continue;
      if (n.owner === L.p && near(L, n, n.r + 140)) {
        out[n.id] += cost;
        continue;
      }
      // in the way: from my nearest nest to this one
      let from: Nest | null = null, bd = Infinity;
      for (const m of mine) {
        const d = (m.x - n.x) ** 2 + (m.y - n.y) ** 2;
        if (d < bd) (bd = d), (from = m);
      }
      if (!from) continue;
      for (let k = 0; k < L.hp.length; k++) {
        if (L.up[k] !== 1 || L.hp[k] <= 0) continue;
        const a = L.posts[k], c = L.posts[(k + 1) % np];
        if (cross(from.x, from.y, n.x, n.y, a.x, a.y, c.x, c.y)) {
          out[n.id] += cost;
          break;
        }
      }
    }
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
      if (L.hp[k] >= low) continue;
      const a = L.posts[k], c = L.posts[(k + 1) % L.posts.length];
      const mx = (a.x + c.x) / 2, my = (a.y + c.y) / 2;
      const dx = mx - n.x, dy = my - n.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      low = L.hp[k];
      best = [mx + (dx / d) * 24, my + (dy / d) * 24];
    }
  }
  return best;
}

PLAYTEST.bot = { wallUp, wallDefence, spearsFirst, wallAim };
