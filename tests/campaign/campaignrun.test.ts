// The pure helpers the campaign/run split exposes (#350).
import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/sim/rng';
import { TIER_WEIGHT } from '../../src/campaign/rewards';
import { DOMAIN_WEIGHT, STRONGHOLD_WEIGHT, type Warlord } from '../../src/campaign/warlords';
import { MAP_H, MAP_W } from '../../src/campaign/run/types';
import { bfs, crosses, crossesAny, entryLinks, forwardLinks, inside, link, scatter, walk } from '../../src/campaign/run/graph';
import { offerWeight } from '../../src/campaign/run/warlords';

const p = (x: number, y: number) => ({ x, y });

describe('campaign run graph (#350)', () => {
  it('scatter gives the same points for the same seed, all inside the region', () => {
    const lobes: [number, number, number][] = [[0.05, 2, 1]];
    const a = scatter(new Rng(7), 24, lobes);
    const b = scatter(new Rng(7), 24, lobes);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
    expect(a.length).toBeLessThanOrEqual(24);
    for (const q of a) expect(inside(q.x, q.y, lobes)).toBe(true);
    expect(inside(MAP_W / 2, MAP_H / 2, lobes)).toBe(true);
    expect(inside(0, 0, lobes)).toBe(false);
  });

  it('link drops a link with a point inside its circle (Gabriel graph)', () => {
    // (5, 1) sits inside the circle on (0,0)-(10,0).
    expect(link([p(0, 0), p(10, 0), p(5, 1)])).toEqual([[2], [2], [0, 1]]);
    // Far enough off, it doesn't block.
    expect(link([p(0, 0), p(10, 0), p(5, 20)])).toEqual([[1, 2], [0, 2], [0, 1]]);
  });

  it('crosses: segments that cross, but not ones sharing an end', () => {
    expect(crosses(p(0, 0), p(10, 10), p(0, 10), p(10, 0))).toBe(true);
    expect(crosses(p(0, 0), p(10, 10), p(0, 0), p(10, 0))).toBe(false);
    expect(crosses(p(0, 0), p(10, 0), p(0, 5), p(10, 5))).toBe(false);
    const pts = [p(0, 0), p(10, 10), p(0, 10), p(10, 0)];
    expect(crossesAny(pts, [[1], [0], [], []], 2, 3)).toBe(true);
    expect(crossesAny(pts, [[3], [], [], [0]], 0, 1)).toBe(false);
  });

  it('bfs: hops, and the first route found in link order; `until` stops it early', () => {
    // A diamond: 0 reaches 3 by 2 or by 1, and 2 comes first in 0's links.
    const links = [[2, 1], [0, 3], [0, 3], [1, 2, 4], [3], []];
    const all = bfs(links, 0, () => true);
    expect(all.dist).toEqual([0, 1, 1, 2, 3, -1]);
    expect(all.via).toEqual([0, 0, 0, 2, 3, -1]);
    expect(bfs(links, 0, (_, b) => b !== 2).via).toEqual([0, 0, -1, 1, 3, -1]);
    const early = bfs(links, 0, () => true, 3);
    expect(early.via.slice(0, 4)).toEqual([0, 0, 0, 2]);
    expect(early.dist[4]).toBe(-1);
    expect(bfs(links, 0, () => true, 0).dist).toEqual([0, -1, -1, -1, -1, -1]);
  });

  it('walk reaches every node the step rule allows', () => {
    const links = [[1], [0, 2], [1], []];
    expect(walk(links, 0, () => true)).toEqual([true, true, true, false]);
    expect(walk(links, 0, (a, b) => !(a === 1 && b === 2))).toEqual([true, true, false, false]);
    expect(walk(links, 3, () => true)).toEqual([false, false, false, true]);
  });

  it('forwardLinks gives every node a link ahead, to the nearest', () => {
    const pts = [p(0, 0), p(10, 0), p(20, 0)];
    const links: number[][] = [[], [], []];
    expect(forwardLinks(pts, links, 2)).toBe(2);
    expect(links).toEqual([[1], [0, 2], [1]]);
    expect(forwardLinks(pts, links, 2)).toBe(0);
  });

  it('entryLinks gives an unreachable node a way in; ties go to the lower index', () => {
    const pts = [p(0, 0), p(10, 0), p(20, 0)];
    expect(entryLinks(pts, [[1], [0, 2], [1]], 2, 0, false)).toBe(-1);
    // Node 1 is as far from 0 as from 2: it's joined to 0.
    const links = [[2], [], [0]];
    expect(entryLinks(pts, links, 2, 0, false)).toBe(-1);
    expect(links).toEqual([[2, 1], [0], [0]]);
  });
});

describe('campaign run warlords (#350)', () => {
  it('offerWeight: plain off a domain, richer in one, richest at its stronghold', () => {
    const lord = { stronghold: 3 } as Warlord;
    expect(offerWeight(1, undefined)).toBe(TIER_WEIGHT);
    expect(offerWeight(1, lord)).toBe(DOMAIN_WEIGHT);
    expect(offerWeight(3, lord)).toBe(STRONGHOLD_WEIGHT);
  });
});
