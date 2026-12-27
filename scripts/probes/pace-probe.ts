// Pace: how much time a player has, and how matches end. One seat is the
// human proxy (src/proxy/proxy.ts, one box-selected blob), the rest are bots.
// Usage: npx vite-node scripts/probes/pace-probe.ts [games per row] [mode] [size] [difficulty]
//   mode: ffa (default: the proxy and three bots), 1v1 (one bot), 2v2 and 3v3 (bots fill both teams),
//         bots (four bots, the first seat measured), dom (ffa in Domination),
//         plans (1v1 of proxies: each PLANS plan against the blob)
//   difficulty: a bot difficulty index (2, Hard)
// Rows are VARS times EVERY (the proxy decides every that many seconds, 2,6) or, in plans mode, VARS times PLANS:
//   VARS='{"today":null,"pace":{},"noRest":{"bot":{"rest":0}}}'   null plays Tactical as it is; an object plays
//   Tactical with the slower pace and those PACE knobs (src/sim/pace.ts) changed. Default: today and pace.
//   EXTRA='{"walls":true,"retype":true}' adds rules to every row (here drawn walls, #534)
//   GIFT=2 gives the measured seat the income of two plain crystals (the proxy never goes for real ones)
//   MINE='{"convert":true}' and THEIRS='{}' (plans mode: the blob's seat) are proxy knobs on top (src/proxy/proxy.ts)
//   EVERY=2,6  PLANS=raid,outriders,split,split3  CAP=40 (minutes)  WORKERS=8  JSON=out.json (every game's numbers)
// Bots resign at the slower pace, and the proxy always lets them; {"bot":{"resign":{"share":0}}} turns that off.
// Map options are the shared ones: TERRAIN, CAVES, EVENTS, LAYOUT (scripts/env.ts).
// A second table shows the measured seat's energy: time at full, crystals held, energy spent a minute.
// 64 games is about ±12 points on a win rate, 160 about ±8.
import { mainThread, mapJobs } from './threads';
import { CAVES, EVENTS, LAYOUT, TERRAIN, mergeKnobs } from '../env';
import { writeFileSync } from 'node:fs';
import { NEUTRAL, TICK_HZ } from '../../src/sim/constants';
import { PACE } from '../../src/sim/pace';
import { paceOf } from '../../src/sim/playtest';
import { ruleset, type Rules } from '../../src/sim/rules';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { queryRadius } from '../../src/sim/spatial';
import { step } from '../../src/sim/step';
import { inArmy, type World } from '../../src/sim/world';
import { PERSONALITIES } from '../../src/sim/ai/bot/config';
import { applyMode } from '../../src/game/matchSetup';
import { Proxy, preset, type ProxyKnobs } from '../../src/proxy/proxy';
import { avg, median } from './proxy-match';
import { EnergyMeter, energyTable, type EnergyUse } from './energy-meter';

const N = Number(process.argv[2] ?? 64);
const MODE = process.argv[3] ?? 'ffa';
const SIZE = (process.argv[4] ?? 'medium') as MatchSetup['size'];
const LEVEL = Number(process.argv[5] ?? 2);
const VARS = JSON.parse(process.env.VARS ?? '{"today":null,"pace":{}}') as Record<string, object | null>;
const EVERY = (process.env.EVERY ?? '2,6').split(',').map(Number);
const EXTRA = JSON.parse(process.env.EXTRA ?? '{}') as Partial<Rules>;
const GIFT = Number(process.env.GIFT ?? 0);
const MINE = JSON.parse(process.env.MINE ?? '{}') as Partial<ProxyKnobs>, THEIRS = JSON.parse(process.env.THEIRS ?? '{}') as Partial<ProxyKnobs>;
const CAP = Number(process.env.CAP ?? 40) * 60 * TICK_HZ;
const PLAN: Record<string, Partial<ProxyKnobs>> = { blob: {}, split: { split: 0.5 }, split3: { split: 0.33 }, raid: { raid: 0.2 }, raid3: { raid: 0.33 }, outriders: { raidKind: true } };
const PLANS = (process.env.PLANS ?? 'raid,outriders,split').split(',');
const TEAMS: Record<string, number[]> = { ffa: [0, 1, 2, 3], dom: [0, 1, 2, 3], bots: [0, 1, 2, 3], '1v1': [0, 1], plans: [0, 1], '2v2': [0, 0, 1, 1], '3v3': [0, 0, 0, 1, 1, 1] };
if (!TEAMS[MODE]) throw new Error(`mode: ${Object.keys(TEAMS).join(', ')}`);
/** a nest is in trouble with this many enemy dots within NEAR px of its ring; the trouble is over after CALM s without */
const PARTY = 3, NEAR = 60, CALM = 5;
/** a level-2 upgrade pays back in about this long (s) */
const PAYBACK = 50;

