import { describe, expect, it } from 'vitest';
import { TAU, datan2, dcos, dsin } from '../../src/sim/mathx';
import type { Frame } from '../../src/sim/mapgen/frame';
import { arc, clearOfNests, inMap, polarCap, rotate } from '../../src/sim/mapgen/terrain/context';

// The terrain helpers the split (#343) put in their own module, on a round
// 1000 px map with 4 sectors and a nest in each.
const P = 4, sector = TAU / P, base = Math.PI;
const pos = (r: number, a: number): [number, number] => [500 + dcos(a) * r * 400, 500 + dsin(a) * r * 400];
const polarOf = (x: number, y: number): [number, number] => {
  const dx = x - 500, dy = y - 500;
  return [Math.sqrt(dx * dx + dy * dy) / 400, datan2(dy, dx) - base];
};
const nests = Array.from({ length: P }, (_, k) => {
  const [x, y] = pos(0.8, base + k * sector);
  return { x, y, type: 0, player: k } as Frame['nests'][number];
});
const frame = { w: 1000, h: 1000, P, sector, base, pos, polarOf, nests } as Frame;

describe('mapgen terrain helpers (#343)', () => {
  it('rotate copies a polar feature into every sector, a sector apart', () => {
    const caps = rotate(frame, { r1: 0.5, a1: 0, r2: 0.6, a2: 0.1, rad: 12 });
    expect(caps.length).toBe(P);
    for (const c of caps) {
      expect(c.r).toBe(12);
      expect(Math.hypot(c.x1 - 500, c.y1 - 500)).toBeCloseTo(200, 0);
    }
  });

  it('polarCap undoes pos, and keeps a capsule over the sector seam short', () => {
    const [x1, y1] = pos(0.5, base + 0.1), [x2, y2] = pos(0.5, base - 0.1);
    const pc = polarCap(frame, { x1, y1, x2, y2, r: 9 });
    expect(pc.r1).toBeCloseTo(0.5, 3);
    expect(pc.rad).toBe(9);
    expect(Math.abs(pc.a2 - pc.a1)).toBeLessThan(0.3);
    // Round trip through rotate: sector 0's copy is where it started.
    const [c] = rotate(frame, pc);
    expect(c.x1).toBeCloseTo(x1, 0);
    expect(c.y2).toBeCloseTo(y2, 0);
  });

  it('inMap pads the edge; clearOfNests measures from each nest edge', () => {
    expect(inMap(frame, { x1: 10, y1: 500, x2: 10, y2: 500, r: 20 }, 0)).toBe(false);
    expect(inMap(frame, { x1: 10, y1: 500, x2: 10, y2: 500, r: 20 }, 30)).toBe(true);
    const [nx, ny] = [nests[0].x, nests[0].y];
    expect(clearOfNests(frame, { x1: nx, y1: ny, x2: nx, y2: ny, r: 5 }, 0)).toBe(false);
    expect(clearOfNests(frame, { x1: 500, y1: 500, x2: 500, y2: 500, r: 5 }, 30)).toBe(true);
  });

  it('arc splits a span into joined pieces at one radius', () => {
    const parts = arc(0.4, -0.2, 0.4, 10, 3);
    expect(parts.length).toBe(3);
    expect(parts[0].a1).toBe(-0.2);
    expect(parts[2].a2).toBeCloseTo(0.4, 12);
    for (let k = 1; k < 3; k++) expect(parts[k].a1).toBe(parts[k - 1].a2);
    expect(parts.every((p) => p.r1 === 0.4 && p.r2 === 0.4 && p.rad === 10)).toBe(true);
  });
});
