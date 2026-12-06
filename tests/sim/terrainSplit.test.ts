import { describe, expect, it } from 'vitest';
import { segSegDist2 } from '../../src/sim/terrain/geom';
import { nearestFreeTile, rasterCapsule, T_BLOCK, T_RIFT, TILE } from '../../src/sim/terrain/tiles';
import flowSource from '../../src/sim/terrain/flow.ts?raw';
import reachSource from '../../src/sim/terrain/reach.ts?raw';

// The terrain helpers the split (#345) put in their own modules.
describe('terrain helpers (#345)', () => {
  it('segSegDist2 is zero for crossing segments and the gap squared otherwise', () => {
    expect(segSegDist2(0, 0, 10, 10, 0, 10, 10, 0)).toBe(0);
    expect(segSegDist2(0, 0, 10, 0, 0, 3, 10, 3)).toBe(9);
    // End to end along a line: the gap between the near ends.
    expect(segSegDist2(0, 0, 4, 0, 7, 0, 9, 0)).toBe(9);
    // Symmetric in its two segments.
    expect(segSegDist2(7, 0, 9, 0, 0, 0, 4, 0)).toBe(9);
  });

  it('rasterCapsule sets its bit on tiles whose centres it covers, and keeps other bits', () => {
    const cols = 5, rows = 5, flags = new Uint8Array(cols * rows);
    flags[0] = T_RIFT;
    // A circle on the centre of tile (2, 2), reaching its 4 neighbours' centres but not the diagonals.
    const c = 2.5 * TILE;
    rasterCapsule(flags, cols, rows, { x1: c, y1: c, x2: c, y2: c, r: TILE + 1 }, 0, T_BLOCK);
    const set = [...flags.keys()].filter((k) => flags[k] & T_BLOCK);
    expect(set).toEqual([7, 11, 12, 13, 17]);
    expect(flags[0]).toBe(T_RIFT);
    // A margin grows it to the diagonals.
    rasterCapsule(flags, cols, rows, { x1: c, y1: c, x2: c, y2: c, r: TILE + 1 }, TILE, T_BLOCK);
    expect(flags[6] & T_BLOCK).toBe(T_BLOCK);
  });

  it('nearestFreeTile returns a free tile as is, else the closest free one, ties in row order', () => {
    const cols = 5, rows = 5, flags = new Uint8Array(cols * rows).fill(T_BLOCK);
    flags[24] = 0;
    expect(nearestFreeTile(flags, cols, rows, 24)).toBe(24);
    expect(nearestFreeTile(flags, cols, rows, 0)).toBe(24);
    // (1, 2) and (3, 2) are equally near (2, 2): the first in row order wins.
    flags[11] = flags[13] = 0;
    expect(nearestFreeTile(flags, cols, rows, 12)).toBe(11);
    // Nothing free: the tile itself.
    flags.fill(T_BLOCK);
    expect(nearestFreeTile(flags, cols, rows, 12)).toBe(12);
  });

  it('flow.ts and reach.ts import Terrain as a type only, so there is no import cycle at run time', () => {
    for (const src of [flowSource, reachSource]) {
      expect(src).toMatch(/^import type \{ Terrain \} from '\.\/index';$/m);
      expect(src).not.toMatch(/^import \{[^}]*\} from '\.\/index'/m);
    }
  });
});
