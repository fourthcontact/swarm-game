// Convert's button and badges (#456): which kind goes in, and which clicks convert, cancel or are swallowed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameView } from '../../src/game/view';
import { applyCommand, type Command } from '../../src/sim/commands';
import { Kind, NestType } from '../../src/sim/constants';
import { convertAt } from '../../src/sim/convert';
import '../../src/sim/playtestLoad';
import { ruleset } from '../../src/sim/rules';
import { supplyCap } from '../../src/sim/nests';
import { spawnUnit, type World } from '../../src/sim/world';
import { ConvertUi } from '../../src/ui/hud/convert';
import { arena, nest, runTicks } from '../helpers';

/** As much of an element as ConvertUi touches: the suite has no DOM. */
class El {
  className = '';
  innerHTML = '';
  title = '';
  dataset: Record<string, string> = {};
  kids: El[] = [];
  on = new Map<string, (e: unknown) => void>();
  private set = new Set<string>();
  classList = { toggle: (c: string, v: boolean) => void (v ? this.set.add(c) : this.set.delete(c)), remove: (c: string) => void this.set.delete(c), contains: (c: string) => this.set.has(c) };
  style: Record<string, unknown> = { display: '', setProperty: (p: string, v: string) => void (this.style[p] = v) };
  addEventListener(t: string, f: (e: unknown) => void) { this.on.set(t, f); }
  append(...k: El[]) { this.kids.push(...k); }
  prepend(...k: El[]) { this.kids.unshift(...k); }
  remove() {}
  blur() {}
  chips: El[] = [];
  querySelectorAll() { return this.chips; }
}

