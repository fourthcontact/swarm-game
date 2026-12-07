import { describe, expect, it } from 'vitest';
import { pingAllowed, PingMarks } from '../../src/game/view/pings';
import { PINCH_PAN, pinchPans } from '../../src/input/controller';
import { clientToWorld, livingPlayers, nextPlayer, Watch, watchPoint } from '../../src/game/view/watch';
import { Camera } from '../../src/render/camera';
import { Rings } from '../../src/render/particles';
import type { Renderer } from '../../src/render/renderer';
import { applyCommand } from '../../src/sim/commands';
import { Kind } from '../../src/sim/constants';
import { emoteKind, PING_KINDS } from '../../src/sim/pings';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, nest } from '../helpers';

/** Factions 0..3 in play; 0 and 1 allied. */
function four(): World {
  const w = arena(2, 2000, 2000);
  for (const f of [2, 3]) {
    w.factions[f].active = true;
    w.setTeam(f, f);
  }
  w.setTeam(1, 0);
  return w;
}

function camera(): Camera {
  const c = new Camera();
  c.setView(800, 600);
  c.setMap(2000, 2000, null);
  c.focus(1000, 1000, 1);
  return c;
}

describe('following a player while watching (#406)', () => {
  it('steps through the players still in, both ways, wrapping round', () => {
    const w = four();
    w.factions[0].eliminated = true;
    expect(livingPlayers(w)).toEqual([1, 2, 3]);
    expect(nextPlayer(w, -1, 1)).toBe(1);
    expect(nextPlayer(w, 1, 1)).toBe(2);
    expect(nextPlayer(w, 3, 1)).toBe(1);
    expect(nextPlayer(w, 1, -1)).toBe(3);
    // from a player who is out: the next one in seat order
    expect(nextPlayer(w, 0, 1)).toBe(1);
    expect(nextPlayer(w, 0, -1)).toBe(3);
    for (const f of [1, 2, 3]) w.factions[f].eliminated = true;
    expect(nextPlayer(w, 1, 1)).toBe(-1);
  });

  it("looks at the middle of a player's army, else their nests", () => {
    const w = four();
    const out: [number, number] = [0, 0];
    expect(watchPoint(w, 2, out)).toBe(false);
    nest(w, 2, 400, 400);
    nest(w, 2, 600, 400);
    expect(watchPoint(w, 2, out)).toBe(true);
    expect(out).toEqual([500, 400]);
    spawnUnit(w, 2, Kind.Dot, 1000, 1200, 1000, 1200, 4);
    spawnUnit(w, 2, Kind.Dot, 1100, 1200, 1100, 1200, 4);
    watchPoint(w, 2, out);
    expect(out).toEqual([1050, 1200]);
  });

  it('the camera eases toward them, lets go when you pan, and moves on when they go out', () => {
    const w = four();
    for (const [f, x] of [[1, 300], [2, 1700]] as const) spawnUnit(w, f, Kind.Dot, x, 1000, x, 1000, 4);
    const cam = camera();
    const watch = new Watch(cam);
    watch.follow(1);
    for (let k = 0; k < 240; k++) watch.update(w, 1 / 60);
    const m = cam.middle([0, 0]);
    expect(m[0]).toBeCloseTo(300, 0);
    expect(watch.faction).toBe(1);
    // its player goes out: on to the next
    w.factions[1].eliminated = true;
    watch.update(w, 1 / 60);
    expect(watch.faction).toBe(2);
    // a pinch's drift keeps it, a pan of your own lets go
    cam.pan(5, 0, false);
    watch.update(w, 1 / 60);
    expect(watch.faction).toBe(2);
    cam.pan(40, 0);
    watch.update(w, 1 / 60);
    expect(watch.faction).toBe(-1);
  });

  it("the camera's middle is the point focus put there", () => {
    const cam = camera();
    cam.setInsets(60, 120);
    cam.focus(700, 900);
    const m = cam.middle([0, 0]);
    expect(m[0]).toBeCloseTo(700);
    expect(m[1]).toBeCloseTo(900);
  });
});

