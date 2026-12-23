import { describe, expect, it } from 'vitest';
import { Kind, NestType, POWER } from '../../src/sim/constants';
import { step } from '../../src/sim/step';
import { spawnUnit } from '../../src/sim/world';
import { arena, nest } from '../helpers';

// Dots seemed to teleport on their own: Blink moves its whole group, however scattered, but showed only at the middle.
describe('Blink with a scattered group', () => {
  it('shows an effect at each knot of dots, biggest first', () => {
    const w = arena(1, 2000, 1200);
    w.factions[0].energy = 100;
    nest(w, 0, 100, 100, { type: NestType.Swift, spawnAcc: -1e9 }); // a Den unlocks Blink
    const at = (x: number, y: number) => w.uid[spawnUnit(w, 0, Kind.Dot, x, y, x, y, 10)];
    const trio = [at(400, 600), at(408, 600), at(400, 608)];
    const main = Array.from({ length: 10 }, (_, k) => at(1000 + (k % 5) * 8, 600 + Math.floor(k / 5) * 8));
    step(w, [{ t: 'blink', p: 0, units: [...main, ...trio], x: 1800, y: 600 }]);
    const fx = w.fx.filter((f) => f.type === 'blink');
    expect(fx).toHaveLength(2);
    expect(fx[0].x0).toBeCloseTo(1016, 0);
    expect(fx[1].x0).toBeCloseTo(402.7, 0);
    expect(fx[0].r).toBeGreaterThan(fx[1].r);
    for (const f of fx) expect(f.x - f.x0).toBeCloseTo(POWER.blinkRange, 0);
    // every dot has an effect where it stood and where it landed
    for (const u of [...main, ...trio]) {
      const s = w.uidToSlot.get(u)!;
      expect(fx.some((f) => Math.hypot(w.x[s] - f.x, w.y[s] - f.y) <= f.r)).toBe(true);
    }
  });

  it('keeps one effect for one tight group', () => {
    const w = arena(1, 2000, 1200);
    w.factions[0].energy = 100;
    nest(w, 0, 100, 100, { type: NestType.Swift, spawnAcc: -1e9 });
    const units = Array.from({ length: 20 }, (_, k) => w.uid[spawnUnit(w, 0, Kind.Dot, 1000 + (k % 5) * 8, 600 + Math.floor(k / 5) * 8, 1000, 600, 10)]);
    step(w, [{ t: 'blink', p: 0, units, x: 1800, y: 600 }]);
    expect(w.fx.filter((f) => f.type === 'blink')).toHaveLength(1);
  });
});