interface Job { v: string; row: string; every: number; plan: string; g: number }
interface Game {
  won: boolean; capped: boolean; min: number;
  /** seconds; -1: never */
  neutrals: number; arrive: number; lost: number;
  /** seconds from trouble starting to the nest falling, and from 3+ enemies on the nest itself */
  warn: number[]; fall: number[];
  /** seconds each nest a player took stayed theirs (all seats; the measured seat) */
  held: number[]; mine: number[];
  /** share of the measured seat's time with 1+ and 2+ nests in trouble */
  one: number; two: number;
  /** dots: the measured seat's average, and at 60, 120, 300 s */
  army: number; armyAt: number[];
  /** all seats still in: average army, and nests changing hands a minute */
  field: number; flips: number;
  /** at the first nest lost: enemy dots at it, and the biggest rival army over the measured seat's */
  hit: number; odds: number;
  energy: EnergyUse;
  /** batches the measured seat converted (?convert) */
  conv: number;
}

const jobs: Job[] = [];
for (const v of Object.keys(VARS)) {
  const rows = MODE === 'plans' ? PLANS.map((plan) => ({ plan, every: 2, row: plan })) : MODE === 'bots' ? [{ plan: 'blob', every: 2, row: 'bots' }] : EVERY.map((every) => ({ plan: 'blob', every, row: `${every}s` }));
  for (const r of rows) for (let g = 0; g < N; g++) jobs.push({ v, ...r, g });
}

const DEFAULTS = JSON.stringify(PACE);
const scratch: number[] = [];

/** Enemy army dots of `team`'s within r of a point. */
function enemies(w: World, team: number, x: number, y: number, r: number): number {
  queryRadius(w, x, y, r, scratch);
  let k = 0;
  for (const s of scratch) if (w.owner[s] !== NEUTRAL && w.teamOf[w.owner[s]] !== team && inArmy(w, s)) k++;
  return k;
}

