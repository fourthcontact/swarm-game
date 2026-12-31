// Flags (#403): bots answer their allies' flags (#402), a player's or a
// bot's, and flag for help themselves, through the same `ping` and `ack`
// commands a player sends. They read only `heard` flags: never an emote, nor
// a flag from a player who is out (#406), so a defeated player steers no bot.
import { moveOf } from '../../playtest';
import { NEUTRAL, TICK_HZ, UNIT_STATS } from '../../constants';
import { heard, PING_KINDS, pingWait, type Ping, type PingKind } from '../../pings';
import { queryRadius } from '../../spatial';
import { orderX, orderY, UNIT_FEEDING, type Nest, type World } from '../../world';
import { FLAG_BOT, FLAG_DIFFICULTY, FLAG_PERSONALITY } from './config';
import { stageTicks } from './staging';
import { strength as worthOf } from './strength';
import { scratch, type DangerSpot, type ThinkCtx } from './context';
import { isPlayer, playerMask, playersOpen } from './gentle';
import type { Bot } from './index';
import { warpFor } from './warp';

/** Does this bot answer flags? Not a stand-in (it plays a player), a tutorial bot, or one a probe switched off. */
const reads = (b: Bot): boolean => FLAG_BOT.read && !b.cfg.standIn && !b.cfg.passive && b.cfg.flags !== false;

/**
 * The allied bots that could answer flag g, best first: the one whose nearest
 * nest is closest to the flag, ties to the lower faction (a bot with no nest
 * last). Shared state only, so every bot, on every peer, ranks them the same.
 */
export function responders(w: World, g: Ping): number[] {
  const out: [number, number][] = [];
  for (const o of w.bots) {
    const f = o.faction, fa = w.factions[f];
    if (f === g.p || !fa.active || fa.eliminated || w.hostile(f, g.p) || !reads(o)) continue;
    let d = 1e18;
    for (const n of w.nests) if (n.owner === f) d = Math.min(d, (n.x - g.x) ** 2 + (n.y - g.y) ** 2);
    out.push([d, f]);
  }
  out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return out.map(([, f]) => f);
}

/**
 * Is it bot `me`'s turn to answer g? The first responder's at once; a later
 * one's once all before it said no, or after a wait per bot ahead of it with
 * no yes (they were too busy to answer). The wait is `handoff` seconds, or
 * the slowest of those bots' think intervals, so each has had a look first.
 */
function myTurn(w: World, g: Ping, me: number): boolean {
  const order = responders(w, g);
  const rank = order.indexOf(me);
  if (rank <= 0) return rank === 0;
  let declined = true, wait = FLAG_BOT.handoff * TICK_HZ;
  for (let k = 0; k < rank; k++) {
    if (!(g.no & (1 << order[k]))) declined = false;
    const o = w.bots.find((x) => x.faction === order[k]);
    if (o) wait = Math.max(wait, o.d.think);
  }
  return declined || w.tick - g.t0 >= rank * wait;
}

/**
 * Does flag g point at a player (#117)? Its unit's owner, its nest's owner,
 * or on open ground any player's dots or nest within `FLAG_BOT.near`.
 */
function atPlayer(w: World, g: Ping, players: number): boolean {
  const slot = g.unit ? w.uidToSlot.get(g.unit) : undefined;
  if (slot !== undefined) return isPlayer(players, w.owner[slot]);
  if (g.nest >= 0) return isPlayer(players, w.nests[g.nest].owner);
  const r2 = FLAG_BOT.near ** 2;
  for (const n of w.nests) if (isPlayer(players, n.owner) && (n.x - g.x) ** 2 + (n.y - g.y) ** 2 <= r2) return true;
  queryRadius(w, g.x, g.y, FLAG_BOT.near, scratch);
  for (const s of scratch) if (isPlayer(players, w.owner[s])) return true;
  return false;
}

const kind = (k: PingKind): number => PING_KINDS.indexOf(k);
const HELP = kind('help'), ATTACK = kind('attack'), DEFEND = kind('defend'), GOING = kind('going'), DANGER = kind('danger');

/** What a bot remembers about flags, for snapshots: the flags it has answered, when it last flagged, and the nests it flagged [nest, tick, …]. */
export interface FlagMemo {
  answered: number[];
  last: number;
  flagged: number[];
}

