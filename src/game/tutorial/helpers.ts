import { TICK_HZ, UPGRADE_PICK_RADIUS } from '../../sim/constants';
import type { DemoAction } from '../../ui/menu/demo';
import { feedNeed } from '../../sim/commands';
import { slotsCost, type GroupPower } from '../../sim/powerPrice';
import { inNova } from '../nova';
import { inArmy, orderX, orderY, UNIT_FEEDING, WILD_SWARM } from '../../sim/world';
import { queryRadius } from '../../sim/spatial';
import type { TimedCommand } from '../session';
import type { Lock, Hint, StepCtx, Step } from './types';

/** Step checks, status lines and ghost-cursor demos the missions share. */

/** Every power: the first missions hide them all. */
export const ALL_POWERS: Lock[] = ['surge', 'nova', 'upgrade', 'fortify', 'barrage', 'blink', 'lockdown'];

export const owned = (c: StepCtx) => c.w.nests.filter((n) => n.owner === c.human).length;
export const unowned = (ids: number[]) => (c: StepCtx) => ids.filter((id) => c.w.nests[id]?.owner !== c.human);
export const won = (c: StepCtx) => c.w.over && c.w.winnerTeam === c.w.teamOf[c.human];

/** Has an order of this type been given since the current step began? Scans in place: no copy of the log per frame (#313). */
export const orderedSince = (c: StepCtx, t: TimedCommand['cmd']['t']) => {
  for (let k = c.since ?? 0; k < c.log.length; k++) if (c.log[k].cmd.t === t) return true;
  return false;
};
/** A spot dots can be headed for, and how close their order point must be to count. */
export type Spot = { x: number; y: number; r: number };
export const nestSpot = (c: StepCtx, id: number): Spot => ({ x: c.w.nests[id].x, y: c.w.nests[id].y, r: c.w.nests[id].r * 1.6 });
/**
 * Which of these spots some of your dots are headed for, read from the world
 * (#115): each dot's order point, so it counts however and whenever you sent
 * them (a step early, a rally point), and stops counting if they all die.
 */
export function headingTo(c: StepCtx, spots: Spot[]): boolean[] {
  const hit = spots.map(() => false);
  let left = spots.length;
  const { w } = c;
  for (let i = 0; i < w.n && left; i++) {
    if (w.owner[i] !== c.human || !inArmy(w, i)) continue;
    // A plain loop: no closure per unit (#313).
    for (let k = 0; k < spots.length; k++) {
      const p = spots[k];
      if (!hit[k] && (orderX(w, i) - p.x) ** 2 + (orderY(w, i) - p.y) ** 2 <= p.r * p.r) {
        hit[k] = true;
        left--;
      }
    }
  }
  return hit;
}
export const headingAny = (c: StepCtx, spots: Spot[]) => headingTo(c, spots).some(Boolean);
/** Nests that aren't yours yet. */
export const notMine = (c: StepCtx, ids: number[]) => ids.filter((id) => c.w.nests[id].owner !== c.human);
/** Your energy, and what a power needs when you're short. */
export const energyFor = (name: string, cost: number) => (c: StepCtx) => {
  const e = c.w.factions[c.human].energy;
  return `Energy: <b>${Math.floor(e)}</b>${e < cost ? ` (${name} needs ${cost})` : ''}`;
};
/** The energy status for a group power cast on your whole army (#469: it's priced by the dots). */
export const armyEnergyFor = (name: string, power: GroupPower) => (c: StepCtx) => {
  const army: number[] = [];
  for (let i = 0; i < c.w.n; i++) if (c.w.owner[i] === c.human && inArmy(c.w, i)) army.push(i);
  return energyFor(name, Math.ceil(slotsCost(c.w, c.human, power, army)))(c);
};
/** Some of your dots are fortified right now. */
export function fortified(c: StepCtx): boolean {
  for (let i = 0; i < c.w.n; i++) if (c.w.alive[i] && c.w.owner[i] === c.human && c.w.fortify[i] > c.w.tick) return true;
  return false;
}
/** Seconds of Lockdown left on a nest (from you). */
export const lockedLeft = (c: StepCtx, id: number) => {
  const n = c.w.nests[id];
  return n.lockedBy === c.human ? Math.max(0, n.lockedUntil - c.w.tick) / TICK_HZ : 0;
};
/** Domination: the nests left to take (anything not yours but a home). */
export const toTake = (c: StepCtx) => c.w.nests.filter((n) => n.owner !== c.human && !n.capital).map((n) => n.id);
/** The waiting line once dots are on their way: what the lesson waits for. */
export const onTheWay = (what: string): Hint => {
  const t = `⏳ Your dots are on their way. The lesson goes on when they ${what}.`;
  return { desktop: t, mobile: t };
};
export const same = (t: string): Hint => ({ desktop: t, mobile: t });
/**
 * Nests to take: waiting starts once dots head for any of them, and until
 * every one has dots on the way the coach says what's left (`rest`).
 */
