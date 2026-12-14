import { describe, expect, it } from 'vitest';
import { ackOf, canAnswer, PingBudget, PingMarks, pingTarget } from '../../src/game/view/pings';
import { heldPick, KEY_HOLD, keyWheelOpens, RIGHT_HOLD, rightHoldOpens, wheelPick, WHEEL_DEAD } from '../../src/input/pingwheel';
import { Camera } from '../../src/render/camera';
import { Rings } from '../../src/render/particles';
import type { Renderer } from '../../src/render/renderer';
import { applyCommand } from '../../src/sim/commands';
import { Kind, NEUTRAL } from '../../src/sim/constants';
import { PING, PING_KINDS, updatePings } from '../../src/sim/pings';
import { spawnUnit, type World } from '../../src/sim/world';
import { WHEEL } from '../../src/ui/common/pingicons';
import { arena, nest } from '../helpers';

const K = (k: (typeof PING_KINDS)[number]) => PING_KINDS.indexOf(k);

/** Factions 0 and 1 allied, 2 the enemy. */
function teams(): World {
  const w = arena(1, 1000, 1000);
  w.factions[2].active = true;
  w.setTeam(1, 0);
  w.setTeam(2, 1);
  return w;
}

describe('the flag wheel (#402)', () => {
  it('a drag inside the dead zone is a plain ping', () => {
    expect(wheelPick(0, 0)).toBe(0);
    expect(wheelPick(WHEEL_DEAD - 1, 0)).toBe(0);
  });

  it('picks clockwise from the top, the way the wheel is drawn', () => {
    const at = (deg: number) => wheelPick(Math.sin((deg * Math.PI) / 180) * 50, -Math.cos((deg * Math.PI) / 180) * 50);
    expect(WHEEL.map((_, i) => at(i * 72))).toEqual([...WHEEL]);
    expect(at(0)).toBe(K('attack'));
    expect(at(30)).toBe(K('attack'));
    expect(at(40)).toBe(K('going'));
    expect(at(350)).toBe(K('attack'));
    // every flag but the plain ping is on the wheel once
    expect([...WHEEL].sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('the wheel on a held V (#402)', () => {
  it('a quick tap stays a plain ping; held a moment, or with the mouse moved, it opens', () => {
    expect(keyWheelOpens(KEY_HOLD - 1, 0, 0)).toBe(false);
    expect(keyWheelOpens(KEY_HOLD - 1, WHEEL_DEAD * 0.4, 0)).toBe(false);
    expect(keyWheelOpens(KEY_HOLD, 0, 0)).toBe(true);
    expect(keyWheelOpens(10, 0, -WHEEL_DEAD)).toBe(true);
  });
});

describe('the wheel held open by a right-click (#402)', () => {
  it('a quick right-click is an order; held still, it opens the wheel; dragged, it stays an order', () => {
    expect(rightHoldOpens(80, false)).toBe(false);
    expect(rightHoldOpens(RIGHT_HOLD, false)).toBe(true);
    expect(rightHoldOpens(RIGHT_HOLD * 3, true)).toBe(false);
  });

  it('a left click on a flag sends it; any other click only closes the wheel', () => {
    expect(heldPick(0, K('danger'))).toBe(K('danger'));
    expect(heldPick(0, 0)).toBe(0); // the middle: a plain ping
    expect(heldPick(0, null)).toBeNull(); // off the wheel
    expect(heldPick(2, K('attack'))).toBeNull(); // a right click on a flag
  });
});

describe('what a ping lands on (#402)', () => {
  it("an enemy's nest: Attack, on the nest", () => {
    const w = teams();
    const n = nest(w, 2, 500, 500);
    expect(pingTarget(w, 0, 505, 500, 20, n)).toMatchObject({ nest: n.id, unit: 0, kind: K('attack') });
  });

  it("your own, an ally's or an empty nest: a plain ping, on the nest", () => {
    const w = teams();
    for (const owner of [0, 1, -1]) {
      const n = nest(w, owner, 100 + w.nests.length * 100, 100);
      expect(pingTarget(w, 0, n.x, n.y, 20, n)).toMatchObject({ nest: n.id, kind: 0 });
    }
  });

  it('enemy dots (wild ones too): Attack, following the nearest', () => {
    const w = teams();
    spawnUnit(w, 2, Kind.Dot, 300, 300, 300, 300, 4);
    const near = spawnUnit(w, NEUTRAL, Kind.Dot, 310, 302, 310, 302, 4);
    expect(pingTarget(w, 0, 312, 300, 20, null)).toMatchObject({ nest: -1, unit: w.uid[near], kind: K('attack') });
  });

  it('allied dots or empty ground: a plain ping on the ground', () => {
    const w = teams();
    spawnUnit(w, 1, Kind.Dot, 300, 300, 300, 300, 4);
    expect(pingTarget(w, 0, 300, 300, 20, null)).toEqual({ x: 300, y: 300, nest: -1, unit: 0, kind: 0 });
    spawnUnit(w, 2, Kind.Dot, 400, 400, 400, 400, 4);
    expect(pingTarget(w, 0, 300, 300, 20, null).unit).toBe(0);
  });
});

describe('pings on screen (#402)', () => {
  function rig() {
    const w = teams();
    const camera = new Camera();
    camera.setView(800, 600);
    camera.setMap(w.width, w.height, null);
    camera.focus(500, 500, 1);
    const shapes: number[] = [];
    const renderer = { dpr: 1, shape: (_o: boolean, x: number) => void shapes.push(x) } as unknown as Renderer;
    const rings = new Rings();
    return { w, camera, rings, shapes, marks: new PingMarks(camera, renderer, rings) };
  }

  it("shows your team's flags only, and announces each once", () => {
    const { w, camera, rings, marks } = rig();
    const enemy = new PingMarks(camera, { dpr: 1, shape: () => {} } as unknown as Renderer, new Rings());
    expect(marks.update(w, 0)).toEqual([]);
    expect(enemy.update(w, 2)).toEqual([]);
    applyCommand(w, { t: 'ping', p: 1, k: K('help'), x: 500, y: 500, nest: -1, unit: 0 });
    applyCommand(w, { t: 'ping', p: 2, k: K('attack'), x: 520, y: 500, nest: -1, unit: 0 });
    expect(marks.update(w, 0)).toEqual([K('help')]);
    expect(rings.list.length).toBeGreaterThan(0);
    expect(marks.update(w, 0)).toEqual([]);
    // the enemy hears its own team's flag, not ours
    expect(enemy.update(w, 2)).toEqual([K('attack')]);
  });

  it("an ally's answer (#403): a pulse and a chirp once, and the badge's tick or cross", () => {
    const { w, rings, marks } = rig();
    marks.update(w, 0);
    applyCommand(w, { t: 'ping', p: 0, k: K('help'), x: 500, y: 500, nest: -1, unit: 0 });
    marks.update(w, 0);
    const id = w.pings[0].id;
    const ringsBefore = rings.list.length;
    applyCommand(w, { t: 'ack', p: 1, id, ok: false });
    marks.update(w, 0);
    expect(marks.answers).toEqual([-1]);
    expect(rings.list.length).toBeGreaterThan(ringsBefore);
    marks.update(w, 0);
    expect(marks.answers).toEqual([]); // once
    // another ally says yes (each player answers once, #439)
    w.factions[3].active = true;
    w.setTeam(3, 0);
    expect(applyCommand(w, { t: 'ack', p: 3, id, ok: true })).toBeNull();
    marks.update(w, 0);
    expect(marks.answers).toEqual([1]);
    marks.draw(w, 0);
    expect(marks.spots[0].ack).toBe(1);
    expect(ackOf({ yes: 0, no: 0 })).toBe(0);
    expect(ackOf({ yes: 0, no: 4 })).toBe(-1);
    expect(ackOf({ yes: 2, no: 4 })).toBe(1); // a single yes wins: help is coming
    // an answer to a teammate's flag shows on its badge, without a pulse or a chirp
    applyCommand(w, { t: 'ping', p: 1, k: K('help'), x: 300, y: 300, nest: -1, unit: 0 });
    marks.update(w, 0);
    const before = rings.list.length;
    applyCommand(w, { t: 'ack', p: 0, id: w.pings[1].id, ok: true });
    marks.update(w, 0);
    expect(marks.answers).toEqual([]);
    expect(rings.list.length).toBe(before);
    marks.draw(w, 0);
    expect(marks.spots[1].ack).toBe(1);
  });

  it("doesn't replay flags already up when it starts (a rejoin)", () => {
    const { w, marks } = rig();
    applyCommand(w, { t: 'ping', p: 1, k: K('help'), x: 500, y: 500, nest: -1, unit: 0 });
    expect(marks.update(w, 0)).toEqual([]);
    applyCommand(w, { t: 'ping', p: 0, k: K('going'), x: 500, y: 500, nest: -1, unit: 0 });
    expect(marks.update(w, 0)).toEqual([K('going')]);
  });

  it('places a flag by its spot, or at the edge while off screen', () => {
    const { w, marks, shapes } = rig();
    marks.update(w, 0);
    applyCommand(w, { t: 'ping', p: 0, k: 0, x: 500, y: 500, nest: -1, unit: 0 });
    applyCommand(w, { t: 'ping', p: 1, k: K('danger'), x: 990, y: 500, nest: -1, unit: 0 });
    marks.update(w, 0);
    marks.draw(w, 0);
    expect(shapes).toEqual([500, 990]);
    const [here, there] = marks.spots;
    expect(here).toMatchObject({ x: 400, y: 300, edge: false, k: 0, p: 0, life: 1 });
    expect(there).toMatchObject({ edge: true, k: K('danger'), p: 1 });
    expect(there.x).toBeGreaterThan(700);
    expect(there.x).toBeLessThanOrEqual(800);
  });
});

describe('answering an ally\'s flag (#439)', () => {
  function rig() {
    const w = teams();
    const camera = new Camera();
    camera.setView(800, 600);
    camera.setMap(w.width, w.height, null);
    camera.focus(500, 500, 1);
    const marks = new PingMarks(camera, { dpr: 1, shape: () => {} } as unknown as Renderer, new Rings());
    marks.update(w, 0, true);
    return { w, marks };
  }
  const spot = (marks: PingMarks, id: number) => marks.spots.find((s) => s.id === id)!;

  it("an ally's flag, once: not your own, a plain ping, an emote or an enemy's", () => {
    const { w } = rig();
    applyCommand(w, { t: 'ping', p: 1, k: K('help'), x: 500, y: 500, nest: -1, unit: 0 });
    applyCommand(w, { t: 'ping', p: 1, k: 0, x: 500, y: 500, nest: -1, unit: 0 });
    applyCommand(w, { t: 'ping', p: 1, k: PING_KINDS.length, x: 500, y: 500, nest: -1, unit: 0 });
    applyCommand(w, { t: 'ping', p: 0, k: K('help'), x: 500, y: 500, nest: -1, unit: 0 });
    w.tick += 1000; // past the ping limit
    applyCommand(w, { t: 'ping', p: 1, k: K('danger'), x: 500, y: 500, nest: -1, unit: 0 });
    const [help, plain, emote, own, danger] = w.pings;
    expect(canAnswer(w, 0, danger)).toBe(false); // a warning asks nothing (#451)
    expect(canAnswer(w, 0, help)).toBe(true);
    expect(canAnswer(w, 0, plain)).toBe(false);
    expect(canAnswer(w, 0, emote)).toBe(false);
    expect(canAnswer(w, 0, own)).toBe(false);
    expect(canAnswer(w, 2, help)).toBe(false);
    expect(canAnswer(w, -1, help)).toBe(false);
    applyCommand(w, { t: 'ack', p: 0, id: help.id, ok: true });
    expect(canAnswer(w, 0, help)).toBe(false);
  });

  it('the badge takes a tap until you answer, and shows your tick at once', () => {
    const { w, marks } = rig();
    applyCommand(w, { t: 'ping', p: 1, k: K('help'), x: 500, y: 500, nest: -1, unit: 0 });
    marks.update(w, 0, true);
    marks.draw(w, 0);
    const id = w.pings[0].id;
    expect(spot(marks, id)).toMatchObject({ can: true, mine: false, ack: 0 });
    // online, the ack lands later: the badge shows it now
    expect(marks.answer(w, 0, id)).toBe(true);
    expect(marks.answer(w, 0, id)).toBe(false);
    marks.draw(w, 0);
    expect(spot(marks, id)).toMatchObject({ can: false, mine: true, ack: 1 });
    applyCommand(w, { t: 'ack', p: 0, id, ok: true });
    marks.update(w, 0, true);
    marks.draw(w, 0);
    expect(spot(marks, id)).toMatchObject({ can: false, mine: true, ack: 1 });
    // gone with the flag
    w.tick = w.pings[0].until;
    updatePings(w);
    marks.update(w, 0, true);
    expect(marks.sent.size).toBe(0);
  });

  it('finds the badge under a click: above its spot on the map, on it at the edge', () => {
    const { w, marks } = rig();
    applyCommand(w, { t: 'ping', p: 1, k: K('help'), x: 500, y: 500, nest: -1, unit: 0 });
    applyCommand(w, { t: 'ping', p: 1, k: K('attack'), x: 990, y: 500, nest: -1, unit: 0 });
    applyCommand(w, { t: 'ping', p: 0, k: K('help'), x: 300, y: 500, nest: -1, unit: 0 });
    marks.update(w, 0, true);
    marks.draw(w, 0);
    const [help, edge, own] = marks.spots;
    expect(help).toMatchObject({ x: 400, y: 300, edge: false });
    // the badge sits above its spot (ui/hud/pings.css): its middle is 24 px up for a 30 px badge
    expect(marks.answerableAt(400, 276, 30, 2)).toBe(help.id);
    expect(marks.answerableAt(400, 300, 30, 2)).toBe(-1); // the spot itself is the map
    expect(marks.answerableAt(400, 310, 30, 10)).toBe(-1); // a finger's slop, not much more
    expect(marks.answerableAt(edge.x, edge.y, 30, 2)).toBe(edge.id);
    expect(marks.answerableAt(own.x, own.y - 24, 30, 2)).toBe(-1); // your own flag
    // the tick in its corner counts too
    expect(marks.answerableAt(400 + 18, 276 - 18, 30, 2)).toBe(help.id);
    expect(marks.answerableAt(400 + 25, 276 - 25, 30, 2)).toBe(-1);
    // the mouse on it lights it, each frame: the map moving under a still mouse too
    marks.pointer = [400, 276, 30];
    marks.draw(w, 0);
    expect(marks.spots[0].over).toBe(true);
    marks.pointer = [400, 400, 30];
    marks.draw(w, 0);
    expect(marks.spots[0].over).toBe(false);
    marks.pointer = [400, 276, 30];
    expect(marks.answer(w, 0, help.id)).toBe(true);
    marks.draw(w, 0);
    expect(marks.spots[0].over).toBe(false);
    expect(marks.answerableAt(400, 276, 30, 2)).toBe(-1);
  });

  it('nothing to tap while watching', () => {
    const { w, marks } = rig();
    applyCommand(w, { t: 'ping', p: 1, k: K('help'), x: 500, y: 500, nest: -1, unit: 0 });
    marks.update(w, 0, false);
    marks.draw(w, 0);
    expect(marks.spots[0].can).toBe(false);
  });
});

describe("the sender's own ping limit (#402)", () => {
  it('matches the sim: a burst, then one per interval, in seconds', () => {
    const b = new PingBudget();
    for (let k = 0; k < PING.burst; k++) expect(b.take(10)).toBe(true);
    expect(b.take(10)).toBe(false);
    expect(b.take(10 + PING.every - 0.01)).toBe(false);
    expect(b.take(10 + PING.every)).toBe(true);
    expect(b.take(10 + PING.every)).toBe(false);
    // a long quiet spell refills the burst, no more
    for (let k = 0; k < PING.burst; k++) expect(b.take(100)).toBe(true);
    expect(b.take(100)).toBe(false);
  });
});
