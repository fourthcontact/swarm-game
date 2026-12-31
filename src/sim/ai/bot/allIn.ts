// The all-in (#534), only with Rules.walls on: late in a match that has gone
// quiet behind walls, one bot at a time stakes everything on winning. Every dot
// it has, wall Shields and guards too, gathers at its nest nearest the enemy
// and takes nest after nest until it wins or is spent. Its own nests are left
// open, so a failed one usually ends that bot, and the match moves on. Without
// it a tenth of walled matches or more never finished: three even armies, each
// tied up on its own walls.
import { NEUTRAL, TICK_HZ } from '../../constants';
import { escalationOf, moveOf, wallsBot } from '../../playtest';
import { UNIT_FEEDING, type Nest, type World } from '../../world';
import { ALL_IN } from './config';
import type { ThinkCtx } from './context';
import type { Bot } from './index';

/** A bot's all-in under way: these dots take no other orders. */
export interface AllIn {
  uids: number[];
  /** dots it set out with */
  size: number;
  /** the nest it's after */
  target: number;
  /** still gathering at (x, y), until this tick at the latest; 0 once it has gone in */
  muster: number;
  x: number;
  y: number;
  /** try another nest if this one isn't taken by this tick */
  until: number;
}

/** Whose turn it is to stake everything in this stretch of the match: a side still in, by the match's seed, or -1 too early or too late in the turn. */
export function allInTurn(w: World): number {
  if (w.tick < ALL_IN.from * TICK_HZ || escalationOf(w) < 1) return -1;
  const turn = ALL_IN.every * TICK_HZ, slot = Math.floor(w.tick / turn);
  // Only as the turn starts: a side beaten back doesn't go again with what is left.
  if (w.tick - slot * turn >= ALL_IN.start * TICK_HZ) return -1;
  const left = w.factions.map((_, f) => f).filter((f) => f !== NEUTRAL && !w.factions[f].eliminated && w.nests.some((n) => n.owner === f));
  if (!left.length) return -1;
  const h = Math.imul(w.seed ^ Math.imul(slot + 1, 0x9e3779b1), 0x5bd1e995) >>> 0;
  return left[(h >>> 8) % left.length];
}

/** `secs` of walking at the usual speed, in ticks at this match's. */
const walk = (w: World, secs: number): number => Math.round((secs * TICK_HZ) / moveOf(w));

const theirs = (w: World, me: number, n: Nest): boolean => n.owner < 0 || w.teamOf[n.owner] !== w.teamOf[me];

/** The next nest for an army at (x, y): near and lightly held, a side about to win first. */
function pickTarget(w: World, t: ThinkCtx, x: number, y: number, skip: number): Nest | null {
  let best: Nest | null = null, low = Infinity;
  for (const n of w.nests) {
    if (!theirs(w, t.me, n) || n.id === skip) continue;
    let cost = (t.hostile[n.id] + ALL_IN.base) * (1 + w.terrain.pathDist(x, y, n.x, n.y, w.tick) / ALL_IN.reach);
    if (n.owner >= 0 && n.owner !== NEUTRAL && w.domTicks[w.teamOf[n.owner]] > 0) cost *= 0.25;
    if (cost < low) (low = cost), (best = n);
  }
  return best;
}

/** Order `slots` to (x, y) or onto nest `id`. Wall Shields go in an order of their own: in a mixed one they stay on the wall. */
function order(b: Bot, w: World, slots: number[], x: number, y: number, id: number): void {
  const uids = (xs: number[]) => xs.map((s) => w.uid[s]);
  const held = slots.filter((s) => w.wallHold[s]);
  if (held.length) b.issue(w, { t: 'move', p: b.faction, units: uids(held), x, y, nest: id });
  if (slots.length > held.length) b.issue(w, { t: 'move', p: b.faction, units: uids(slots), x, y, nest: id });
}

function goIn(b: Bot, w: World, slots: number[], n: Nest): void {
  const aim = wallsBot().wallAim(w, b.faction, n);
  if (aim) order(b, w, slots, aim[0], aim[1], -1);
  else order(b, w, slots, n.x, n.y, n.id);
}

/** Start or carry on this bot's all-in. Runs right after `assess`, and takes its dots out of `idle`, so no later step sees them. */
export function allIn(b: Bot, w: World, t: ThinkCtx): void {
  const { me, mine } = t;
  if (!b.allIn) {
    if (ALL_IN.every <= 0 || b.d.gentle || b.cfg.passive || b.cfg.citadel || !mine.length) return;
    // Nobody goes while another is at it, or with the match already won.
    if (allInTurn(w) !== me || w.domTicks[t.myTeam] > 0 || w.bots.some((o) => o.allIn && !w.factions[o.faction].eliminated)) return;
    const all: number[] = [];
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === me && w.state[i] !== UNIT_FEEDING) all.push(i);
    if (all.length < ALL_IN.min) return;
    // The nest and target closest together, by what the target costs.
    let from = mine[0], target: Nest | null = null, low = Infinity;
    for (const m of mine) {
      const n = pickTarget(w, t, m.x, m.y, -1);
      if (!n) return;
      const cost = (t.hostile[n.id] + ALL_IN.base) * (1 + w.terrain.pathDist(m.x, m.y, n.x, n.y, w.tick) / ALL_IN.reach);
      if (cost < low) (low = cost), (from = m), (target = n);
    }
    if (!target) return;
    b.allIn = { uids: all.map((s) => w.uid[s]), size: all.length, target: target.id, muster: w.tick + walk(w, ALL_IN.muster), x: from.x, y: from.y, until: 0 };
    b.staged = [];
    order(b, w, all, from.x, from.y, from.id);
  }
  const a = b.allIn;
  const slots: number[] = [];
  let cx = 0, cy = 0;
  for (const u of a.uids) {
    const s = w.uidToSlot.get(u);
    if (s === undefined || !w.alive[s] || w.owner[s] !== me) continue;
    slots.push(s);
    (cx += w.x[s]), (cy += w.y[s]);
  }
  if (slots.length < Math.max(ALL_IN.spent, a.size * ALL_IN.quit)) {
    b.allIn = null;
    return;
  }
  a.uids = slots.map((s) => w.uid[s]);
  const mineNow = new Set(slots);
  const free = t.idle.filter((s) => mineNow.has(s));
  // in place: `take` reads the same array
  t.idle.splice(0, t.idle.length, ...t.idle.filter((s) => !mineNow.has(s)));

  if (a.muster) {
    let near = 0;
    for (const s of slots) if ((w.x[s] - a.x) ** 2 + (w.y[s] - a.y) ** 2 <= ALL_IN.gather ** 2) near++;
    if (near < slots.length * ALL_IN.ready && w.tick < a.muster) return;
    a.muster = 0;
    a.until = w.tick + walk(w, ALL_IN.leg);
    goIn(b, w, slots, w.nests[a.target]);
    return;
  }
  const now = w.nests[a.target];
  const taken = !theirs(w, me, now);
  if (taken || w.tick >= a.until) {
    const next = pickTarget(w, t, taken ? now.x : cx / slots.length, taken ? now.y : cy / slots.length, a.target);
    if (!next) {
      b.allIn = null;
      return;
    }
    a.target = next.id;
    a.until = w.tick + walk(w, ALL_IN.leg);
    goIn(b, w, slots, next);
    return;
  }
  // Dots that stopped short (a wall fell, a dodge) go on.
  const short = free.filter((s) => (w.x[s] - now.x) ** 2 + (w.y[s] - now.y) ** 2 > (now.r + 40) ** 2);
  if (short.length) goIn(b, w, short, now);
}