function playOne(j: Job): Game {
  mergeKnobs(PACE, JSON.parse(DEFAULTS));
  const knobs = VARS[j.v];
  if (knobs) mergeKnobs(PACE, knobs);
  const teams = TEAMS[MODE], n = teams.length;
  // With only bots every seat is the same match, so each game gets a map of its own.
  const seat = MODE === 'bots' ? 0 : j.g % n, round = MODE === 'bots' ? j.g : Math.floor(j.g / n);
  const players: MatchSetup['players'] = teams.map((team, i) =>
    MODE === 'plans' || (i === seat && MODE !== 'bots')
      ? { faction: i, team, human: true }
      : { faction: i, team, human: false, bot: { difficulty: LEVEL, personality: PERSONALITIES[(i + round) % 4] } });
  const rules = { ...ruleset('tactical'), startPick: false, ...EXTRA, ...(knobs ? { pace: true } : {}) };
  const seed = 8100 + round * 7;
  const w = createWorld(applyMode({ seed, size: SIZE, terrain: TERRAIN, caves: CAVES, events: EVENTS, layout: LAYOUT, rules, players }, MODE === 'dom' ? 'domination' : 'conquest'));
  const base = preset(process.env.PRESET ?? 'default');
  const proxies = MODE === 'bots' ? [] : [new Proxy(seat, { skill: 1, knobs: { ...base, every: j.every, ...PLAN[j.plan], ...MINE } })];
  if (MODE === 'plans') proxies.push(new Proxy(1 - seat, { skill: 1, knobs: { ...base, ...THEIRS } }));

  const player = (f: number) => f >= 0 && f !== NEUTRAL;
  const own = w.nests.map((n) => n.owner);
  const since: number[] = w.nests.map((n) => (player(n.owner) ? 0 : -1));
  const trouble: { from: number; last: number }[] = w.nests.map(() => ({ from: -1, last: -1 }));
  const on: number[] = w.nests.map(() => -1);
  const r: Game = { won: false, capped: false, min: 0, neutrals: -1, arrive: -1, lost: -1, warn: [], fall: [], held: [], mine: [], one: 0, two: 0, army: 0, armyAt: [-1, -1, -1], field: 0, flips: 0, hit: -1, odds: -1, conv: 0, energy: null! };
  const meter = new EnergyMeter(w, seat, GIFT);
  let secs = 0, field = 0, fieldN = 0;
  while (!w.over && w.tick < CAP) {
    const orders = proxies.flatMap((p) => p.think(w));
    // The proxy lets bots resign when they ask.
    if (w.concedes) for (const p of proxies) {
      const c = paceOf(w)?.askedOf(w, p.f);
      if (c) orders.push({ t: 'concede', p: p.f, team: c.team, ok: true });
    }
    step(w, orders);
    meter.tick(w);
    for (const o of orders) if (o.t === 'convert' && o.p === seat && w.converts?.some((c) => c.nest === o.nest)) r.conv++;
    w.fx = [];
    w.deaths = [];
    if (w.tick % 6) continue;
    const now = w.tick / TICK_HZ;
    let bad = 0, free = 0;
    for (const n of w.nests) {
      const was = own[n.id], t = trouble[n.id];
      if (n.owner === NEUTRAL) free++;
      if (was !== n.owner) {
        if (player(was)) {
          r.flips++;
          r.held.push(now - since[n.id]);
          if (was === seat) {
            r.mine.push(now - since[n.id]);
            if (r.lost < 0) {
              r.lost = now;
              r.hit = enemies(w, w.teamOf[seat], n.x, n.y, n.r + NEAR);
              r.odds = Math.max(...players.filter((p) => w.teamOf[p.faction] !== w.teamOf[seat]).map((p) => w.unitCount[p.faction])) / Math.max(1, w.unitCount[seat]);
            }
            if (t.from >= 0) r.warn.push(now - t.from);
            if (on[n.id] >= 0) r.fall.push(now - on[n.id]);
          }
        }
        own[n.id] = n.owner;
        since[n.id] = now;
        t.from = on[n.id] = -1;
      }
      if (n.owner !== seat) continue;
      const team = w.teamOf[seat];
      if (enemies(w, team, n.x, n.y, n.r + NEAR) >= PARTY) {
        if (t.from < 0) t.from = now;
        t.last = now;
        if (r.arrive < 0) r.arrive = now;
      } else if (t.from >= 0 && now - t.last > CALM) t.from = -1;
      if (t.from >= 0) bad++;
      const here = enemies(w, team, n.x, n.y, n.r);
      if (here >= PARTY) on[n.id] = on[n.id] < 0 ? now : on[n.id];
      else if (!here) on[n.id] = -1;
    }
    if (r.neutrals < 0 && free <= w.nests.length * 0.1) r.neutrals = now;
    if (w.tick % TICK_HZ) continue;
    const at = [60, 120, 300].indexOf(now);
    if (at >= 0) r.armyAt[at] = w.unitCount[seat];
    for (const p of players) if (!w.factions[p.faction].eliminated) (field += w.unitCount[p.faction]), fieldN++;
    if (w.factions[seat].eliminated) continue;
    secs++;
    r.army += w.unitCount[seat];
    if (bad) r.one++;
    if (bad > 1) r.two++;
  }
  // Nests still held at the end count for as long as they were held: a floor, not the full stay.
  const end = w.tick / TICK_HZ;
  for (const n of w.nests) if (player(n.owner)) (r.held.push(end - since[n.id]), n.owner === seat && r.mine.push(end - since[n.id]));
  r.min = end / 60;
  r.capped = !w.over;
  r.energy = meter.use;
  const nests = (team: number) => w.nests.filter((n) => player(n.owner) && w.teamOf[n.owner] === team).length;
  const mine = w.teamOf[seat];
  r.won = w.over ? w.winnerTeam === mine : [...new Set(teams)].every((t) => t === mine || nests(mine) > nests(t));
  secs = Math.max(1, secs);
  r.one /= secs;
  r.two /= secs;
  r.army /= secs;
  r.field = field / Math.max(1, fieldN);
  r.flips /= Math.max(1e-9, r.min);
  return r;
}