export const waitTake = (ids: (c: StepCtx) => number[], what: string, rest = 'Now send some to the other glowing nest too.'): Step['wait'] => {
  const heading = (c: StepCtx) => {
    const left = notMine(c, ids(c));
    return { left, to: headingTo(c, left.map((id) => nestSpot(c, id))) };
  };
  return {
    when: (c) => heading(c).to.some(Boolean),
    text: (c) => (heading(c).to.every(Boolean) ? onTheWay(what) : same(`⏳ Good, dots on their way. ${rest}`)),
  };
};

const scratch: number[] = [];
/** Your dots within reach of a nest, against what feeding it needs (#115). */
export function feedStatus(c: StepCtx, id: number): string | null {
  const n = c.w.nests[id];
  if (n.owner !== c.human || n.level >= 2) return null;
  // The sim's own grid, as the upgrade order counts them: no scan of every dot each frame.
  queryRadius(c.w, n.x, n.y, UPGRADE_PICK_RADIUS, scratch);
  let near = 0;
  for (const i of scratch) if (c.w.owner[i] === c.human && inArmy(c.w, i)) near++;
  const need = Math.max(0, feedNeed(n));
  if (n.feedIncoming > 0) return null;
  return near < need
    ? `Dots near your nest: <b>${near}</b>, it needs ${need}: bring more`
    : `Dots near your nest: <b>${near}</b>, it needs ${need}: enough, upgrade now`;
}

// ---- demos -------------------------------------------------------------------

/** Box-select the main group of the player's dots (the ones near their middle). */
export function selectArmy(c: StepCtx, max = 260): DemoAction[] {
  const { w, human } = c;
  let cx = 0, cy = 0, n = 0;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== human || w.state[i] === UNIT_FEEDING) continue;
    cx += w.x[i];
    cy += w.y[i];
    n++;
  }
  if (!n) return [];
  cx /= n;
  cy /= n;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== human || w.state[i] === UNIT_FEEDING) continue;
    if ((w.x[i] - cx) ** 2 + (w.y[i] - cy) ** 2 > max * max) continue;
    x0 = Math.min(x0, w.x[i]);
    y0 = Math.min(y0, w.y[i]);
    x1 = Math.max(x1, w.x[i]);
    y1 = Math.max(y1, w.y[i]);
  }
  return [{ t: 'drag', from: [x0 - 24, y0 - 24], to: [x1 + 24, y1 + 24] }];
}

export const at = (c: StepCtx, id: number): [number, number] => [c.w.nests[id].x, c.w.nests[id].y];
/** Select the army and send it at the first nest in `ids` the player doesn't hold. */
export const sendTo = (ids: (c: StepCtx) => number[]) => (c: StepCtx): DemoAction[] => {
  const id = ids(c).find((i) => c.w.nests[i].owner !== c.human);
  return id === undefined ? [] : [...selectArmy(c), { t: 'tap', at: at(c, id), order: true }];
};

/** Seconds from the Nova step starting to its swarm appearing at the map edge. */
export const SWARM_LEAD = 3;

/** Is an enemy inside the Nova that the player's dots near `home` would cast? */
export function inNovaReach(c: StepCtx, home: { x: number; y: number }, wild: boolean): boolean {
  const { w, human } = c;
  let cx = 0, cy = 0, n = 0;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] !== human || w.state[i] === UNIT_FEEDING) continue;
    if ((w.x[i] - home.x) ** 2 + (w.y[i] - home.y) ** 2 > 300 * 300) continue;
    cx += w.x[i];
    cy += w.y[i];
    n++;
  }
  return n >= 4 && inNova(w, human, cx / n, cy / n, n, 1, wild);
}

/** A countdown, then "wait for it", then "now": Nova only hits around your dots. */
export function swarmStatus(c: StepCtx): string | null {
  const ev = c.w.events;
  if (!ev) return null;
  let wild = 0;
  for (let i = 0; i < c.w.n; i++) if (c.w.alive[i] && c.w.wild[i] === WILD_SWARM) wild++;
  if (wild > 0) {
    return inNovaReach(c, c.w.nests[0], true)
      ? '<b>It’s on your dots: Nova now!</b>'
      : 'Here it comes. <b>Wait until it reaches your dots</b>: Nova only hits around them.';
  }
  const secs = Math.max(0, Math.ceil((ev.nextSwarm - c.w.tick) / TICK_HZ));
  return secs > 600 ? null : `Wild swarm in ${secs} s…`;
}
