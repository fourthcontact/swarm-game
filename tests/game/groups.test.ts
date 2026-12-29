import { afterEach, describe, expect, it, vi } from 'vitest';
import { GLOW_AT, glowAt, glowOf, worstOf } from '../../src/game/groups/glow';
import { GroupMarks, type GroupHost, solidAt, startGroups } from '../../src/game/groups/marks';
import { groupLabels, labelMode, setGroupLabels } from '../../src/game/groups/setting';
import type { GameView } from '../../src/game/view';
import { battleRules } from '../../src/campaign/run/types';
import { ruleset } from '../../src/sim/rules';
import { covers, kindAt, labelAt, placeLabel, shapeOf, type Placed, type Spot } from '../../src/game/groups/layout';
import { GROUP, GroupTracker } from '../../src/game/groups/track';
import { Alerts } from '../../src/game/alerts';
import { Selection } from '../../src/input/selection';
import { Camera } from '../../src/render/camera';
import { DRAW } from '../../src/render/drawSize';
import type { Renderer } from '../../src/render/renderer';
import { applyCommand } from '../../src/sim/commands';
import { Kind, TICK_HZ } from '../../src/sim/constants';
import { step } from '../../src/sim/step';
import { removeUnit, spawnUnit, type World } from '../../src/sim/world';
import { arena, nest } from '../helpers';

// Group labels, steadier rally points and the trouble glow (#456).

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