let now = 1000;
beforeEach(() => {
  now = 1000;
  vi.stubGlobal('document', { createElement: () => new El(), body: new El() });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const put = (w: World, k: number, kind: number) => Array.from({ length: k }, (_, i) => w.uid[spawnUnit(w, 0, kind, 420 - (i % 6) * 8, 280 + Math.floor(i / 6) * 8, 420, 300, 60)]);

/** A Forge at (500, 300), a Spire at (500, 500), and 30 Swarmers, 26 Spears and 5 Raiders selected. */
function setup() {
  const w = arena(3, 1000, 600);
  w.rules = { ...ruleset('tactical'), convert: true };
  const forge = nest(w, 0, 500, 300, { type: NestType.Forge, spawnAcc: -1e9 }), spire = nest(w, 0, 500, 500, { type: NestType.Spire, spawnAcc: -1e9 });
  nest(w, 1, 940, 60, { spawnAcc: -1e9 });
  const units = new Set([...put(w, 30, Kind.Dot), ...put(w, 26, Kind.Lancer), ...put(w, 5, Kind.Swift)]);
  const sent: Command[] = [];
  const none = () => {};
  const hud = new El(), bar = new El();
  hud.chips = [0, 1, 2, 3].map((k) => Object.assign(new El(), { dataset: { k: String(k) } }));
  const g = {
    world: w, human: 0, spectating: false, result: null, canOrder: true, aim: null, convert: null as ConvertUi | null,
    selection: { units, nests: new Set() }, warp: { cancel: none, active: false }, walls: { cancel: none, armed: false },
    s: { sfx: { fail: none, click: none, order: none }, camera: { zoom: 1 }, renderer: { dpr: 1 }, rings: { add: none } },
    nestAt: (x: number, y: number) => w.nests.find((n) => Math.hypot(n.x - x, n.y - y) < 32) ?? null,
    convertAt(id: number, u: number[]) {
      const c: Command = { t: 'convert', p: 0, nest: id, units: u };
      sent.push(c);
      return applyCommand(w, c) === null;
    },
  };
  const ui = new ConvertUi(bar as unknown as HTMLElement, hud as unknown as HTMLElement);
  ui.update(g as unknown as GameView);
  const lit = () => hud.chips.findIndex((c) => c.classList.contains('conv-in'));
  const count = (kind: number) => [...units].filter((u) => w.kind[w.uidToSlot.get(u)!] === kind).length;
  return { w, ui, units, forge, spire, sent, lit, count };
}

describe('Convert on screen (#456)', () => {
  it('starts with the commonest kind, lit, and does not change kind by itself after a batch', () => {
    const { ui, spire, forge, w, lit, count } = setup();
    ui.toggle();
    expect(lit()).toBe(Kind.Dot);
    expect(ui.tap(forge.x, forge.y)).toBe(true);
    expect(convertAt(w, forge.id)!.kind).toBe(Kind.Dot);
    // 6 Swarmers are left, and 26 Spears: a Spire still offers Swarmers, though Spears are commoner now
    expect([count(0), ui.armed, lit()]).toEqual([6, true, Kind.Dot]);
    now += 1000;
    ui.tap(spire.x, spire.y);
    expect(convertAt(w, spire.id)!.kind).toBe(Kind.Dot);
    expect([ui.armed, lit()]).toEqual([false, -1]);
  });

  it('a type button while armed picks what goes in and leaves the selection alone; otherwise it is not taken', () => {
    const { ui, units, forge, w, lit } = setup();
    expect(ui.choose(Kind.Lancer)).toBe(false);
    ui.toggle();
    const size = units.size;
    expect(ui.choose(Kind.Lancer)).toBe(true);
    expect([units.size, lit()]).toEqual([size, Kind.Lancer]);
    // none selected: taken, and nothing changes
    expect(ui.choose(Kind.Tank)).toBe(true);
    expect([units.size, lit()]).toEqual([size, Kind.Lancer]);
    ui.tap(forge.x, forge.y);
    expect(convertAt(w, forge.id)!.kind).toBe(Kind.Lancer);
  });

  it('a right click on a nest with a badge converts; elsewhere it lets go and is left to order', () => {
    const { ui, forge, sent } = setup();
    ui.toggle();
    expect(ui.rightClick(forge.x, forge.y)).toBe(true);
    expect(sent).toHaveLength(1);
    now += 1000;
    expect(ui.armed).toBe(true);
    expect(ui.rightClick(100, 100)).toBe(false);
    expect(ui.armed).toBe(false);
  });

  it('swallows the second tap of a double tap, even when the first was the last batch', () => {
    const { ui, forge, spire, sent } = setup();
    nestGone(spire);
    ui.toggle();
    ui.choose(Kind.Swift);
    ui.choose(Kind.Dot);
    ui.tap(forge.x, forge.y);
    expect(ui.armed).toBe(false);
    now += 200;
    expect(ui.tap(forge.x, forge.y)).toBe(true);
    now += 400;
    expect(ui.tap(forge.x, forge.y)).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it('an order somewhere else right after a batch is not taken for a double tap', () => {
    const { ui, forge } = setup();
    ui.toggle();
    expect(ui.rightClick(forge.x, forge.y)).toBe(true);
    now += 200;
    expect(ui.rightClick(100, 100)).toBe(false);
  });

  it('J works straight after a box, before the next refresh', () => {
    const { ui, units } = setup();
    const all = [...units];
    units.clear();
    ui.update((ui as unknown as { game: GameView }).game);
    for (const u of all) units.add(u);
    ui.toggle();
    expect(ui.armed).toBe(true);
  });

  it('the supply count includes dots inside a nest, as production does', () => {
    const { w, ui, forge } = setup();
    ui.toggle();
    ui.tap(forge.x, forge.y);
    const supply = () => GameView.prototype.supply.call({ world: w, human: 0 } as unknown as GameView);
    const before = supply().units;
    runTicks(w, 6 * 30);
    expect(convertAt(w, forge.id)!.inside).toBeGreaterThan(10);
    expect(w.unitCount[0]).toBeLessThan(before - 10);
    // (a Shield is out by now: it freed the supply of the three Swarmers it was)
    expect(supply().units).toBeGreaterThanOrEqual(before - 3);
    expect(supply().cap).toBe(supplyCap(w, 0));
  });
});

/** Taken: no longer one of ours. */
function nestGone(n: { owner: number }): void {
  n.owner = 1;
}
