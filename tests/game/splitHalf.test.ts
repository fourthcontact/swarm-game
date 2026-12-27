import { describe, expect, it } from 'vitest';
import { halfToward, selectionMix } from '../../src/game/view/selection';
import { Kind } from '../../src/sim/constants';
import { removeUnit, spawnUnit, type World } from '../../src/sim/world';
import { arena } from '../helpers';

// Shift+Z (#456): half of the selected dots, toward the cursor.

const uid = (w: World, k: number, x: number, y: number) => w.uid[spawnUnit(w, 0, k, x, y, x, y, 0)];
const block = (w: World, k: number, n: number, x: number, y: number) => Array.from({ length: n }, (_, i) => uid(w, k, x + (i % 10) * 8, y + Math.floor(i / 10) * 8));
const xs = (w: World, us: number[]) => us.map((u) => w.x[w.uidToSlot.get(u)!]);

describe('splitting a selection in half (#456)', () => {
  it('cuts a one-type group straight across, on the side of the point', () => {
    const w = arena(1, 2000, 800), all = block(w, Kind.Dot, 60, 400, 300);
    const right = halfToward(w, all, 1500, 320), left = halfToward(w, all, 100, 320);
    expect([right.length, left.length]).toEqual([30, 30]);
    expect(Math.min(...xs(w, right))).toBeGreaterThan(Math.max(...xs(w, left)));
    // with the point inside the group too: not its core
    const near = halfToward(w, all, 440, 320);
    expect(near.sort()).toEqual(right.sort());
  });

  it('takes half of each type, and an even half in all', () => {
    const w = arena(1, 2000, 800);
    const all = [...block(w, Kind.Dot, 21, 400, 300), ...block(w, Kind.Tank, 9, 400, 340), ...block(w, Kind.Lancer, 1, 400, 380)];
    const half = halfToward(w, all, 1500, 300);
    expect(half).toHaveLength(16);
    expect(selectionMix(w, half)).toEqual([11, 4, 1, 0]);
    // and again, a quarter
    expect(halfToward(w, half, 1500, 300)).toHaveLength(8);
  });

  it('leaves Shields holding a wall out of it, unless they are all there is', () => {
    const w = arena(1, 2000, 800), hold = block(w, Kind.Tank, 10, 700, 300), free = block(w, Kind.Tank, 10, 400, 300);
    for (const u of hold) w.wallHold[w.uidToSlot.get(u)!] = 1;
    const half = halfToward(w, [...hold, ...free], 1500, 300);
    expect(half).toHaveLength(5);
    expect(half.every((u) => free.includes(u))).toBe(true);
    expect(halfToward(w, hold, 1500, 300)).toHaveLength(5);
  });

  it('keeps a lone dot, leaves out the dead, and picks by uid when nothing else decides', () => {
    const w = arena(1, 2000, 800), a = uid(w, Kind.Dot, 400, 300), b = uid(w, Kind.Dot, 400, 300), c = uid(w, Kind.Dot, 900, 300);
    removeUnit(w, w.uidToSlot.get(c)!);
    expect(halfToward(w, [a, b, c], 400, 300)).toEqual([a]);
    expect(halfToward(w, [b], 0, 0)).toEqual([b]);
    expect(halfToward(w, [], 0, 0)).toEqual([]);
  });
});
