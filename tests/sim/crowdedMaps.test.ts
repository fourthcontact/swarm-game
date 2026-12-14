import { describe, expect, it } from 'vitest';
import { generateMap, type MapSpec } from '../../src/sim/mapgen';
import { CROWDED_SECTORS, crowded, crowdedForms } from '../../src/sim/mapgen/crowded';
import { Terrain } from '../../src/sim/terrain';

// Crowded Giant maps (#482): 7+ starts on one circle play as a ring, so these
// maps keep their middle and put part of each sector's nests toward it.

const caps = (m: MapSpec) => m.nests.filter((n) => n.player >= 0);
/** neutral nests nearer the middle than any start, in a straight line */
const inner = (m: MapSpec) => {
  const cx = m.width / 2, cy = m.height / 2, c = caps(m);
  return m.nests.filter((n) => n.player < 0 && Math.hypot(n.x - cx, n.y - cy) < Math.min(...c.map((s) => Math.hypot(s.x - n.x, s.y - n.y)))).length;
};

describe('crowded Giant maps (#482)', () => {
  it('are Giant maps with 7 or more sectors only', () => {
    expect(crowded('giant', CROWDED_SECTORS)).toBe(true);
    expect(crowded('giant', 6)).toBe(false);
    expect(crowded('large', 12)).toBe(false);
  });

  it('drop the ring form, and sea islands only round an open middle', () => {
    expect(crowdedForms(['classic', 'ring', 'river', 'islands'], true)).toEqual(['classic', 'river', 'islands']);
    expect(crowdedForms(['classic', 'ring', 'river', 'islands'], false)).toEqual(['classic', 'river']);
  });

  it('never pick a ring, rim or an open sea in the middle at random', () => {
    for (const players of [7, 12]) {
      for (let s = 0; s < 40; s++) {
        const m = generateMap({ seed: 4820 + s * 17, size: 'giant', players, terrain: 'standard' });
        expect(m.form).not.toBe('ring');
        expect(m.layout).not.toBe('rim');
        // Sea islands keep a centre island, so the middle holds a nest.
        if (m.form === 'islands' && !m.terrain.cave) expect(m.nests.some((n) => n.x === m.width / 2 && n.y === m.height / 2)).toBe(true);
      }
    }
  });

  it('still take a ring or rim when asked for one', () => {
    expect(generateMap({ seed: 7, size: 'giant', players: 12, terrain: 'standard', layout: 'rim', form: 'ring' })).toMatchObject({ layout: 'rim', form: 'ring' });
  });

  it('put more nests toward the middle than the starts do', () => {
    // Before #482 a 12-player Giant map had about 8 nests nearer the middle than any start.
    let sum = 0;
    const N = 24;
    for (let s = 0; s < N; s++) sum += inner(generateMap({ seed: 900 + s * 13, size: 'giant', players: 12, terrain: 'standard', layout: 'classic' }));
    expect(sum / N).toBeGreaterThanOrEqual(12);
  });

  it('keep every nest reachable, with a start for every player', () => {
    for (let s = 0; s < 6; s++) {
      const m = generateMap({ seed: 31 + s, size: 'giant', players: 12, terrain: 'standard' });
      expect(new Terrain(m.terrain, m.width, m.height).connected(m.nests.map((n) => [n.x, n.y]))).toBe(true);
      expect(caps(m)).toHaveLength(12);
    }
  });
});
