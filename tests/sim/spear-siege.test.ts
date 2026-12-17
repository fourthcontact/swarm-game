import { afterEach, describe, expect, it } from 'vitest';
import { DT, Kind, NEUTRAL, SPEAR_SIEGE } from '../../src/sim/constants';
import { siegeDrain, siegeNest } from '../../src/sim/nests';
import { step } from '../../src/sim/step';
import { spawnUnit, type Nest, type World } from '../../src/sim/world';
import { arena, nest } from '../helpers';

// Spear siege (#468): a Spear with no enemy unit to shoot drains an enemy-held
// nest whose ring is in its range, contested or not. Drain only. Each test
// sets the drain it needs, so it holds whatever constants.ts says.

const siege = { ...SPEAR_SIEGE };
afterEach(() => void Object.assign(SPEAR_SIEGE, siege));

/** A 2-faction arena with faction 1's nest at (400, 200) that never spawns. */
function field(o: Partial<Nest> = {}): { w: World; n: Nest } {
  const w = arena(3, 800, 400);
  const n = nest(w, 1, 400, 200, { spawnAcc: -1e9, ...o });
  return { w, n };
}

/** `k` Spears of faction `f` in a column at x, standing still. */
function spears(w: World, k: number, x: number, f = 0): number[] {
  return Array.from({ length: k }, (_, j) => spawnUnit(w, f, Kind.Lancer, x, 170 + j * 7, x, 170 + j * 7, 0));
}

function run(w: World, ticks: number): void {
  for (let t = 0; t < ticks; t++) step(w, []);
}

describe('Spear siege (#468)', () => {
  it('does nothing at a drain of 0', () => {
    SPEAR_SIEGE.drain = 0;
    const { w, n } = field();
    spears(w, 10, 330);
    run(w, 60);
    expect(n.control).toBe(1);
    expect(n.owner).toBe(1);
  });

  it('drains an enemy nest whose ring is in range, per Spear per tick, and holds its recovery', () => {
    SPEAR_SIEGE.drain = 0.01;
    const { w, n } = field();
    spears(w, 10, 330); // 70 from the centre: past the ring (26), within range (52) of it
    run(w, 30);
    expect(n.control).toBeCloseTo(1 - 10 * 30 * siegeDrain(n), 9);
    expect(siegeDrain(n)).toBeCloseTo((0.01 * DT) / 1.0, 12);
  });

  it('leaves a nest out of range alone', () => {
    SPEAR_SIEGE.drain = 0.01;
    const { w, n } = field();
    const [s] = spears(w, 1, 310); // 90 from the centre: 64 from the ring
    expect(siegeNest(w, s)).toBe(-1);
    run(w, 30);
    expect(n.control).toBe(1);
  });

  it('shoots an enemy unit first', () => {
    SPEAR_SIEGE.drain = 0.01;
    const { w, n } = field();
    spears(w, 3, 330);
    spawnUnit(w, 1, Kind.Tank, 360, 180, 360, 180, 0);
    run(w, 30);
    expect(n.control).toBe(1);
  });

  it('drains the nest when its hits land on a unit standing on it, not one beside it', () => {
    SPEAR_SIEGE.drain = 0.01;
    const on = field();
    on.w.hp[spawnUnit(on.w, 1, Kind.Tank, 395, 200, 395, 200, 0)] = 1e9;
    spears(on.w, 3, 345); // the Shield is within range, so they shoot it
    run(on.w, 30);
    expect(on.n.control).toBeLessThan(1);
    const off = field();
    off.w.hp[spawnUnit(off.w, 1, Kind.Tank, 360, 240, 360, 240, 0)] = 1e9; // outside the ring
    spears(off.w, 3, 330);
    run(off.w, 30);
    expect(off.n.control).toBe(1);
  });

  it('drains while the nest is contested, which freezes standing drain', () => {
    SPEAR_SIEGE.drain = 0.01;
    const { w, n } = field({ r: 60 });
    // A screen and a defender on the nest's far side; the Spears, out of the defender's notice, on the near side.
    spawnUnit(w, 0, Kind.Tank, 440, 200, 440, 200, 0);
    spawnUnit(w, 1, Kind.Tank, 450, 200, 450, 200, 0);
    spears(w, 4, 300);
    run(w, 30);
    expect(n.contested).toBe(true);
    expect(n.control).toBeLessThan(1);
  });

  it('knocks the nest to unowned and never captures it', () => {
    SPEAR_SIEGE.drain = 0.5;
    const { w, n } = field({ level: 2 });
    spears(w, 10, 330);
    run(w, 200);
    expect(n.owner).toBe(-1);
    expect(n.controller).toBe(0);
    expect(n.control).toBe(0);
  });

  it('is slower on a higher level, and half on a capital', () => {
    SPEAR_SIEGE.drain = 0.01;
    const a = field().n, b = field({ level: 3 }).n, c = field({ capital: true }).n;
    expect(siegeDrain(b) / siegeDrain(a)).toBeCloseTo(1 / 1.4, 9);
    expect(siegeDrain(c) / siegeDrain(a)).toBeCloseTo(SPEAR_SIEGE.capital, 9);
  });

  it('spares allies, unowned and neutral nests, and garrison Spears never siege', () => {
    SPEAR_SIEGE.drain = 0.01;
    const { w, n } = field();
    w.setTeam(1, 0);
    spears(w, 3, 330);
    const free = nest(w, -1, 400, 330, { spawnAcc: -1e9, control: 0.5, controller: 1 });
    const wild = nest(w, NEUTRAL, 200, 330, { spawnAcc: -1e9 });
    const mine = nest(w, 0, 200, 60, { spawnAcc: -1e9 });
    spawnUnit(w, NEUTRAL, Kind.Lancer, 150, 60, 150, 60, 0);
    spears(w, 2, 330, 0).forEach((s) => ((w.x[s] = 400), (w.y[s] = 290)));
    run(w, 30);
    expect([n.control, wild.control, mine.control]).toEqual([1, 1, 1]);
    // The unowned nest only decays, as any left alone does: its partial control stays faction 1's.
    expect([free.owner, free.controller, free.siegedAt]).toEqual([-1, 1, undefined]);
  });
});
