import { describe, expect, it } from 'vitest';
import { NestType } from '../../src/sim/constants';
import type { MapSpec, NestSpec } from '../../src/sim/mapgen';
import { emptyTerrain } from '../../src/sim/terrain/spec';
import { loopScore } from '../../scripts/maps/loopscore';

// The loop score (#482) on hand-built open maps, where walking is a straight line.
const W = 2000, H = 2000, C = 1000;
const at = (r: number, a: number, player = -1): NestSpec => ({ x: C + r * Math.cos(a), y: C + r * Math.sin(a), type: NestType.Hive, level: 1, player, garrison: player < 0 ? 5 : 0 });
const map = (nests: NestSpec[]): MapSpec => ({ width: W, height: H, nests, terrain: emptyTerrain(), events: [], layout: 'classic', aspect: 1, density: 0.5, form: 'classic' }) as unknown as MapSpec;
const ring = (n: number) => Array.from({ length: n }, (_, i) => at(800, (i * 2 * Math.PI) / n, i));

describe('loop score (#482)', () => {
  it('counts a nest halfway between ring neighbours as a ring contest', () => {
    const s = loopScore(map([...ring(8), ...Array.from({ length: 8 }, (_, i) => at(780, ((i + 0.5) * 2 * Math.PI) / 8))]));
    expect(s).toMatchObject({ contested: 8, ring: 8, neutral: 8, inner: 0 });
    expect(s.neighbours).toEqual(Array(8).fill(2));
  });

  it('counts a nest near the middle as contested across the map, and nearer the middle than any start', () => {
    const s = loopScore(map([...ring(8), at(10, 0.3)]));
    expect(s.contested).toBe(1);
    expect(s.ring).toBe(0);
    expect(s.inner).toBe(1);
  });

  it('leaves a nest by one start uncontested', () => {
    expect(loopScore(map([...ring(8), at(700, 0)])).contested).toBe(0);
  });
});
