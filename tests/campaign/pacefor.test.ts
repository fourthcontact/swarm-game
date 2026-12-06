import { describe, expect, it } from 'vitest';
import { MAP_W, RUN_DIFFICULTY, newRun, paceFor, type RunNode } from '../../src/campaign/run';

// paceFor rebuilt its route from a BFS that could miss the heart, then looped forever (#310).
describe('paceFor', () => {
  const run = newRun('seed-0', 0, 'swarm', 0);
  const node = (id: number, x: number, links: number[]): RunNode => ({ ...run.nodes[0], id, x, y: 300, links });

  it('gives the slowest Bloom when the heart has no links', () => {
    const nodes = run.nodes.map((n) => ({ ...n, links: [] }));
    expect(paceFor(nodes, run.start, run.heart, run.bloom, 1)).toBe(1);
  });

  it('gives the slowest Bloom when the only route to the heart steps backward', () => {
    // start (0) links only to 1, which sits behind it; 1 links on to the heart (2).
    const nodes = [node(0, 500, [1]), node(1, 300, [0, 2]), node(2, 900, [1])];
    expect(paceFor(nodes, 0, 2, run.bloom, 1)).toBe(1);
  });

  it('gives the fastest Bloom when a short route always outruns it', () => {
    const nodes = [node(0, 100, [1]), node(1, 500, [0, 2]), node(2, 900, [1])];
    expect(paceFor(nodes, 0, 2, run.bloom, 1)).toBe(MAP_W / 3);
  });

  it('bisects a real run to the pace newRun stored', () => {
    const step = paceFor(run.nodes, run.start, run.heart, run.bloom, 1 / RUN_DIFFICULTY.standard.pace);
    expect(step).toBeGreaterThan(1);
    expect(step).toBeLessThan(MAP_W / 3);
    expect(step).toBe(run.bloom.step);
  });
});