export const newFlagMemo = (): FlagMemo => ({ answered: [], last: -1, flagged: [] });
export const copyFlagMemo = (m: FlagMemo): FlagMemo => ({ answered: m.answered.slice(), last: m.last, flagged: m.flagged.slice() });

/** Enemy and friendly strength within r of (x, y), as `assess` counts it for nests. */
function strength(w: World, x: number, y: number, r: number, myTeam: number): [number, number] {
  let h = 0, f = 0;
  queryRadius(w, x, y, r, scratch);
  for (const s of scratch) {
    const wt = UNIT_STATS[w.kind[s]].weight;
    if (w.teamOf[w.owner[s]] === myTeam) f += wt;
    else h += wt;
  }
  return [h, f];
}

/** Whose flag it is: a rival's nest or dots (an attack), or not. */
function onRival(w: World, me: number, g: Ping): boolean {
  if (g.unit) return true; // flags only follow enemy dots
  if (g.nest < 0) return false;
  const o = w.nests[g.nest].owner;
  return o >= 0 && o !== NEUTRAL && w.hostile(o, me);
}

/**
 * How busy a bot is, 0 (calm) to 1, as a player would feel it: the worst of
 * a nest of its own at risk (the enemies' share of the strength around it),
 * the share of its dots fighting, and, weighted less, the share on the move.
 * From sim state only, so every peer gets the same.
 */
export function stressOf(w: World, t: ThinkCtx): number {
  const { me, mine, hostile, friendly, idle, total } = t;
  let risk = 0;
  for (const n of mine) {
    const h = hostile[n.id];
    if (h >= FLAG_BOT.riskMin) risk = Math.max(risk, h / (h + friendly[n.id]));
  }
  if (total === 0) return risk;
  let fighting = 0;
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === me && w.engaged[i]) fighting++;
  const moving = Math.max(0, total - idle.length - fighting);
  return Math.max(risk, fighting / total, (FLAG_BOT.committed * moving) / total);
}

/**
 * Dots of ours on the move that could change course (#446): not idle,
 * fighting, feeding, at a gate or gathering for a staged attack, not about to
 * land (within `FLAG_BOT.landing` px of their order point), and not headed
 * for a nest of the team (defending, or spawns walking home), nor part of an
 * all-in (#534). So dots on their way to an attack or to take a nest.
 */
function inFlight(b: Bot, w: World, t: ThinkCtx): number[] {
  const kept = new Set<number>();
  for (const uids of [...b.staged.map((st) => st.uids), b.allIn?.uids ?? []]) for (const u of uids) {
    const s = w.uidToSlot.get(u);
    if (s !== undefined) kept.add(s);
  }
  const out: number[] = [];
  const land2 = FLAG_BOT.landing ** 2;
  for (const i of moving(w, t)) {
    const ox = orderX(w, i), oy = orderY(w, i);
    if (kept.has(i) || (ox - w.x[i]) ** 2 + (oy - w.y[i]) ** 2 <= land2) continue;
    let home = false;
    for (const n of w.nests) if (n.owner >= 0 && n.owner !== NEUTRAL && w.teamOf[n.owner] === t.myTeam && (n.x - ox) ** 2 + (n.y - oy) ** 2 <= (n.r + 70) ** 2) home = true;
    if (!home) out.push(i);
  }
  return out;
}

/** This bot's dots on the move: not idle, fighting, feeding or at a gate. In slot order. */
function moving(w: World, t: ThinkCtx): number[] {
  const idle = new Set(t.idle);
  const out: number[] = [];
  for (let i = 0; i < w.n; i++) {
    if (w.alive[i] && w.owner[i] === t.me && !w.engaged[i] && w.state[i] !== UNIT_FEEDING && !w.via[i] && !idle.has(i)) out.push(i);
  }
  return out;
}

/**
 * Dots that free up soon (#446): ours walking to one of our nests that get
 * there within `FLAG_BOT.defer` seconds. Spawns walk home too, so a wave
 * counts as it comes out.
 */
function comingHome(w: World, t: ThinkCtx): number {
  let k = 0;
  for (const i of moving(w, t)) {
    const ox = orderX(w, i), oy = orderY(w, i);
    if (!t.mine.some((n) => (n.x - ox) ** 2 + (n.y - oy) ** 2 <= (n.r + 70) ** 2)) continue;
    if ((ox - w.x[i]) ** 2 + (oy - w.y[i]) ** 2 <= (moveOf(w) * UNIT_STATS[w.kind[i]].speed * FLAG_BOT.defer) ** 2) k++;
  }
  return k;
}

