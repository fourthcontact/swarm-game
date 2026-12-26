import { describe, expect, it } from 'vitest';
import { glowAt, glowOf } from '../../src/game/groups/glow';
import { kindAt, labelAt, placeLabel, shapeOf, type Placed } from '../../src/game/groups/layout';
import { GROUP, GroupTracker } from '../../src/game/groups/track';
import { Selection } from '../../src/input/selection';
import { applyCommand } from '../../src/sim/commands';
import { Kind, TICK_HZ } from '../../src/sim/constants';
import { step } from '../../src/sim/step';
import { removeUnit, spawnUnit, type World } from '../../src/sim/world';
import { arena, nest } from '../helpers';

// Group labels, steadier rally points and the trouble glow (?groups, #456).

/** `n` dots of `owner` packed around (x, y), told to stand there; their uids. */
function blob(w: World, owner: number, x: number, y: number, n: number, kind: number = Kind.Dot): number[] {
  return Array.from({ length: n }, (_, k) => {
    const px = x + ((k % 6) - 2.5) * 8, py = y + (Math.floor(k / 6) - 1) * 8;
    return w.uid[spawnUnit(w, owner, kind, px, py, px, py, 4)];
  });
}

function shift(w: World, uids: number[], dx: number): void {
  for (const u of uids) {
    const i = w.uidToSlot.get(u)!;
    w.x[i] += dx;
    w.ox[i] += dx;
  }
}

/** Look, and again once GROUP.wait has passed, so labels that are due show. */
function settle(t: GroupTracker, w: World, p = 0) {
  t.update(w, p);
  w.tick += GROUP.wait * TICK_HZ;
  return t.update(w, p).filter((g) => g.shown);
}

describe('finding groups (#456)', () => {
  it('splits dots by distance and counts each kind', () => {
    const w = arena(1, 2000, 800);
    blob(w, 0, 300, 300, 12);
    blob(w, 0, 320, 340, 6, Kind.Tank);
    blob(w, 0, 900, 300, 14, Kind.Lancer);
    blob(w, 1, 600, 300, 20);
    expect(settle(new GroupTracker(), w).map((g) => g.counts)).toEqual([[12, 6, 0, 0], [0, 0, 14, 0]]);
  });

  it('is not joined by a thin line of dots', () => {
    const w = arena(1, 2000, 800);
    blob(w, 0, 200, 300, 12);
    blob(w, 0, 800, 300, 12);
    for (let x = 250; x < 760; x += 30) spawnUnit(w, 0, Kind.Dot, x, 300, 800, 300, 4);
    expect(settle(new GroupTracker(), w)).toHaveLength(2);
  });

  it('stays one group until its halves are well apart, and joins only when they are close', () => {
    const w = arena(1, 2000, 800), t = new GroupTracker();
    blob(w, 0, 300, 300, 18);
    const b = blob(w, 0, 400, 300, 18);
    // 40 px across each: 60 px from edge to edge
    expect(settle(t, w)).toHaveLength(1);
    shift(w, b, 40); // 100 px: still one
    expect(settle(t, w)).toHaveLength(1);
    shift(w, b, 40); // 140 px: two
    expect(settle(t, w)).toHaveLength(2);
    shift(w, b, -40); // 100 px again: two until they really meet
    expect(settle(t, w)).toHaveLength(2);
  });

  it('keeps its id with the bigger part of a split', () => {
    const w = arena(1, 2000, 800), t = new GroupTracker();
    blob(w, 0, 300, 300, 24);
    const b = blob(w, 0, 340, 300, 12);
    const [one] = settle(t, w);
    shift(w, b, 400);
    const two = settle(t, w);
    expect(two.map((g) => [g.id === one.id, g.uids.length])).toEqual([[true, 24], [false, 12]]);
  });

  it('shows a label only for a size that lasts', () => {
    const w = arena(1, 2000, 800), t = new GroupTracker();
    const u = blob(w, 0, 300, 300, 12);
    expect(t.update(w, 0).some((g) => g.shown)).toBe(false);
    expect(settle(t, w)).toHaveLength(1);
    for (const x of u.slice(0, 4)) removeUnit(w, w.uidToSlot.get(x)!);
    // 8: too few to appear, enough to stay
    expect(settle(t, w)).toHaveLength(1);
    expect(settle(new GroupTracker(), w)).toHaveLength(0);
    for (const x of u.slice(4, 7)) removeUnit(w, w.uidToSlot.get(x)!);
    expect(settle(t, w)).toHaveLength(0);
  });

  it("keeps a nest's own dots apart from an army passing over it", () => {
    const w = arena(1, 2000, 800);
    const n = nest(w, 0, 500, 300, { spawnAcc: -1e9 });
    const home = blob(w, 0, 500, 300, 12);
    const army = blob(w, 0, 510, 310, 30, Kind.Tank);
    for (const u of army) w.ox[w.uidToSlot.get(u)!] = 1500;
    const got = settle(new GroupTracker(), w);
    expect(got.map((g) => [g.nest, g.uids.length])).toEqual([[-1, 30], [n.id, 12]]);
    expect(new Set(got[1].uids)).toEqual(new Set(home));
  });

  it('holds a mixed army together on the march, as one label', () => {
    const w = arena(3, 2400, 800), t = new GroupTracker();
    const u = [...blob(w, 0, 300, 400, 30), ...blob(w, 0, 300, 420, 14, Kind.Tank), ...blob(w, 0, 300, 380, 10, Kind.Lancer), ...blob(w, 0, 320, 400, 6, Kind.Swift)];
    const id = settle(t, w)[0].id;
    applyCommand(w, { t: 'move', p: 0, units: u, x: 1900, y: 400, nest: -1 });
    for (let k = 0; k < 20 * TICK_HZ; k++) {
      step(w, []);
      if (k % 6) continue;
      expect(t.update(w, 0).filter((g) => g.shown).map((g) => g.id)).toEqual([id]);
    }
    expect(t.groups[0].uids.length).toBeGreaterThan(55);
  });
});

