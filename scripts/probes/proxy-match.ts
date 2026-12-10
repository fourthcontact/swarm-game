// One headless match with the human proxy (src/proxy/proxy.ts), measured like
// the recordings (#29, #37). Shared by proxy-probe.ts and plan-probe.ts (#457),
// and run on worker threads by games.ts, so it needs nothing but the job.
import type { Command } from '../../src/sim/commands';
import { TICK_HZ } from '../../src/sim/constants';
import { createWorld, type MatchSetup } from '../../src/sim/setup';
import { step } from '../../src/sim/step';
import { Proxy, type ProxyOptions } from '../../src/proxy/proxy';
import { countDeaths, share, tally, type DeathTally } from '../replay/deaths';

export interface Game {
  setup: MatchSetup;
  /** the measured proxy's seat, and its options */
  seat: number;
  proxy: ProxyOptions;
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
}
export const stats = (): Stats => ({ played: 0, won: 0, capped: 0, drawn: 0, place: [], minutes: [], kills: 0, lost: 0, n2: [], n3: [], peak: [], nestLost: 0, firstLoss: [], orders: 0, rallies: 0, moves: 0, moveUnits: 0, powers: 0, upgrades: 0, died: tally(), botDied: tally() });
export const pct = (a: number, b: number) => `${((100 * a) / Math.max(1, b)).toFixed(0)}%`;
export const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
export const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const POWERS = new Set<Command['t']>(['surge', 'nova', 'fortify', 'barrage', 'blink', 'lockdown']);

/** Play one match to its end or the cap; the stats are the measured proxy's. */
export function play(g: Game): Stats {
  const { setup, seat } = g;
  const s = stats();
  const w = createWorld(setup);
  const proxy = new Proxy(seat, g.proxy);
  const rivals = (g.rivals ?? []).map(([f, o]) => new Proxy(f, o));
  const first = [-1, -1];
  let peak = 0;
  // Who held each nest at the last check, to spot the proxy losing one (#117).
  const owners = w.nests.map((n) => n.owner);
  let firstLoss = -1;
  // Elimination order, for placement in FFAs.
  const out: number[] = [];
  while (!w.over && w.tick < g.cap) {
    const cmds = proxy.think(w);
    for (const c of cmds) {
      s.orders++;
      if (c.t === 'move') (s.moves++, (s.moveUnits += c.units.length));
      if (c.t === 'rally') s.rallies++;
      if (POWERS.has(c.t)) s.powers++;
      if (c.t === 'upgrade') s.upgrades++;
    }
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
    }
  }
  s.played++;
  if (!w.over) s.capped++;
  const team = w.teamOf[seat];
  const held = (f: number) => w.nests.filter((n) => n.owner === f).length;
  const won = w.over ? w.winnerTeam === team : setup.players.every((p) => p.faction === seat || held(seat) > held(p.faction));
  if (won) s.won++;
  else if (!w.over && setup.players.every((p) => held(seat) >= held(p.faction))) s.drawn++;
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
    else if (Array.isArray(v)) (all[k] as number[]).push(...v);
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
  console.log(`${''.padEnd(12)}  proxy died: ${share(s.died)}`);
  console.log(`${''.padEnd(12)}  bots died:  ${share(s.botDied)}`);
}