/**
 * Answer allies' new flags before the bot picks its own attack, so what it
 * sends is weighed against its own plan. Help and Defend get a share of the
 * dots it can spare, sized to the fight there; Attack, and Going onto a
 * rival, get a group to join in. It says yes or no with an `ack`, except to a
 * Going it doesn't follow (nobody asked).
 *
 * A bot too busy (`stressOf` above its calm, set by difficulty and
 * personality) doesn't look at flags at all, as a player in a fight wouldn't:
 * no answer, and it looks again next think while the flag lasts. A calm bot
 * that can't help says no, so the player knows not to wait.
 *
 * Saying yes more (#446): an Attack takes fewer dots (`minJoin`), and part of
 * a group already marching elsewhere can turn to it. A bot short of dots with
 * some coming home soon waits up to `defer` seconds before it says no: a late
 * yes is better than a fast no.
 */
export function answerFlags(b: Bot, w: World, t: ThinkCtx): void {
  const memo = b.flags;
  if (memo.answered.length) memo.answered = memo.answered.filter((id) => w.pings.some((g) => g.id === id));
  if (!w.pings.length || !reads(b)) return;
  const { me, myTeam, mine, idle, used, total } = t;
  let fresh = false;
  for (const g of w.pings) if (g.p !== me && heard(w, g) && !w.hostile(g.p, me) && !memo.answered.includes(g.id)) fresh = true;
  if (!fresh) return;
  const diff = FLAG_DIFFICULTY[b.cfg.difficulty] ?? FLAG_DIFFICULTY[1];
  const pers = FLAG_PERSONALITY[b.cfg.personality];
  if (stressOf(w, t) > diff.calm * pers.calm) return;

  // Home, as `attack` finds it.
  let hx = 0, hy = 0;
  const from = mine.length ? mine.map((n) => [n.x, n.y]) : idle.map((s) => [w.x[s], w.y[s]]);
  for (const [x, y] of from) (hx += x), (hy += y);
  if (from.length) (hx /= from.length), (hy /= from.length);
  const reserve = Math.floor(total * b.p.reserve);
  let free = 0;
  for (const s of idle) if (!used.has(s)) free++;
  // Spare dots: free ones past part of the home reserve (`FLAG_BOT.keep`). An ally's call is urgent, like a threat at home, when a bot keeps none.
  let spare = free - Math.max(0, Math.floor(reserve * FLAG_BOT.keep) - t.guarded);
  const players = b.d.gentle ? playerMask(w) : 0;
  // Found once, when a flag first needs them.
  let flying: number[] | null = null;
  let peel = 0, home = -1;

  for (const g of w.pings) {
    if (g.p === me || !heard(w, g) || w.hostile(g.p, me) || memo.answered.includes(g.id)) continue;
    const attack = g.k === ATTACK || (g.k === GOING && onRival(w, me, g));
    if (!attack && g.k !== HELP && g.k !== DEFEND) {
      memo.answered.push(g.id);
      continue;
    }
    // One teammate answers: the first responder, or the next once it can't.
    // Once someone said yes the rest stand down, unless the fight is big.
    const [h, f] = strength(w, g.x, g.y, FLAG_BOT.near, myTeam);
    if (g.yes && h < FLAG_BOT.more) {
      memo.answered.push(g.id);
      continue;
    }
    if (!g.yes && !myTurn(w, g, me)) {
      // not in the running at all: it stays out; otherwise it waits its turn
      if (!responders(w, g).includes(me)) memo.answered.push(g.id);
      continue;
    }
    const min = attack ? FLAG_BOT.minJoin : FLAG_BOT.minSend;
    let ok = true;
    // A gentle bot (#117) doesn't join an attack on a player outside its turn.
    if (attack && b.d.gentle && atPlayer(w, g, players) && !playersOpen(b, w, players)) ok = false;
    if (ok && w.terrain.pathDist(hx, hy, g.x, g.y, w.tick) > FLAG_BOT.reach) ok = false;
    // An Attack can turn part of a group on its way elsewhere (#446): dots within `turn` px of the flag, or nearer it than where they're going.
    let turn: number[] = [];
    if (ok && attack) {
      if (!flying) {
        flying = inFlight(b, w, t);
        peel = Math.floor(flying.length * FLAG_BOT.peel);
      }
      const d2 = (s: number) => (w.x[s] - g.x) ** 2 + (w.y[s] - g.y) ** 2;
      for (const s of flying) {
        const far2 = Math.max(FLAG_BOT.turn ** 2, (orderX(w, s) - w.x[s]) ** 2 + (orderY(w, s) - w.y[s]) ** 2);
        // not those already going there
        if (d2(s) <= far2 && (w.ox[s] - g.x) ** 2 + (w.oy[s] - g.y) ** 2 > FLAG_BOT.near ** 2) turn.push(s);
      }
      turn.sort((a, c) => d2(a) - d2(c) || a - c);
      turn = turn.slice(0, peel);
    }
    const pool = Math.max(0, spare) + turn.length;
    let count = 0;
    if (ok) {
      const need = attack ? h * b.d.margin + 4 - f : h * 1.3 + 3 - f;
      count = Math.min(Math.floor(pool * diff.give), Math.ceil(Math.max(need * 1.3, FLAG_BOT.guard)));
      if (count < min) {
        // Short of dots, but some come home soon (#446): wait for them rather than say no.
        if (home < 0) home = comingHome(w, t);
        if (w.tick - g.t0 < FLAG_BOT.defer * TICK_HZ && Math.floor((pool + home) * diff.give) >= min) continue;
        ok = false;
      }
    }
    memo.answered.push(g.id);
    // How often it answers: difficulty and personality. Rolled only once it could, so the rng stream moves only for real choices.
    if (ok) {
      const odds = diff.answer * (attack ? pers.attack : pers.defend);
      ok = odds >= 1 || b.rng.next() < odds;
    }
    if (ok) {
      // idle dots first, then the nearest of those on the move
      const slots = t.take(g.x, g.y, Math.min(count, Math.max(0, spare)), 1e9);
      spare -= slots.length;
      if (slots.length < count) {
        const turned = new Set(turn.slice(0, count - slots.length));
        slots.push(...turned);
        flying = flying!.filter((s) => !turned.has(s));
        peel -= turned.size;
      }
      const nest: Nest | undefined = g.nest >= 0 && !g.unit ? w.nests[g.nest] : undefined;
      // a long walk: a gate first, and the order routes through it (#407)
      if (w.warpOn) warpFor(b, w, t, 'ally', slots, g.x, g.y);
      if (nest) t.send(slots, nest);
      else b.issue(w, { t: 'move', p: me, units: slots.map((s) => w.uid[s]), x: g.x, y: g.y, nest: -1 });
    }
    if (ok || g.k !== GOING) b.issue(w, { t: 'ack', p: me, id: g.id, ok });
  }
}

