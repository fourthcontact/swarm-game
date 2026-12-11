// One headless match with the human proxy (src/proxy/proxy.ts), measured like
// the recordings (#29, #37). Shared by proxy-probe.ts and plan-probe.ts (#457),
// and run on worker threads by games.ts, so it needs nothing but the job.
import { applyCommand, type Command } from '../../src/sim/commands';
import { TICK_HZ } from '../../src/sim/constants';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { inArmy, type World } from '../../src/sim/world';
import { Proxy, type ProxyOptions } from '../../src/proxy/proxy';
import { countDeaths, share, tally, type DeathTally } from '../replay/deaths';

export interface Game {
  setup: MatchSetup;
  /** the measured seat, and its proxy's options; without them the seat is the setup's bot (plan-probe's bot modes, #487) */
  seat: number;
  proxy?: ProxyOptions;
  /** other seats played by proxies (plan-probe.ts), with their options; the rest are the setup's bots */
  rivals?: [number, ProxyOptions][];
  /** ticks before the match is called on nests held */
  cap: number;
}

export interface Stats {
  played: number;
  won: number;
  /** games that reached the cap, and those of them where the proxy tied for the most nests */
  capped: number;
  drawn: number;
  place: number[];
  minutes: number[];
  kills: number;
  lost: number;
  n2: number[];
  n3: number[];
  peak: number[];
  /** games where the proxy lost one of its nests (knocked neutral or taken), and when it first did (s) */
  nestLost: number;
  firstLoss: number[];
  orders: number;
  rallies: number;
  moves: number;
  moveUnits: number;
  powers: number;
  upgrades: number;
  died: DeathTally;
  botDied: DeathTally;
  /** nests the proxy held at 60 s and 120 s; the same for each other seat (#457) */
  n60: number[];
  n120: number[];
  rivalN60: number[];
  rivalN120: number[];
  /** the proxy's largest detachment over the game, and the largest of any other seat's (#457, see largestGroup) */
  peakGroup: number[];
  rivalPeakGroup: number[];
  /** games where any seat fielded a detachment of BIG or more; where the proxy did so first; where whoever did so first won */
  big: number;
  bigFirst: number;
  bigFirstWon: number;
  /** every seat's result, for tables where proxies of several plans share a game */
  seats: SeatResult[];
  /** the other seats' bots' orders (#487): all of them, moves, dots in those moves, and per game the most dots in one move */
  botOrders: number;
  botMoves: number;
  botMoveUnits: number;
  botPeakMove: number[];
  /** per game, the most dots in one of the measured seat's move orders (#487) */
  peakMove: number[];
}

export interface SeatResult {
  faction: number;
  /** the game, so seats of one game can be told apart */
  game: number;
  won: boolean;
  drawn: boolean;
  n60: number;
  n120: number;
  peak: number;
}

/** A detachment this size is the playtest's "close to uncounterable" blob (#457). */
export const BIG = 100;
/** Units in grid cells this wide that touch (8 ways) count as one detachment. */
const GROUP_CELL = 40;

/**
 * The size of faction f's largest detachment: army units binned into
 * GROUP_CELL cells, with touching cells joined. Units within about one to two
 * cells of each other chain together, so a dense rally stream can join a blob.
 */
export function largestGroup(w: World, f: number): number {
  const cells = new Map<number, number>();
  const cols = Math.ceil(w.width / GROUP_CELL) + 2;
  for (let i = 0; i < w.n; i++) {
    if (w.owner[i] !== f || !inArmy(w, i)) continue;
    const k = (Math.floor(w.y[i] / GROUP_CELL) + 1) * cols + Math.floor(w.x[i] / GROUP_CELL) + 1;
    cells.set(k, (cells.get(k) ?? 0) + 1);
  }
  let best = 0;
  const seen = new Set<number>();
  const stack: number[] = [];
  for (const start of cells.keys()) {
    if (seen.has(start)) continue;
    seen.add(start);
    stack.push(start);
    let n = 0;
    while (stack.length) {
      const c = stack.pop()!;
      n += cells.get(c)!;
      for (const d of [-cols - 1, -cols, -cols + 1, -1, 1, cols - 1, cols, cols + 1]) {
        if (cells.has(c + d) && !seen.has(c + d)) (seen.add(c + d), stack.push(c + d));
      }
    }
    best = Math.max(best, n);
  }
  return best;
}
export const stats = (): Stats => ({ played: 0, won: 0, capped: 0, drawn: 0, place: [], minutes: [], kills: 0, lost: 0, n2: [], n3: [], peak: [], nestLost: 0, firstLoss: [], orders: 0, rallies: 0, moves: 0, moveUnits: 0, powers: 0, upgrades: 0, died: tally(), botDied: tally(), n60: [], n120: [], rivalN60: [], rivalN120: [], peakGroup: [], rivalPeakGroup: [], big: 0, bigFirst: 0, bigFirstWon: 0, seats: [], botOrders: 0, botMoves: 0, botMoveUnits: 0, botPeakMove: [], peakMove: [] });
export const pct = (a: number, b: number) => `${((100 * a) / Math.max(1, b)).toFixed(0)}%`;
export const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
export const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const POWERS = new Set<Command['t']>(['surge', 'nova', 'fortify', 'barrage', 'blink', 'lockdown']);