describe('emotes on screen (#406)', () => {
  function marks(w: World) {
    return new PingMarks(camera(), { dpr: 1, shape: () => {} } as unknown as Renderer, new Rings());
  }

  it('everyone hears an emote, an enemy too; a flag only reaches its team', () => {
    const w = four();
    const ally = marks(w), enemy = marks(w);
    ally.update(w, 1);
    enemy.update(w, 2);
    applyCommand(w, { t: 'ping', p: 0, k: emoteKind('cheer'), x: 900, y: 900, nest: -1, unit: 0 });
    applyCommand(w, { t: 'ping', p: 0, k: PING_KINDS.indexOf('help'), x: 900, y: 900, nest: -1, unit: 0 });
    expect(ally.update(w, 1)).toEqual([emoteKind('cheer'), PING_KINDS.indexOf('help')]);
    expect(enemy.update(w, 2)).toEqual([emoteKind('cheer')]);
  });

  it("mute hides others' emotes, not your own, nor flags", () => {
    const w = four();
    const m = marks(w);
    m.muted = true;
    m.update(w, 1);
    applyCommand(w, { t: 'ping', p: 0, k: emoteKind('jeer'), x: 900, y: 900, nest: -1, unit: 0 });
    applyCommand(w, { t: 'ping', p: 0, k: 0, x: 900, y: 900, nest: -1, unit: 0 });
    applyCommand(w, { t: 'ping', p: 1, k: emoteKind('wow'), x: 900, y: 900, nest: -1, unit: 0 });
    expect(m.update(w, 1)).toEqual([0, emoteKind('wow')]);
    m.muted = false;
    m.draw(w, 0);
    m.update(w, 1);
    m.draw(w, 0);
    expect(m.spots.map((s) => s.k)).toEqual([emoteKind('jeer'), 0, emoteKind('wow')]);
  });
});

describe('who may ping, and what stops a follow (#406 review)', () => {
  it('a player watching may ping, even from a seat a bot held when they went out', () => {
    expect(pingAllowed(0, false, false, false, false)).toBe(true);
    expect(pingAllowed(0, true, false, false, false)).toBe(true);
    expect(pingAllowed(0, true, false, true, false)).toBe(true);
    // playing with a bot in the seat, rejoining, the match over, or no seat: no
    expect(pingAllowed(0, false, false, true, false)).toBe(false);
    expect(pingAllowed(0, true, true, false, false)).toBe(false);
    expect(pingAllowed(0, true, false, false, true)).toBe(false);
    expect(pingAllowed(-1, true, false, false, false)).toBe(false);
  });

  it("a pinch's small drift keeps a follow; a two-finger pan stops it", () => {
    expect(pinchPans(PINCH_PAN, 1)).toBe(false);
    expect(pinchPans(PINCH_PAN + 1, 1)).toBe(true);
    expect(pinchPans(PINCH_PAN + 1, 2)).toBe(false);
  });
});

describe('an emote lands where you put it (#453)', () => {
  it('a tap on its button picks it, a second tap or Esc puts it down', () => {
    const watch = new Watch(camera());
    watch.arm(emoteKind('cheer'));
    expect(watch.armed).toBe(emoteKind('cheer'));
    watch.arm(emoteKind('jeer'));
    expect(watch.armed).toBe(emoteKind('jeer'));
    watch.arm(emoteKind('jeer'));
    expect(watch.armed).toBe(-1);
    watch.arm(emoteKind('wow'));
    expect(watch.disarm()).toBe(true);
    expect(watch.disarm()).toBe(false);
  });

  it('the next tap on the map drops it there, once; with none picked a tap inspects', () => {
    const watch = new Watch(camera());
    const sent: [number, number, number][] = [];
    const send = (x: number, y: number, k: number) => void sent.push([x, y, k]);
    expect(watch.dropAt(100, 200, send)).toBe(false);
    watch.arm(emoteKind('laugh'));
    expect(watch.dropAt(1900, 40, send)).toBe(true);
    expect(watch.dropAt(500, 500, send)).toBe(false);
    expect(sent).toEqual([[1900, 40, emoteKind('laugh')]]);
  });

  it('a drag lands at the map point under the pointer, even near the edge the camera cannot centre', () => {
    const c = camera();
    const rect = { left: 20, top: 10 };
    // the canvas's top-left corner, and its middle, at 2 device px per CSS px
    expect(clientToWorld(c, rect, 2, 20, 10)).toEqual(c.toWorld(0, 0));
    const mid = clientToWorld(c, rect, 2, 20 + 200, 10 + 150);
    expect(mid[0]).toBeCloseTo(c.toWorld(400, 300)[0]);
    expect(mid[1]).toBeCloseTo(c.toWorld(400, 300)[1]);
  });
});