/**
 * How an ally's flag changes a nest's worth to us. A free nest an ally said
 * it's Going to is worth less, so we don't send our army to the same place. A
 * rival's nest an ally flagged Attack (or Going) on is worth more (#446), so
 * our next attack goes there too.
 */
export function flagValue(b: Bot, w: World, n: Nest): number {
  if (!w.pings.length || !reads(b)) return 1;
  const rival = n.owner >= 0 && n.owner !== NEUTRAL;
  if (rival && !w.hostile(n.owner, b.faction)) return 1;
  const r2 = FLAG_BOT.goingNear ** 2;
  for (const g of w.pings) {
    if (g.p === b.faction || !heard(w, g) || w.hostile(g.p, b.faction)) continue;
    if ((g.x - n.x) ** 2 + (g.y - n.y) ** 2 > r2) continue;
    if (g.k === GOING) return rival ? FLAG_BOT.aligned : FLAG_BOT.going;
    if (rival && g.k === ATTACK) return FLAG_BOT.aligned;
  }
  return 1;
}

/**
 * Danger (#451): an ally's warning, not a request, so no ack. Read once a
 * think, before the bot answers flags or picks an attack: `dangerWeigh` then
 * weighs targets near a flag, and here a nest of its own near one gets a
 * guard, as a home threat would, before its dots go anywhere else. The guard
 * is part of its home reserve (`t.guarded`), not more on top. A bot too busy
 * to look at flags (`stressOf`, as in `answerFlags`) misses these too.
 */