/** Play one match to its end or the cap; the stats are the measured seat's. `id` tags its seat results. */
export function play(g: Game, id = 0): Stats {
  const { setup, seat } = g;
  const s = stats();
  const w = createWorld(setup);
  const proxy = g.proxy ? new Proxy(seat, g.proxy) : null;
  const rivals = (g.rivals ?? []).map(([f, o]) => new Proxy(f, o));
  let peakMove = 0, botPeakMove = 0;
  const count = (c: Command) => {
    s.orders++;
    if (c.t === 'move') (s.moves++, (s.moveUnits += c.units.length), (peakMove = Math.max(peakMove, c.units.length)));
    if (c.t === 'rally') s.rallies++;
    if (POWERS.has(c.t)) s.powers++;
    if (c.t === 'upgrade') s.upgrades++;
  };
  // Count the bots' orders (#487): a bot in the measured seat as a proxy's, the others as the bots'.
  for (const bot of w.bots) {
    bot.issue = (w2: World, c: Command) => {
      if (bot.faction === seat) count(c);
      else {
        s.botOrders++;
        if (c.t === 'move') (s.botMoves++, (s.botMoveUnits += c.units.length), (botPeakMove = Math.max(botPeakMove, c.units.length)));
      }
      applyCommand(w2, c);
    };
  }
  const first = [-1, -1];
  let peak = 0;
  // Who held each nest at the last check, to spot the proxy losing one (#117).
  const owners = w.nests.map((n) => n.owner);
  let firstLoss = -1;
  // Elimination order, for placement in FFAs.
  const out: number[] = [];
  // Per seat (#457): nests at 60 s and 120 s, the largest detachment, and who first fielded a BIG one.
  const seatsOf = setup.players.map((p) => p.faction);
  const nestsAt = new Map<number, number[]>(seatsOf.map((f) => [f, [-1, -1]]));
  const peaks = new Map<number, number>(seatsOf.map((f) => [f, 0]));
  let bigBy = -1, cross = -1;
  while (!w.over && w.tick < g.cap) {
    const cmds = proxy ? proxy.think(w) : [];
    for (const c of cmds) count(c);
    for (const r of rivals) cmds.push(...r.think(w));
    step(w, cmds);
    // Every tick, so a nest taken and lost between seconds still counts.
    for (const n of w.nests) {
      if (firstLoss < 0 && owners[n.id] === seat && n.owner !== seat) firstLoss = w.tick / TICK_HZ;
      owners[n.id] = n.owner;
    }
    countDeaths(w, (o) => (o === seat ? s.died : w.factions[o]?.active ? s.botDied : null));
    w.fx = [];
    w.deaths = [];
    if (w.tick % TICK_HZ === 0) {
      let k = 0;
      for (const n of w.nests) if (n.owner === seat) k++;
      if (k >= 2 && first[0] < 0) first[0] = w.tick / TICK_HZ;
      if (k >= 3 && first[1] < 0) first[1] = w.tick / TICK_HZ;
      peak = Math.max(peak, w.unitCount[seat]);
      for (const p of setup.players) if (w.factions[p.faction].eliminated && !out.includes(p.faction)) out.push(p.faction);
      const sec = w.tick / TICK_HZ;
      // Two seats crossing BIG in one sample: the bigger detachment counts as first.
      let crossed = 0;
      for (const f of seatsOf) {
        const size = largestGroup(w, f);
        peaks.set(f, Math.max(peaks.get(f)!, size));
        if (size >= BIG && bigBy < 0 && size > crossed) (crossed = size), (cross = f);
        if (sec === 60 || sec === 120) nestsAt.get(f)![sec === 60 ? 0 : 1] = w.nests.filter((n) => n.owner === f).length;
      }
      if (cross >= 0 && bigBy < 0) bigBy = cross;
    }
  }
  s.played++;
  if (!w.over) s.capped++;
  const team = w.teamOf[seat];
  const nests = (f: number) => w.nests.filter((n) => n.owner === f).length;
  // A capped Domination match goes to the team furthest into its hold, then
  // to key nests held, then all nests; otherwise to nests held.
  const keys = (f: number) => w.keys.filter((k) => w.nests[k].owner === f).length;
  const held = (f: number) => (w.keys.length ? w.domTicks[w.teamOf[f]] * 1e4 + keys(f) * 100 + nests(f) : nests(f));
  const won = w.over ? w.winnerTeam === team : setup.players.every((p) => p.faction === seat || held(seat) > held(p.faction));
  if (won) s.won++;
  else if (!w.over && setup.players.every((p) => held(seat) >= held(p.faction))) s.drawn++;
  const seatWon = (f: number) => (w.over ? w.winnerTeam === w.teamOf[f] : seatsOf.every((o) => o === f || held(f) > held(o)));
  const seatDrawn = (f: number) => !w.over && !seatWon(f) && seatsOf.every((o) => held(f) >= held(o));
  // A game ended before 60 or 120 s counts the nests held at the end.
  const at = (f: number, k: number) => (nestsAt.get(f)![k] >= 0 ? nestsAt.get(f)![k] : nests(f));
  for (const f of seatsOf) {
    s.seats.push({ faction: f, game: id, won: seatWon(f), drawn: seatDrawn(f), n60: at(f, 0), n120: at(f, 1), peak: peaks.get(f)! });
    if (f === seat) continue;
    s.rivalN60.push(at(f, 0));
    s.rivalN120.push(at(f, 1));
  }
  s.n60.push(at(seat, 0));
  s.n120.push(at(seat, 1));
  s.peakMove.push(peakMove);
  s.botPeakMove.push(botPeakMove);
  s.peakGroup.push(peaks.get(seat)!);
  s.rivalPeakGroup.push(Math.max(0, ...seatsOf.filter((f) => f !== seat).map((f) => peaks.get(f)!)));
  if (bigBy >= 0) {
    s.big++;
    if (bigBy === seat) s.bigFirst++;
    if (seatWon(bigBy)) s.bigFirstWon++;
  }
  const alive = setup.players.map((p) => p.faction).filter((f) => !out.includes(f));
  const ranked = [...alive.sort((a, b) => (a === seat ? -1 : b === seat ? 1 : held(b) - held(a))), ...out.reverse()];
  s.place.push(won ? 1 : ranked.indexOf(seat) + 1 + (alive.includes(seat) ? 1 : 0));
  s.minutes.push(w.tick / TICK_HZ / 60);
  s.kills += w.factions[seat].stats.kills;
  s.lost += w.factions[seat].stats.lost;
  if (first[0] >= 0) s.n2.push(first[0]);
  if (first[1] >= 0) s.n3.push(first[1]);
  s.peak.push(peak);
  if (firstLoss >= 0) (s.nestLost++, s.firstLoss.push(firstLoss));
  return s;
}