const games = await mapJobs(import.meta.url, jobs, playOne);
if (mainThread) {
  const f = (x: number, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '-');
  const med = (xs: number[]) => median(xs.filter((x) => x >= 0));
  const pct = (xs: boolean[]) => f((100 * xs.filter(Boolean).length) / Math.max(1, xs.length));
  const q = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
  console.log(`${MODE}, ${SIZE}, bots ${LEVEL}, terrain ${TERRAIN}, caves ${CAVES}, events ${EVENTS}${process.env.EXTRA ? `, extra rules ${process.env.EXTRA}` : ''}${GIFT ? `, income of ${GIFT} crystals given` : ''}; ${N} games a row. Times are match seconds, medians.`);
  console.log('| row | win % | min | p90 | >25m % | >30m % | cap % | neutrals gone | first enemies | first loss | warning | falls | nests held (all) | held (mine) | mine >50 s % | trouble 1+ % | 2+ % | army avg | army 60/120/300 | field army | flips/min | first hit | odds | batches |');
  console.log(`|${'---|'.repeat(24)}`);
  for (let at = 0; at < games.length; at += N) {
    const rs = games.slice(at, at + N), j = jobs[at], mine = rs.flatMap((r) => r.mine), mins = rs.map((r) => r.min);
    console.log(`| ${[`${j.v} ${j.row}`, pct(rs.map((r) => r.won)), f(median(mins), 1), f(q(mins, 0.9), 1), pct(mins.map((m) => m > 25)), pct(mins.map((m) => m > 30)), pct(rs.map((r) => r.capped)),
      f(med(rs.map((r) => r.neutrals))), f(med(rs.map((r) => r.arrive))), f(med(rs.map((r) => r.lost))), f(median(rs.flatMap((r) => r.warn)), 1), f(median(rs.flatMap((r) => r.fall)), 1),
      f(median(rs.flatMap((r) => r.held))), f(median(mine)), pct(mine.map((s) => s > PAYBACK)), f(100 * avg(rs.map((r) => r.one))), f(100 * avg(rs.map((r) => r.two))),
      f(avg(rs.map((r) => r.army))), [0, 1, 2].map((k) => f(med(rs.map((r) => r.armyAt[k])))).join('/'), f(avg(rs.map((r) => r.field))), f(avg(rs.map((r) => r.flips)), 1), f(med(rs.map((r) => r.hit))), f(med(rs.map((r) => r.odds)), 1), f(avg(rs.map((r) => r.conv)), 1)].join(' | ')} |`);
  }
  const rows = Array.from({ length: jobs.length / N }, (_, k) => k * N);
  console.log(energyTable(rows.map((at) => ({ row: `${jobs[at].v} ${jobs[at].row}`, uses: games.slice(at, at + N).map((g) => g.energy) }))));
  if (process.env.JSON) writeFileSync(process.env.JSON, JSON.stringify(jobs.map((j, i) => ({ ...j, ...games[i] }))));
}