export function heedDanger(b: Bot, w: World, t: ThinkCtx): void {
  if (!FLAG_BOT.danger || !w.pings.length || !reads(b)) return;
  const { me, myTeam, mine, hostile, total } = t;
  const spots: DangerSpot[] = [];
  for (const g of w.pings) {
    if (g.k !== DANGER || g.p === me || !heard(w, g) || w.hostile(g.p, me)) continue;
    spots.push({ x: g.x, y: g.y, h: strength(w, g.x, g.y, FLAG_BOT.dangerNear, myTeam)[0] });
  }
  if (!spots.length) return;
  const diff = FLAG_DIFFICULTY[b.cfg.difficulty] ?? FLAG_DIFFICULTY[1];
  if (stressOf(w, t) > diff.calm * FLAG_PERSONALITY[b.cfg.personality].calm) return;
  t.danger = spots;
  // Nests by a flag, nearest it first (ties by id), so the one about to be hit is guarded first and keeps its dots.
  const near: [number, Nest][] = [];
  for (const n of mine) {
    // under attack already: `defend` sent what it needs
    if (hostile[n.id] > 0) continue;
    let d2 = Infinity;
    for (const d of spots) d2 = Math.min(d2, (d.x - n.x) ** 2 + (d.y - n.y) ** 2);
    if (d2 <= (n.r + FLAG_BOT.dangerHome) ** 2) near.push([d2, n]);
  }
  near.sort((a, c) => a[0] - c[0] || a[1].id - c[1].id);
  // One guard's worth a think in all: a flag between two nests doesn't empty the map.
  let budget = Math.max(FLAG_BOT.guard, Math.ceil(total * b.p.reserve * FLAG_BOT.dangerKeep));
  for (const [, n] of near) {
    if (budget <= 0) break;
    // dots already there stay, then the nearest come
    const kept = t.take(n.x, n.y, budget, n.r + 70);
    const come = t.take(n.x, n.y, budget - kept.length, FLAG_BOT.holdReach);
    t.send(come, n);
    budget -= kept.length + come.length;
    t.guarded += kept.length + come.length;
  }
}

/**
 * How an ally's Danger flag changes a target (#451), as [value, extra
 * enemies]. A target is in danger when the nest, or the straight line to it
 * from our nearest nest (a cheap stand-in for the path), passes within
 * `dangerNear` of a flag. Then it's worth `avoid`, unless the `available`
 * dots outnumber the enemies there `outnumber` times; if so it's worth as
 * much, but those enemies count toward what the attack must send.
 */
export function dangerWeigh(t: ThinkCtx, n: Nest, available: number): [number, number] {
  if (!t.danger.length) return [1, 0];
  let ax = t.hx, ay = t.hy, best = Infinity;
  for (const m of t.mine) {
    const d2 = (m.x - n.x) ** 2 + (m.y - n.y) ** 2;
    if (d2 < best) (best = d2), (ax = m.x), (ay = m.y);
  }
  const r2 = FLAG_BOT.dangerNear ** 2;
  const dx = n.x - ax, dy = n.y - ay;
  const len2 = dx * dx + dy * dy;
  let h = 0;
  for (const d of t.danger) {
    const u = len2 > 0 ? Math.max(0, Math.min(1, ((d.x - ax) * dx + (d.y - ay) * dy) / len2)) : 1;
    if ((ax + u * dx - d.x) ** 2 + (ay + u * dy - d.y) ** 2 <= r2) h = Math.max(h, d.h, FLAG_BOT.dangerMin);
  }
  if (h === 0) return [1, 0];
  return available >= h * FLAG_BOT.outnumber ? [1, h] : [FLAG_BOT.avoid, 0];
}

/** Live flags (not plain pings) from bots on `team` that aren't stand-ins: what the team cap counts. */
export function botFlagsOnTeam(w: World, team: number): number {
  let n = 0;
  for (const g of w.pings) {
    if (g.k === 0 || !heard(w, g) || w.teamOf[g.p] !== team) continue;
    if (w.bots.some((o) => o.faction === g.p && !o.cfg.standIn)) n++;
  }
  return n;
}