/** Add one game's (or row's) stats into `all`. */
export function merge(all: Stats, s: Stats): void {
  for (const k of Object.keys(all) as (keyof Stats)[]) {
    const v = s[k];
    if (typeof v === 'number') (all[k] as number) += v;
    else if (Array.isArray(v)) (all[k] as unknown[]).push(...v);
    else for (const site of Object.keys(v) as (keyof DeathTally)[]) (all[k] as DeathTally)[site] += v[site];
  }
}

/** proxy-probe's long report line, plus where each side died. */
export function report(name: string, s: Stats, ffa: boolean): void {
  const mins = s.minutes.reduce((a, b) => a + b, 0);
  console.log(
    [
      name.padEnd(12),
      `win ${((100 * s.won) / s.played).toFixed(0).padStart(3)}%`,
      ffa ? `place ${avg(s.place).toFixed(1)}` : '',
      `${avg(s.minutes).toFixed(1).padStart(4)}m`,
      `K/L ${(s.kills / Math.max(1, s.lost)).toFixed(2)}`,
      `nest2/3 ${avg(s.n2).toFixed(0)}/${avg(s.n3).toFixed(0)}s`,
      `peak ${avg(s.peak).toFixed(0).padStart(3)}`,
      `lost a nest ${pct(s.nestLost, s.played)} (first at ${avg(s.firstLoss).toFixed(0)}s)`,
      `orders/min ${(s.orders / mins).toFixed(1)} (move ${pct(s.moves, s.orders)} rally ${pct(s.rallies, s.orders)} power ${pct(s.powers, s.orders)} upg ${pct(s.upgrades, s.orders)})`,
      `dots/move ${(s.moveUnits / Math.max(1, s.moves)).toFixed(0)}`,
      `powers/min ${(s.powers / mins).toFixed(1)}`,
      `upg/min ${(s.upgrades / mins).toFixed(1)}`,
    ]
      .filter(Boolean)
      .join('  '),
  );
  console.log(`${''.padEnd(12)}  bots: orders/min ${(s.botOrders / mins).toFixed(1)}  dots/move ${(s.botMoveUnits / Math.max(1, s.botMoves)).toFixed(1)}  biggest order ${median(s.botPeakMove).toFixed(0)} (${BIG}+ in ${pct(s.botPeakMove.filter((k) => k >= BIG).length, s.played)})`);
  console.log(`${''.padEnd(12)}  proxy died: ${share(s.died)}`);
  console.log(`${''.padEnd(12)}  bots died:  ${share(s.botDied)}`);
}