describe('the labels setting (#456)', () => {
  it('is on for both games until switched off, each on its own', () => {
    expect([groupLabels('rush'), groupLabels('tactical')]).toEqual([true, true]);
    setGroupLabels('tactical', false);
    expect([groupLabels('rush'), groupLabels('tactical')]).toEqual([true, false]);
    setGroupLabels('tactical', true);
  });

  it("follows a campaign run's ruleset in its battles", () => {
    for (const m of ['rush', 'tactical'] as const) expect([labelMode(ruleset(m)), labelMode(battleRules(m))]).toEqual([m, m]);
  });
});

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

  it('counts dots that stand closer as one group only from nearer by, but an army on its way as one', () => {
    const w = arena(1, 2000, 800);
    w.rules = { ...w.rules, small: true };
    const small = (x: number, tx: number) => Array.from({ length: 15 }, (_, k) => spawnUnit(w, 0, Kind.Dot, x + (k % 5) * 3, 300 + Math.floor(k / 5) * 3, tx, 300, 10));
    small(300, 306);
    const b = small(355, 361), t = new GroupTracker();
    expect(settle(t, w)).toHaveLength(2);
    const to = (x: number) => { for (const i of b) (w.x[i] += x - w.ox[i]), (w.ox[i] = x); };
    to(335);
    expect(settle(t, w)).toHaveLength(1);
    // told to be elsewhere, they part early; told to be in the same place, late
    to(365);
    expect(settle(t, w)).toHaveLength(2);
    to(335);
    expect(settle(t, w)).toHaveLength(1);
    for (const i of b) (w.x[i] += 35), (w.ox[i] = 306);
    expect(settle(t, w)).toHaveLength(1);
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
    // told to stand on the nest, as its new dots are
    for (const u of home) (w.ox[w.uidToSlot.get(u)!] = 500), (w.oy[w.uidToSlot.get(u)!] = 300);
    const army = blob(w, 0, 510, 310, 30, Kind.Tank);
    for (const u of army) w.ox[w.uidToSlot.get(u)!] = 1500;
    const got = settle(new GroupTracker(), w);
    expect(got.map((g) => [g.nest, g.uids.length])).toEqual([[-1, 30], [n.id, 12]]);
    expect(new Set(got[1].uids)).toEqual(new Set(home));
  });

  it('keeps dots with places of their own in a nest at home on it, at the smaller scale', () => {
    const w = arena(1, 2000, 800);
    const n = nest(w, 0, 500, 400);
    w.rules = { ...w.rules, small: true };
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2, x = 500 + Math.cos(a) * n.r * 0.6, y = 400 + Math.sin(a) * n.r * 0.6;
      spawnUnit(w, 0, Kind.Dot, x, y, k % 2 ? 500 : x, k % 2 ? 400 : y, 6);
    }
    expect(settle(new GroupTracker(), w).map((g) => [g.counts[0], g.nest])).toEqual([[24, n.id]]);
  });

  it('leaves an army parked beside its nest in one piece, and one sent onto it', () => {
    for (const [off, onto] of [[40, false], [70, false], [0, true]] as const) {
      const w = arena(3, 2400, 1400), n = nest(w, 0, 1200, 700, { spawnAcc: -1e9 });
      nest(w, 1, 2300, 60, { spawnAcc: -1e9 });
      const u = [...blob(w, 0, 800, 700, 60), ...blob(w, 0, 850, 700, 50, Kind.Tank), ...blob(w, 0, 900, 700, 40, Kind.Lancer)];
      applyCommand(w, { t: 'move', p: 0, units: u, x: n.x + off, y: n.y, nest: onto ? n.id : -1 });
      for (let k = 0; k < 25 * TICK_HZ; k++) step(w, []);
      expect(settle(new GroupTracker(), w).map((g) => [g.nest, g.uids.length])).toEqual([[onto ? n.id : -1, 150]]);
    }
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

  it('gives a finger room for the total and each kind on a phone, two labels side by side', () => {
    const s = shapeOf([42, 12, 9, 0], true);
    expect(s.cells.map((c) => c.kind)).toEqual([-1, 0, 1, 2]);
    expect(Math.min(...s.cells.map((c) => c.w))).toBeGreaterThanOrEqual(34);
    expect(s.w * 2).toBeLessThan(375);
  });

  it('steps down past labels in its way, and gives up when there is no room', () => {
    const view = { l: 0, t: 0, r: 400, b: 300 }, s = shapeOf([40, 0, 0, 0], false);
    const hook = (x: number, y: number) => ({ x, y, up: 0, down: 0 });
    // every side taken: 1 is right across them all
    const wall: Placed = { ...at(1, 0, 60), w: 400, h: 80 };
    expect(placeLabel(hook(110, 100), s, view, [], [wall])!.y).toBeGreaterThanOrEqual(140);
    expect(placeLabel(hook(110, 100), s, { ...view, b: 145 }, [], [wall])).toBeNull();
    // clamped into view
    expect(placeLabel(hook(-50, 500), s, view, [], [])).toMatchObject({ x: 0, y: 300 - s.h });
  });

  it('keeps off nests: below, else above, else sideways, holding its side while that is clear', () => {
    const view = { l: 0, t: 0, r: 800, b: 600 }, s = shapeOf([40, 12, 9, 6], false);
    const hook = { x: 400, y: 300, up: 30, down: 30 };
    const below = { x: 400, y: 350, r: 12 }, above = { x: 400, y: 250, r: 12 };
    const side = (nests: Spot[], was = 0) => {
      const p = placeLabel(hook, s, view, nests, [], was)!;
      expect(covers(p.x, p.y, s, nests)).toBe(false);
      return p.side;
    };
    expect(side([])).toBe(0);
    expect(side([below])).toBe(1);
    expect(side([{ ...below, x: 470 }, above])).toBe(2);
    expect(side([{ ...below, x: 330 }, above])).toBe(3);
    // clear below again, but it stays put until its own side is taken
    expect(side([], 1)).toBe(1);
    expect(side([above], 1)).toBe(0);
    // at home, above comes last: the Defend shield is there
    expect(placeLabel({ ...hook, home: true }, s, view, [{ ...below, x: 470 }], [])!.side).toBe(2);
    // nowhere clear of nests: it still shows
    expect(placeLabel(hook, s, view, [{ x: 400, y: 300, r: 200 }], [])!.side).toBe(0);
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

  it('recalls the nests of a control group whose dots have died', () => {
    const w = arena(1, 800, 800), n = nest(w, 0, 200, 200), s = new Selection();
    const [u] = blob(w, 0, 400, 400, 1);
    s.dotsLead = true;
    s.set([u], [n.id], false);
    s.saveGroup(5);
    removeUnit(w, w.uidToSlot.get(u)!);
    expect(s.recallGroup(5, w)).toBe(true);
    s.prune(w, 0);
    expect([[...s.units], [...s.nests]]).toEqual([[], [n.id]]);
  });
});

describe('the trouble glow (#456)', () => {
  it('starts as control falls, grows as it does, and fades with its alert', () => {
    expect(glowOf(1, 1)).toBe(0);
    expect(glowOf(GLOW_AT, 1)).toBe(0);
    expect(glowOf(GLOW_AT - 0.01, 1)).toBeLessThan(0.1);
    expect(glowOf(0.2, 1)).toBeGreaterThan(glowOf(0.9, 1));
    expect(glowOf(0.2, 0.5)).toBeLessThan(glowOf(0.2, 1));
  });

  it('moves to the next nest of a rolling raid once the first has fallen', () => {
    const w = arena(1, 2000, 800), al = new Alerts();
    const a = nest(w, 0, 500, 300), b = nest(w, 0, 650, 300);
    al.update(w, 0);
    const hit = (fn: () => void) => {
      fn();
      w.tick++;
      al.update(w, 0);
    };
    hit(() => (a.control = 0.4));
    expect(worstOf(w, al.list[0], 0, () => true, () => 1)?.nest).toBe(a);
    hit(() => (a.owner = 1));
    hit(() => (b.control = 0.6));
    expect(al.list).toHaveLength(1);
    expect(al.list[0]).toMatchObject({ nest: a.id, lost: true });
    expect(worstOf(w, al.list[0], 0, () => true, () => 1)?.nest).toBe(b);
    // in view it needs no glow
    expect(worstOf(w, al.list[0], 0, (n) => n !== b, () => 1)).toBeNull();
  });

  it('goes to the nest under attack now, not to a worse one left alone', () => {
    const w = arena(1, 2000, 800);
    const a = nest(w, 0, 500, 300, { control: 0.3 }), b = nest(w, 0, 650, 300, { control: 0.5 });
    const life = (quiet: number) => (n: { id: number }) => (n.id === a.id ? quiet : 1);
    expect(worstOf(w, { nests: [a.id, b.id] }, 0, () => true, life(1))?.nest).toBe(a);
    expect(worstOf(w, { nests: [a.id, b.id] }, 0, () => true, life(0))?.nest).toBe(b);
  });

  it('sits on the rim of the free view toward the nest, and not at all for one in view', () => {
    const v = { l: 10, t: 50, r: 410, b: 450 };
    expect(glowAt(v, 200, 200)).toBeNull();
    expect(glowAt(v, 2000, 250)).toEqual({ x: 410, y: 250, side: true });
    expect(glowAt(v, 210, 900)).toEqual({ x: 210, y: 450, side: false });
  });
});

describe('pressing a label (#456)', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Labels over a 1000 x 800 view at 1 px a unit, with one army on the left and one nest of yours under its label's middle. */
  function rig() {
    const made: { className?: string; style: { display?: string } }[] = [];
    const fake = (): object => made[made.push({ style: { setProperty(k: string, v: string) { Object.assign(this, { [k]: v }); } }, classList: { toggle() {}, contains: () => false }, append() {}, prepend() {}, remove() {} } as object as (typeof made)[0]) - 1];
    /** labels showing on the page */
    const drawn = () => made.filter((e) => e.className === 'grp' && e.style.display !== 'none').length;
    vi.stubGlobal('document', { createElement: fake, body: fake() });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const w = arena(1, 1000, 800), selection = new Selection(), sent: [number, number, number][] = [];
    const army = [...blob(w, 0, 400, 300, 20), ...blob(w, 0, 400, 330, 12, Kind.Tank)];
    const camera = new Camera();
    camera.setMap(1000, 800);
    camera.setView(1000, 800);
    camera.focus(500, 400, 1);
    const host = {
      world: w, human: 0, selection, canOrder: true, busy: false, labels: true, picking: false, cursor: null, alerts: null,
      select: (u, add) => selection.set(u, [], add),
      send: (x, y) => void sent.push([selection.units.size, Math.round(x), Math.round(y)]),
    } as GroupHost;
    const m = new GroupMarks(camera, { dpr: 1, beam() {}, shape() {} } as unknown as Renderer, host);
    const root = fake() as HTMLElement;
    let now = 0;
    const frame = () => m.frame(root, (now += 0.1));
    frame();
    w.tick += 40;
    frame();
    w.tick += 6;
    frame();
    /** the label, read back by where presses land */
    let x = 0, y = 0;
    for (let sy = 0; sy < 800 && !y; sy += 4) if (m.press(1, camera.toScreen(400, 0)[0], sy, false)) [x, y] = [camera.toScreen(400, 0)[0], sy + 6];
    m.up(1, -99, -99, false);
    selection.clear();
    return { w, m, host: host as { -readonly [K in keyof GroupHost]: GroupHost[K] }, camera, selection, sent, army, x, y, frame, drawn };
  }
  const wait = () => vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 1000);

  it('clicks to select, and drags to send only once its group is selected', () => {
    const { m, selection, sent, x, y, frame } = rig();
    wait();
    // not selected: the drag is a box's
    expect(m.press(1, x, y, false)).toBe(true);
    expect(m.move(1, x + 2, y, false, 1)).toBe(true);
    expect(m.move(1, x + 200, y - 150, true, 1)).toBe(false);
    expect(m.up(1, x + 200, y - 150, false)).toBe(false);
    expect([selection.units.size, sent.length]).toEqual([0, 0]);
    // a click selects
    m.press(1, x, y, false);
    expect(m.up(1, x, y, false)).toBe(true);
    const n = selection.units.size;
    expect(n).toBeGreaterThan(0);
    frame();
    // and a drag straight after it sends what's selected, though a second click would do nothing
    expect(m.press(1, x, y, false)).toBe(true);
    expect(m.move(1, x + 200, y - 150, true, 1)).toBe(true);
    expect(m.up(1, x + 200, y - 150, false)).toBe(true);
    expect(sent.map((s) => s[0])).toEqual([n]);
    vi.restoreAllMocks();
  });

  it('stays selected as newborns join, but not as a half that holds all of a small kind', () => {
    const { w, m, selection, army, x, y, frame } = rig();
    wait();
    const drags = () => {
      frame();
      m.press(1, x, y, false);
      const held = m.move(1, x + 200, y - 150, true, 1);
      m.up(1, -99, -99, false);
      return held;
    };
    const dots = army.slice(0, 20), tanks = army.slice(20);
    // 20 of 28 Swarmers
    blob(w, 0, 400, 300, 8);
    w.tick += 6;
    frame();
    selection.set(dots, [], false);
    expect(drags()).toBe(true);
    // all but one of the Shields gone: a half with it is still a half
    for (const u of tanks.slice(1)) removeUnit(w, w.uidToSlot.get(u)!);
    w.tick += 6;
    frame();
    selection.set([...dots.slice(0, 14), tanks[0]], [], false);
    expect(drags()).toBe(false);
    selection.set([tanks[0]], [], false);
    expect(drags()).toBe(true);
    vi.restoreAllMocks();
  });

  it('does not count a half-selected group as selected: its drag is a box, and a click takes it all', () => {
    const { m, selection, sent, army, x, y, frame } = rig();
    wait();
    selection.set(army.filter((_, i) => i % 2 === 0), [], false);
    frame();
    m.press(1, x, y, false);
    expect(m.move(1, x + 200, y - 150, true, 1)).toBe(false);
    expect(sent).toEqual([]);
    selection.set(army, [], false);
    frame();
    m.press(1, x, y, false);
    expect(m.move(1, x + 200, y - 150, true, 1)).toBe(true);
    vi.restoreAllMocks();
  });

  it('takes one kind under a finger, and lets go once a drag has sent it', () => {
    const { w, m, selection, sent, x, y, frame } = rig();
    wait();
    // the desktop label the rig draws: its last cell is the rarest kind, 20 px in from the right
    let right = x;
    while (m.press(1, right + 1, y, true)) right++;
    m.up(1, -99, -99, false);
    selection.clear();
    m.press(1, right - 20, y, true);
    m.up(1, right - 20, y, false);
    const kinds = new Set([...selection.units].map((u) => w.kind[w.uidToSlot.get(u)!]));
    expect(kinds.size).toBe(1);
    const n = selection.units.size;
    frame();
    m.press(1, right - 20, y, true);
    m.move(1, x + 200, y - 150, true, 1);
    m.up(1, x + 200, y - 150, false);
    expect(sent.map((s) => s[0])).toEqual([n]);
    expect(selection.empty).toBe(true);
    vi.restoreAllMocks();
  });

  it('keeps the front half on a second tap of a finger, and takes all back on a third', () => {
    const { w, m, selection, sent, army, x, y, frame } = rig();
    let t = performance.now();
    const now = vi.spyOn(performance, 'now');
    nest(w, 0, 400, 700);
    const tap = (touch = true) => {
      now.mockReturnValue((t += 1000));
      frame();
      m.press(1, x, y, touch);
      m.up(1, x, y, false);
      return [...selection.units];
    };
    // the rig's press lands on one cell: work from what it takes
    const all = tap(), half = tap();
    expect(all.length).toBeGreaterThan(2);
    expect(half).toHaveLength(Math.ceil(all.length / 2));
    const yOf = (u: number) => w.y[w.uidToSlot.get(u)!];
    const rest = all.filter((u) => !half.includes(u));
    // the nest is below, so the front is above
    expect(Math.max(...half.map(yOf))).toBeLessThanOrEqual(Math.min(...rest.map(yOf)) + 1e-6);
    expect(tap()).toHaveLength(all.length);
    // a drag from the label sends the half
    tap();
    now.mockReturnValue((t += 1000));
    frame();
    m.press(1, x, y, true);
    m.move(1, x + 200, y - 150, true, 1);
    m.up(1, x + 200, y - 150, false);
    expect(sent.map((s) => s[0])).toEqual([half.length]);
    // with more than the cell selected, a tap narrows to it first
    selection.set([...army, 99999], [], false);
    expect(tap()).toHaveLength(all.length);
    // the mouse has Shift+Z
    expect(tap(false)).toHaveLength(all.length);
    vi.restoreAllMocks();
  });

  it('halves on a quick second tap, just beside the label too, and forgets a half once sent', () => {
    const { w, m, selection, army, x, y, frame } = rig();
    let t = performance.now() + 5000;
    const now = vi.spyOn(performance, 'now');
    const tap = (ms: number, py = y) => {
      now.mockReturnValue((t += ms));
      frame();
      const on = m.press(1, x, py, true);
      m.up(1, x, py, false);
      return on ? selection.units.size : -1;
    };
    const all = tap(1000);
    // a bounce does nothing; a natural double tap halves
    expect(tap(50)).toBe(all);
    expect(tap(200)).toBe(Math.ceil(all / 2));
    selection.clear();
    // the slack above the label still finds it once its group is selected
    let top = y;
    now.mockReturnValue((t += 1000));
    frame();
    while (m.press(1, x, top - 1, true)) top--;
    m.letGo();
    expect(tap(1000, top + 2)).toBe(all);
    expect(tap(1000, top + 2)).toBe(Math.ceil(all / 2));
    // sent off, and the rest gone: what was a half is a whole group, and splits again
    const half = [...selection.units];
    m.release();
    for (const u of army) if (!half.includes(u)) removeUnit(w, w.uidToSlot.get(u)!);
    w.tick += 6;
    frame();
    selection.set(half, [], false);
    expect(tap(1000)).toBe(Math.ceil(half.length / 2));
    vi.restoreAllMocks();
  });

  it('leaves a finger on any nest to the nest, with nothing selected too', () => {
    const { w, m, camera, x, y } = rig();
    wait();
    const [wx, wy] = camera.toWorld(x, y);
    nest(w, -1, wx, wy);
    expect(m.press(1, x, y, true)).toBe(false);
    expect(m.press(1, x, y, false)).toBe(true);
    vi.restoreAllMocks();
  });

  it('takes the same dots back up for the second of a double tap, not for a later tap', () => {
    const { m, selection, army, x, y } = rig();
    const t = performance.now() + 5000, now = vi.spyOn(performance, 'now').mockReturnValue(t);
    selection.set(army, [], false);
    m.release(x, y);
    expect(selection.empty).toBe(true);
    now.mockReturnValue(t + 200);
    // a label under the second tap doesn't take it
    expect(m.press(1, x, y, true)).toBe(false);
    expect(m.regrab(x + 60, y)).toBe(false);
    expect(m.regrab(x, y)).toBe(true);
    expect(selection.units.size).toBe(army.length);
    m.release(x, y);
    now.mockReturnValue(t + 1000);
    expect(m.regrab(x, y)).toBe(false);
    expect(selection.empty).toBe(true);
    vi.restoreAllMocks();
  });

  it('hangs by the building of a nest drawn smaller, inside its ground, and still takes the press', () => {
    const { w, m, camera, frame } = rig();
    const n = nest(w, 0, 800, 600, { spawnAcc: -1e9 });
    for (const u of blob(w, 0, 800, 600, 12)) {
      const i = w.uidToSlot.get(u)!;
      w.ox[i] = 800;
      w.oy[i] = 600;
    }
    camera.focus(780, 600, 3);
    /** how far below the nest's middle, in world px, the first press lands on a label */
    const first = () => {
      for (let y = 8; y < 60; y += 0.5) {
        const p = camera.toScreen(n.x, n.y + y);
        if (m.press(1, p[0], p[1], false)) return m.up(1, -99, -99, false), y;
      }
      return 0;
    };
    const settled = () => {
      for (let k = 0; k < 12; k++) (w.tick += 6), frame();
      wait();
      return first();
    };
    const DOT = DRAW.dot, NEST = DRAW.nest;
    try {
      DRAW.dot = 0.38;
      DRAW.nest = 0.55;
      const small = settled();
      DRAW.nest = 1;
      const full = settled();
      expect(small).toBeGreaterThan(n.r * 0.7);
      expect(small).toBeLessThan(n.r);
      expect(full).toBeGreaterThan(n.r * 1.4);
    } finally {
      DRAW.dot = DOT;
      DRAW.nest = NEST;
      vi.restoreAllMocks();
    }
  });

  it('leaves a press inside your own nest to the nest', () => {
    const { w, m, camera, x, y } = rig();
    wait();
    const p = camera.toWorld(x, y);
    expect(m.press(1, x, y, false)).toBe(true);
    nest(w, 0, p[0], p[1], { spawnAcc: -1e9 });
    expect(m.press(1, x, y, false)).toBe(false);
    expect(m.press(1, x, y, true)).toBe(false);
    vi.restoreAllMocks();
  });

  it('takes the labels down once orders are off, as when you resign and watch', () => {
    const { host, frame, drawn } = rig();
    frame();
    expect(drawn()).toBeGreaterThan(0);
    host.canOrder = false;
    frame();
    expect(drawn()).toBe(0);
  });

  it('switches the labels off and on at once, and keeps the rest', () => {
    const { m, host, camera, selection, army, x, y, frame, drawn } = rig();
    wait();
    host.labels = false;
    // before the next frame, too: the pause menu's switch comes between two
    expect(m.press(1, x, y, false)).toBe(false);
    frame();
    expect([drawn(), camera.closest]).toEqual([0, 0]);
    expect(m.press(1, x, y, false)).toBe(false);
    // a finger's order still lets go, and the second tap of a double one takes the dots back up
    selection.set(army, [], false);
    m.release(700, 300);
    expect(selection.empty).toBe(true);
    expect(m.regrab(700, 300)).toBe(true);
    expect(selection.units.size).toBe(army.length);
    host.labels = true;
    frame();
    expect(drawn()).toBeGreaterThan(0);
    expect(m.press(1, x, y, false)).toBe(true);
    vi.restoreAllMocks();
  });

  it('comes with its controls in Rush too, whatever its switch says, but not in the tutorial', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const start = (rules: World['rules'], mission: object | null) => {
      const view = { world: { rules }, mission, human: 0, selection: new Selection(), groups: null, s: { camera: new Camera(), renderer: {} } } as unknown as GameView;
      startGroups(view);
      return [view.selection.dotsLead, !!view.groups];
    };
    setGroupLabels('rush', false);
    expect(start(ruleset('rush'), null)).toEqual([true, true]);
    setGroupLabels('rush', true);
    expect(start(ruleset('tactical'), null)).toEqual([true, true]);
    expect(start(ruleset('tactical'), {})).toEqual([false, false]);
  });

  it('lets clicks through a label that has all but faded', () => {
    const { m, camera, frame } = rig();
    wait();
    const hit = () => {
      for (let sy = 0; sy < 800; sy += 4) if (m.press(1, 500, sy, false)) return true;
      return false;
    };
    const at = (zoom: number) => {
      camera.focus(400, 310, zoom);
      frame();
      return hit();
    };
    expect(at(1.6)).toBe(true);
    expect(at(2)).toBe(false);
    vi.restoreAllMocks();
  });

  it('keeps the labels up closer in while dots are drawn smaller', () => {
    expect(solidAt(2.1, false)).toBe(0);
    DRAW.dot = 0.38;
    try {
      expect([solidAt(5.6, false), solidAt(7, false)]).toEqual([1, 0]);
      // and down again by the widest view of the Close camera
      expect([solidAt(1.45, false), solidAt(1.2, false), solidAt(1.35, true), solidAt(0.9, true)]).toEqual([1, 0, 1, 0]);
    } finally {
      DRAW.dot = 1;
    }
  });

  it('takes the labels down once you zoom far out, where they would cover the map', () => {
    const { camera, frame, drawn } = rig();
    const at = (zoom: number) => {
      camera.fitZoom = camera.zoom = zoom;
      frame();
      return drawn();
    };
    expect(at(1.1)).toBe(1);
    expect(at(0.85)).toBe(0);
    expect(at(1.1)).toBe(1);
    // a phone's stay up from a little higher
    expect([solidAt(0.6, true), solidAt(0.4, true), solidAt(0.6, false)]).toEqual([1, 0, 0]);
  });

  it("shows them in Rush's opening view, on every map but a Giant one", () => {
    // CSS px per world unit as a match opens on 1280 x 800 and on 375 x 812: Small, Medium, Large, Giant
    expect([0.6, 0.75, 0.65, 0.43].map((px) => solidAt(px, false, true))).toEqual([1, 1, 1, 0]);
    expect([0.66, 0.43, 0.43, 0.34].map((px) => solidAt(px, true, true))).toEqual([1, 1, 1, 0]);
  });

  it('lets a phone zoom in until the labels are gone, in a match that has them', () => {
    const { camera } = rig();
    const c = new Camera();
    c.setMap(4000, 2000);
    c.setView(390, 844);
    c.focus(500, 500, 9);
    expect(c.zoom).toBeLessThan(2);
    c.closest = camera.closest;
    c.focus(500, 500, 9);
    expect(c.zoom).toBeCloseTo(2.2);
    // a new match starts without it
    c.setMap(4000, 2000);
    expect(c.closest).toBe(0);
  });
});
