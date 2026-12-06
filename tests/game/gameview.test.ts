import { describe, expect, it } from 'vitest';
import { inNova } from '../../src/game/nova';
import { edgeAt, type Edge } from '../../src/game/view/markers';
import { focusMix, inspectAt, kindAt, nestAt, ownUnitsIn, selectionCenter, selectionMix, unitCenter } from '../../src/game/view/selection';
import { Kind } from '../../src/sim/constants';
import { removeUnit, spawnUnit, WILD_SWARM, type World } from '../../src/sim/world';
import { arena, nest } from '../helpers';

/** A unit of `owner` at (x, y); returns its uid. */
function unit(w: World, owner: number, x: number, y: number, kind: number = Kind.Dot): number {
  return w.uid[spawnUnit(w, owner, kind, x, y, x, y, 4)];
}

describe('game view selection helpers (#338)', () => {
  it('counts kinds, skipping units that are gone', () => {
    const w = arena(1, 800, 800);
    const a = unit(w, 0, 100, 100), b = unit(w, 0, 110, 100, Kind.Tank), c = unit(w, 0, 120, 100, Kind.Tank);
    removeUnit(w, w.uidToSlot.get(c)!);
    expect(selectionMix(w, [a, b, c])).toEqual([1, 1, 0, 0]);
  });

  it('explains an enemy group under the cursor first, else the selection', () => {
    const w = arena(1, 800, 800);
    const mine = new Set([unit(w, 0, 100, 100, Kind.Swift)]);
    for (const x of [400, 405, 410]) unit(w, 1, x, 400, Kind.Lancer);
    expect(focusMix(w, 0, mine, [405, 400], 20)).toEqual({ enemy: true, counts: [0, 0, 3, 0] });
    expect(focusMix(w, 0, mine, [700, 700], 20)).toEqual({ enemy: false, counts: [0, 0, 0, 1] });
    expect(focusMix(w, 0, new Set(), null, 20)).toBeNull();
  });

  it('finds the middle of dots, and of dots and nests', () => {
    const w = arena(1, 800, 800);
    const units = [unit(w, 0, 100, 100), unit(w, 0, 200, 300)];
    const out = new Float64Array(2);
    expect(unitCenter(w, units, out)).toBe(2);
    expect([...out]).toEqual([150, 200]);
    expect(unitCenter(w, [], out)).toBe(0);
    const n = nest(w, 0, 450, 500);
    expect(selectionCenter(w, units, [n.id])).toEqual([250, 300]);
    expect(selectionCenter(w, [], [])).toBeNull();
  });

  it('picks nests, own dots and kinds under a point', () => {
    const w = arena(1, 800, 800);
    const near = nest(w, 0, 100, 100), far = nest(w, 1, 160, 100);
    expect(nestAt(w, 125, 100)?.id).toBe(near.id);
    expect(nestAt(w, 150, 100)?.id).toBe(far.id);
    expect(nestAt(w, 400, 400)).toBeNull();
    const mine = unit(w, 0, 300, 300, Kind.Tank);
    unit(w, 1, 302, 300);
    expect(ownUnitsIn(w, 0, () => true)).toEqual([mine]);
    expect(kindAt(w, 0, 301, 300, 10)).toBe(Kind.Tank);
    expect(kindAt(w, 0, 400, 400, 10)).toBe(-1);
  });

  it('tells a spectator whose nest or dots they clicked', () => {
    const w = arena(1, 800, 800);
    const n = nest(w, 1, 100, 100);
    for (const x of [400, 404, 408]) unit(w, 1, x, 400);
    expect(inspectAt(w, 100, 100, 10)).toEqual({ nest: n.id });
    expect(inspectAt(w, 401, 400, 10)).toEqual({ owner: 1, count: 3 });
    expect(inspectAt(w, 700, 700, 10)).toBeNull();
  });
});

describe('edge arrows (#338)', () => {
  const e: Edge = { x: 0, y: 0, dx: 0, dy: 0, rot: 0 };

  it('has none for a point on screen', () => {
    expect(edgeAt(800, 600, 400, 300, e)).toBe(false);
  });

  it('sits inside the edge toward a point off screen, and points at it', () => {
    expect(edgeAt(800, 600, 2000, 300, e)).toBe(true);
    expect(e.x).toBeCloseTo(772);
    expect(e.y).toBeCloseTo(300);
    expect(e.rot).toBeCloseTo(Math.PI / 2);
    expect(edgeAt(800, 600, 400, -500, e)).toBe(true);
    expect(e.y).toBeCloseTo(28);
    expect(e.rot).toBeCloseTo(0);
  });
});

describe('Nova reach (#338)', () => {
  it('hits enemies inside the radius only', () => {
    const w = arena(1, 2000, 2000);
    unit(w, 1, 600, 500);
    // 4 dots: radius 80
    expect(inNova(w, 0, 500, 500, 4, 1, false)).toBe(false);
    unit(w, 1, 570, 500);
    expect(inNova(w, 0, 500, 500, 4, 1, false)).toBe(true);
    // the caster's Nova radius mod widens it
    expect(inNova(w, 0, 450, 500, 4, 2, false)).toBe(true);
  });

  it('counts only the wild swarm when asked', () => {
    const w = arena(1, 2000, 2000);
    unit(w, 1, 520, 500);
    expect(inNova(w, 0, 500, 500, 4, 1, true)).toBe(false);
    const s = w.uidToSlot.get(unit(w, 1, 530, 500))!;
    w.wild[s] = WILD_SWARM;
    expect(inNova(w, 0, 500, 500, 4, 1, true)).toBe(true);
  });
});