describe('labels (#456)', () => {
  const at = (id: number, x: number, y: number, counts = [40, 0, 0, 0]): Placed => ({ ...shapeOf(counts, false), id, x, y });

  it('leads with the total on desktop, for a group of several kinds', () => {
    const s = shapeOf([42, 12, 0, 9], false);
    expect(s.cells.map((c) => [c.kind, c.n])).toEqual([[-1, 63], [0, 42], [1, 12], [3, 9]]);
    expect(kindAt(s, 5)).toBe(-1);
    for (const c of s.cells) expect(kindAt(s, c.x + c.w / 2)).toBe(c.kind);
    // one kind: its only cell is the group
    expect(kindAt(shapeOf([42, 0, 0, 0], false), 20)).toBe(-1);
  });

  it('is narrow enough on a phone for three side by side with three kinds in each', () => {
    const s = shapeOf([42, 12, 9, 0], true);
    expect(s.cells).toHaveLength(3);
    expect(s.w * 3).toBeLessThan(375);
  });

  it('steps down past labels in its way, and gives up when there is no room', () => {
    const view = { l: 0, t: 0, r: 400, b: 300 }, s = shapeOf([40, 0, 0, 0], false);
    const out: Placed[] = [at(1, 100, 100)];
    const p = placeLabel(110, 105, s, view, out)!;
    expect(p[1]).toBeGreaterThanOrEqual(100 + s.h);
    // clamped into view
    expect(placeLabel(-50, 500, s, view, [])).toEqual([0, 300 - s.h]);
    expect(placeLabel(-50, 500, s, view, [at(1, 0, 300 - s.h)])).toBeNull();
  });

  it('is hit inside its box, or near it with slack', () => {
    const l = at(1, 100, 100);
    expect(labelAt([l], 101, 101)).toBe(l);
    expect(labelAt([l], 95, 101)).toBeNull();
    expect(labelAt([l], 95, 101, 8)).toBe(l);
  });
});

describe('selection with groups on (#456)', () => {
  it('drops the nests of a mixed selection when its dots are gone, and leaves nests picked alone', () => {
    const w = arena(1, 800, 800), n = nest(w, 0, 200, 200), s = new Selection();
    const [u] = blob(w, 0, 400, 400, 1);
    s.set([u], [n.id], false);
    removeUnit(w, w.uidToSlot.get(u)!);
    s.prune(w, 0);
    expect([...s.nests]).toEqual([n.id]);
    s.set([u], [n.id], false);
    expect(s.rallies).toBe(true);
    s.dotsLead = true;
    expect(s.rallies).toBe(false);
    s.prune(w, 0);
    expect(s.empty).toBe(true);
    s.set([], [n.id], false);
    expect(s.rallies).toBe(true);
    s.prune(w, 0);
    expect([...s.nests]).toEqual([n.id]);
  });
});

describe('the trouble glow (#456)', () => {
  it('starts as control falls, grows as it does, and fades with its alert', () => {
    expect(glowOf(1, 1)).toBe(0);
    expect(glowOf(0.2, 1)).toBeGreaterThan(glowOf(0.9, 1));
    expect(glowOf(0.9, 1)).toBeGreaterThan(0);
    expect(glowOf(0.2, 0.5)).toBeLessThan(glowOf(0.2, 1));
  });

  it('sits on the rim of the free view toward the nest, and not at all for one in view', () => {
    const v = { l: 10, t: 50, r: 410, b: 450 };
    expect(glowAt(v, 200, 200)).toBeNull();
    expect(glowAt(v, 2000, 250)).toEqual({ x: 410, y: 250, side: true });
    expect(glowAt(v, 210, 900)).toEqual({ x: 210, y: 450, side: false });
  });
});
