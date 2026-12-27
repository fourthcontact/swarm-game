// Energy use of one seat, for pace-probe.ts (#456): how often it sits at full energy, what it
// spends on powers and walls, and how many crystals it holds. Call `tick` once after every step.
import { ENERGY, TERRAIN, TICK_HZ, WALLS } from '../../src/sim/constants';
import { paceOf } from '../../src/sim/playtest';
import type { World } from '../../src/sim/world';

/** A drop in energy this big in one tick is a power or a retype (the cheapest costs 10); walls take far less a tick. */
const CAST = 5;

export interface EnergyUse {
  /** seconds in the match, at full energy, and holding 2+ crystals; and at full energy while holding 2+ */
  secs: number; full: number; two: number; twoFull: number;
  /** energy spent on powers and retypes, on walls, and how many casts */
  powers: number; walls: number; casts: number;
  /** crystals held, summed over the seconds */
  held: number;
}

export class EnergyMeter {
  readonly use: EnergyUse = { secs: 0, full: 0, two: 0, twoFull: 0, powers: 0, walls: 0, casts: 0, held: 0 };
  private last: number;
  /** hit points of each of the seat's segments a tick ago, by wall id */
  private hp = new Map<number, number[]>();

  /** `gift`: the seat gets the income of this many plain crystals on top, held or not, and counts as holding them. */
  constructor(w: World, private readonly seat: number, private readonly gift = 0) {
    this.last = w.factions[seat].energy;
  }

  tick(w: World): void {
    const f = w.factions[this.seat], u = this.use;
    if (f.eliminated || w.over) return;
    const drop = this.last - f.energy;
    if (drop > CAST) (u.powers += drop), u.casts++;
    const price = WALLS.energy * (paceOf(w)?.wall() ?? 1), now = new Map<number, number[]>();
    for (const L of w.walls ?? []) {
      if (L.p !== this.seat) continue;
      const was = this.hp.get(L.id);
      // From 0 hp a segment is raised, which is free; past that every hp is paid for.
      if (was) L.hp.forEach((h, k) => void (was[k] > 0 && h > was[k] && (u.walls += (h - was[k]) * price)));
      now.set(L.id, L.hp.slice());
    }
    this.hp = now;
    if (this.gift) f.energy = Math.min(ENERGY.max, f.energy + (this.gift * TERRAIN.crystalEnergy * (paceOf(w)?.crystal() ?? 1)) / TICK_HZ);
    this.last = f.energy;
    const held = this.gift + w.crystals.reduce((a, c) => a + (c.holder === this.seat ? 1 : 0), 0), full = f.energy >= ENERGY.max - 1;
    const s = 1 / TICK_HZ;
    u.secs += s;
    u.held += held * s;
    if (full) u.full += s;
    if (held >= 2) (u.two += s), full && (u.twoFull += s);
  }
}

const f = (x: number, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '-');

/** One table line per row of games: totals over all the row's games, so long games weigh more. */
export function energyTable(rows: { row: string; uses: EnergyUse[] }[]): string {
  const out = ['| energy | full % | crystals held | time with 2+ % | full % with 2+ | powers/min | casts/min | walls/min |', `|${'---|'.repeat(8)}`];
  for (const { row, uses } of rows) {
    const sum = (k: keyof EnergyUse) => uses.reduce((a, u) => a + u[k], 0), secs = sum('secs'), min = secs / 60;
    out.push(`| ${[row, f((100 * sum('full')) / secs), f(sum('held') / secs, 1), f((100 * sum('two')) / secs), f((100 * sum('twoFull')) / sum('two')), f(sum('powers') / min, 1), f(sum('casts') / min, 2), f(sum('walls') / min, 1)].join(' | ')} |`);
  }
  return out.join('\n');
}