/**
 * Flag for allies, players and bots: Help on a nest the bot can't hold alone
 * with an ally's dots in range, or Attack on the rival nest it just launched
 * an attack at (`before`: how many idle dots were in use before the attack
 * step, so dots sent to answer a flag never raise one). Spam limits: a
 * cooldown per bot, one live flag per bot, no repeat on the same nest for a
 * while, none where an ally's flag already is, and a cap on bots' live flags
 * per team.
 */
export function sendFlags(b: Bot, w: World, t: ThinkCtx, before: number): void {
  if (!FLAG_BOT.send || b.cfg.passive || b.cfg.flags === false) return;
  const { me, myTeam, mine, hostile, friendly } = t;
  const standIn = !!b.cfg.standIn;
  let audience = 0;
  for (let f = 0; f < NEUTRAL; f++) {
    const fa = w.factions[f];
    if (f !== me && fa.active && !fa.eliminated && w.teamOf[f] === myTeam) audience |= 1 << f;
  }
  if (!audience) return;
  const memo = b.flags;
  if (memo.last >= 0 && w.tick - memo.last < FLAG_BOT.cooldown * TICK_HZ) return;
  if (pingWait(w, me) > 0 || w.pings.some((g) => g.p === me && g.k !== 0 && heard(w, g))) return;
  if (!standIn && botFlagsOnTeam(w, myTeam) >= FLAG_BOT.teamCap) return;
  // Forget nests flagged long enough ago.
  const repeat = FLAG_BOT.repeat * TICK_HZ;
  const kept: number[] = [];
  for (let k = 0; k < memo.flagged.length; k += 2) if (w.tick - memo.flagged[k + 1] < repeat) kept.push(memo.flagged[k], memo.flagged[k + 1]);
  memo.flagged = kept;
  const near2 = FLAG_BOT.near ** 2;
  const recent = (id: number) => {
    for (let k = 0; k < kept.length; k += 2) if (kept[k] === id) return true;
    // a teammate's flag is already there: one is enough
    const n = w.nests[id];
    return w.pings.some((g) => g.k !== 0 && heard(w, g) && !w.hostile(g.p, me) && (g.x - n.x) ** 2 + (g.y - n.y) ** 2 <= near2);
  };

  // Help: the nest losing worst that an ally could reach.
  let help: Nest | null = null, worst = 0;
  for (const n of mine) {
    if (hostile[n.id] < FLAG_BOT.helpMin || recent(n.id)) continue;
    // Rival players only: wild swarms wander by, and they're no call to rally the team.
    let h = 0;
    queryRadius(w, n.x, n.y, n.r + 70, scratch);
    for (const s of scratch) if (w.owner[s] !== NEUTRAL && w.hostile(w.owner[s], me)) h += UNIT_STATS[w.kind[s]].weight;
    if (h < FLAG_BOT.helpMin) continue;
    let own = 0;
    queryRadius(w, n.x, n.y, FLAG_BOT.holdReach, scratch);
    for (const s of scratch) if (w.owner[s] === me) own += UNIT_STATS[w.kind[s]].weight;
    const short = h * 1.3 + 3 - Math.max(own, friendly[n.id]);
    if (short <= worst) continue;
    let near = 0;
    queryRadius(w, n.x, n.y, FLAG_BOT.allyReach, scratch);
    for (const s of scratch) if (audience & (1 << w.owner[s])) near++;
    if (near < FLAG_BOT.allyMin) continue;
    help = n;
    worst = short;
  }
  let flag: [number, Nest] | null = help ? [HELP, help] : null;

  // Attack: a big enough group just sent at a rival's nest. Not one staged
  // outside a mouth, or on its way to gather in the open (`hold`, the slower
  // pace): allies would walk in alone while it gathers.
  const staged = b.staged.some((st) => st.target === b.focus && (!!st.hold || st.until === w.tick + stageTicks(w)));
  if (!flag && !staged && b.focus >= 0 && worthOf(w, [...t.used].slice(before)) >= FLAG_BOT.attackMin) {
    const n = w.nests[b.focus];
    if (n.owner >= 0 && n.owner !== NEUTRAL && w.hostile(n.owner, me) && !recent(n.id)) flag = [ATTACK, n];
  }
  if (!flag) return;
  const [k, n] = flag;
  b.issue(w, { t: 'ping', p: me, k, x: n.x, y: n.y, nest: n.id, unit: 0 });
  memo.last = w.tick;
  memo.flagged.push(n.id, w.tick);
}
