import { describe, expect, it } from 'vitest';
import { MAP_W, newRun, paceFor, type RunNode } from '../src/campaign/run';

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

  it('still measures a reachable heart', () => {
    const nodes = [node(0, 100, [1]), node(1, 500, [0, 2]), node(2, 900, [1])];
    const step = paceFor(nodes, 0, 2, run.bloom, 1);
    expect(step).toBeGreaterThanOrEqual(1);
    expect(step).toBeLessThanOrEqual(MAP_W / 3);
  });

  it('leaves generated runs unchanged', () => {
    // Values from before the guard: the fix must not move any real run's pace.
    expect(newRun('seed-0', 0, 'swarm', 0).bloom.step).toBe(58.07875503537555);
    expect(newRun('seed-1', 0, 'swarm', 0).bloom.step).toBe(74.23507696545371);
    expect(newRun('seed-2', 0, 'swarm', 0).bloom.step).toBe(64.64992289245129);
  });
});
