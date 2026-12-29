import { describe, expect, it } from 'vitest';
import { ALERT, Alerts } from '../../src/game/alerts';
import { DEFEND, defendOrder, route, strikeOrder, WEAK, weakSpot } from '../../src/game/defend';
import { fixedGate } from '../../src/sim/gates';
import { AlertMarks, WEAK_ID, type AlertHost } from '../../src/game/view/alertMarks';
import { setWeakSpots } from '../../src/game/weakSpots';
import type { AudioEngine } from '../../src/audio/engine';
import { Camera } from '../../src/render/camera';
import { Rings } from '../../src/render/particles';
import type { Renderer } from '../../src/render/renderer';
import { applyCommand, type Command } from '../../src/sim/commands';
import { Kind, NEUTRAL, TICK_HZ, UNIT_STATS } from '../../src/sim/constants';
import { moveOf } from '../../src/sim/playtest';
import '../../src/sim/playtestLoad';
import { ruleset } from '../../src/sim/rules';
import { spawnUnit, type World } from '../../src/sim/world';
import { slideOff } from '../../src/ui/hud/alerts';
import { arena, nest } from '../helpers';

// Alerts, quick defend and weak spots (#523): client only, read from the world.

const field = () => arena(3, 3000, 2000);

/** `n` dots of `p` around (x, y), each at its own order point (idle). */
function dots(w: World, p: number, x: number, y: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const dx = (i % 5) * 6, dy = Math.floor(i / 5) * 6;
    out.push(spawnUnit(w, p, Kind.Dot, x + dx, y + dy, x + dx, y + dy, 0));
  }
  w.grid.build(w);
  return out;
}

/** Step the alert clock to tick t and read it for faction 0. */
function at(w: World, a: Alerts, t: number) {
  w.tick = t;
  return a.update(w, 0);
}

/** Put enemy dots on nest `id` (or drain its control) so it reads as attacked. */
function hit(w: World, id: number, k: number = ALERT.crowd) {
  const n = w.nests[id];
  dots(w, 1, n.x - 10, n.y - 10, k);
  n.contested = true;
}

describe('alerts (#523)', () => {
  it('a stray dot is no attack; a crowd, or falling control, is', () => {
    const w = field();
    const a = new Alerts();
    const n = nest(w, 0, 500, 500);
    at(w, a, 1);
    hit(w, n.id, 1);
    expect(at(w, a, 2)).toEqual([]);
    expect(a.list).toEqual([]);
    dots(w, 1, n.x, n.y, ALERT.crowd - 1);
    const said = at(w, a, 3);
    expect(said.map((x) => x.nest)).toEqual([n.id]);
    // no dots at all, but its control drains (a Spear siege from range)
    const far = nest(w, 0, 2500, 1500);
    at(w, a, 4);
    far.control = 0.8;
    at(w, a, 5);
    expect(a.list.some((x) => x.nests.includes(far.id))).toBe(true);
  });

  it("watches only the viewer's nests, and nobody's for viewer -1", () => {
    const w = field();
    const a = new Alerts();
    const theirs = nest(w, 1, 500, 500);
    at(w, a, 1);
    theirs.control = 0.5;
    dots(w, 0, 490, 490, 5);
    theirs.contested = true;
    expect(at(w, a, 2)).toEqual([]);
    w.tick = 3;
    expect(a.update(w, -1)).toEqual([]);
    expect(a.list).toEqual([]);
  });

  it('merges nests near each other into one alert; a far one gets its own', () => {
    const w = field();
    const a = new Alerts();
    const n1 = nest(w, 0, 500, 500);
    const n2 = nest(w, 0, 500 + ALERT.merge - 20, 500);
    const n3 = nest(w, 0, 2000, 1500);
    at(w, a, 1);
    for (const n of [n1, n2, n3]) hit(w, n.id);
    at(w, a, 2);
    expect(a.list.length).toBe(2);
    expect(a.list.find((x) => x.nests.includes(n1.id))!.nests.sort()).toEqual([n1.id, n2.id]);
    // the worst off nest leads
    n2.control = 0.4;
    at(w, a, 3);
    expect(a.list.find((x) => x.nests.includes(n1.id))!.nest).toBe(n2.id);
  });

  it('a lost nest makes a lost alert, sorted first', () => {
    const w = field();
    const a = new Alerts();
    const n1 = nest(w, 0, 500, 500);
    const n2 = nest(w, 0, 2000, 1500);
    at(w, a, 1);
    hit(w, n1.id);
    at(w, a, 2);
    n2.owner = 1;
    at(w, a, 3);
    expect(a.list[0].nest).toBe(n2.id);
    expect(a.list[0].lost).toBe(true);
    expect(a.list[1].lost).toBe(false);
  });

  it('announces at most one alert per gap, and lets an alert go after its linger, fading', () => {
    const w = field();
    const a = new Alerts();
    const n1 = nest(w, 0, 500, 500);
    const n2 = nest(w, 0, 2000, 1500);
    at(w, a, 1);
    hit(w, n1.id);
    hit(w, n2.id);
    expect(at(w, a, 2).length).toBe(1);
    expect(at(w, a, 3)).toEqual([]);
    const gap = ALERT.gap * TICK_HZ;
    expect(at(w, a, 2 + gap).length).toBe(1);
    expect(a.list.every((x) => x.said >= 0)).toBe(true);
    // the fight ends: the dots leave, the nests are no longer contested
    n1.contested = n2.contested = false;
    const last = a.list[0].last;
    at(w, a, last + 10);
    expect(a.life(a.list[0], w.tick)).toBe(1);
    const end = last + ALERT.linger * TICK_HZ;
    expect(a.life(a.list[0], end - TICK_HZ / 2)).toBeLessThan(1);
    at(w, a, end + 1);
    expect(a.list).toEqual([]);
  });

  it('a fight that pauses and comes back is announced once, until its nest is quiet a while', () => {
    const w = field();
    const a = new Alerts();
    const n = nest(w, 0, 500, 500);
    at(w, a, 1);
    hit(w, n.id);
    expect(at(w, a, 2).length).toBe(1);
    n.contested = false;
    at(w, a, 3);
    // gone after its linger, then attacked again before the quiet is up: a new alert, no sound
    const back = 3 + ALERT.linger * TICK_HZ + 2;
    at(w, a, back);
    expect(a.list).toEqual([]);
    n.contested = true;
    expect(at(w, a, back + 1)).toEqual([]);
    expect(a.list.length).toBe(1);
    // after the quiet, it sounds again
    n.contested = false;
    const later = back + 2 + ALERT.quiet * TICK_HZ;
    at(w, a, later);
    n.contested = true;
    expect(at(w, a, later + 1).length).toBe(1);
  });

  it(`tracks every alert but shows the worst ${ALERT.max}`, () => {
    const w = field();
    const a = new Alerts();
    const ns = Array.from({ length: ALERT.max + 2 }, (_, i) => nest(w, 0, 200 + i * 450, 300 + (i % 2) * 1200));
    at(w, a, 1);
    ns.forEach((n, i) => {
      hit(w, n.id);
      n.control = 1 - 0.1 * i;
    });
    at(w, a, 2);
    expect(a.list.length).toBe(ns.length);
    expect(a.shown.length).toBe(ALERT.max);
    // the most hurt first
    expect(a.shown.map((x) => x.nest)).toEqual(ns.slice(2).map((n) => n.id).reverse());
    // ids stay put from tick to tick: nothing is dropped and raised again
    const ids = a.list.map((x) => x.id).sort();
    at(w, a, 3);
    expect(a.list.map((x) => x.id).sort()).toEqual(ids);
  });
});

describe('quick defend (#523)', () => {
  it('sends the nearest idle dots, as an ordinary move with sorted uids', () => {
    const w = field();
    const n = nest(w, 0, 500, 500);
    const near = dots(w, 0, 800, 500, DEFEND.min);
    dots(w, 0, 1600, 500, 12);
    const cmd = defendOrder(w, 0, n.id, 4)!;
    expect(cmd).toEqual({ t: 'move', p: 0, units: near.map((s) => w.uid[s]).sort((x, y) => x - y), x: n.x, y: n.y, nest: n.id });
    // the sim takes it: the dots head for the nest
    expect(applyCommand(w, cmd as Command)).toBeNull();
    for (const s of near) expect(Math.hypot(w.ox[s] - n.x, w.oy[s] - n.y)).toBeLessThan(n.r * 2);
  });

  it(`sends ${DEFEND.per}× the attackers, at least ${DEFEND.min}: dot by dot, not a whole big group`, () => {
    const w = field();
    const n = nest(w, 0, 500, 500);
    const a = dots(w, 0, 700, 500, 8);
    const b = dots(w, 0, 900, 500, 40);
    // 4 attackers: 6 at 1.5×, but at least 10: group a, then b's 2 nearest
    const cmd = defendOrder(w, 0, n.id, 4)!;
    expect(cmd.units.length).toBe(DEFEND.min);
    for (const s of a) expect(cmd.units).toContain(w.uid[s]);
    // 20 attackers want 30, not all 48
    expect(defendOrder(w, 0, n.id, 20)!.units.length).toBe(30);
  });

  it('counts the dots already on the nest; none when they are enough', () => {
    const w = field();
    const n = nest(w, 0, 500, 500);
    dots(w, 0, n.x, n.y, 6);
    dots(w, 0, 800, 500, 20);
    expect(defendOrder(w, 0, n.id, 4)!.units.length).toBe(DEFEND.min - 6);
    dots(w, 0, n.x, n.y + 12, 6);
    expect(defendOrder(w, 0, n.id, 4)).toBeNull();
  });

  it(`leaves your other nests ${DEFEND.keep} dots, and all of one under attack`, () => {
    const w = field();
    const n = nest(w, 0, 500, 500);
    const other = nest(w, 0, 800, 500);
    dots(w, 0, other.x, other.y, DEFEND.keep + 3);
    expect(defendOrder(w, 0, n.id, 5)!.units.length).toBe(3);
    expect(defendOrder(w, 0, n.id, 5, [other.id])).toBeNull();
  });

  it(`only dots that get there within ${DEFEND.secs} s come: on foot, or through a warp gate`, () => {
    const w = field();
    const n = nest(w, 0, 500, 500);
    const far = dots(w, 0, 2500, 500, 12);
    expect(defendOrder(w, 0, n.id, 4)).toBeNull();
    // a map gate from near the far dots to beside the nest, its end held by p 0
    const g = fixedGate(w, { nest: 0, x: 2450, y: 600 }, { nest: n.id, x: 560, y: 600 });
    g.hold = [0, -1];
    expect(defendOrder(w, 0, n.id, 4)!.units.length).toBe(DEFEND.min);
    expect(route(w, 0, w.x[far[0]], w.y[far[0]], n.x, n.y)).toBeLessThan(400);
  });

  it("leaves dots that are fighting, too far, or not yours; null when none can come", () => {
    const w = field();
    const n = nest(w, 0, 500, 500);
    dots(w, 0, 500 + 40 * DEFEND.secs + 300, 500, 6); // a long walk
    dots(w, 1, 700, 500, 6); // the enemy's
    const fighting = dots(w, 0, 600, 900, 6);
    for (const s of fighting) w.engaged[s] = 1;
    expect(defendOrder(w, 0, n.id, 5)).toBeNull();
    dots(w, 0, 800, 500, 6);
    expect(defendOrder(w, 0, n.id, 5)!.units.length).toBe(6);
    // not your nest
    expect(defendOrder(w, 1, n.id, 5)).toBeNull();
  });

  it('dots on the way somewhere are not idle', () => {
    const w = field();
    const n = nest(w, 0, 500, 500);
    const s = dots(w, 0, 800, 500, 10);
    for (const i of s) w.ox[i] = 2000;
    expect(defendOrder(w, 0, n.id, 3)).toBeNull();
  });

  it('picks the same dots for the same world, whatever else is around', () => {
    const build = () => {
      const w = field();
      const n = nest(w, 0, 500, 500);
      dots(w, 0, 800, 600, 7);
      dots(w, 0, 800, 400, 7);
      return defendOrder(w, 0, n.id, 2);
    };
    expect(build()).toEqual(build());
  });
});

describe('weak spots (#523)', () => {
  it('marks a lightly held enemy nest your idle dots can take now, with the strike', () => {
    const w = field();
    dots(w, 0, 1000, 1000, 20);
    const held = nest(w, 1, 1300, 1000);
    dots(w, 1, held.x, held.y, 12);
    const light = nest(w, 1, 1000, 1300);
    dots(w, 1, light.x, light.y, 2);
    nest(w, 1, 2800, 1000); // empty but too far to get to in time
    nest(w, NEUTRAL, 900, 1100); // wild, not an enemy's
    const s = weakSpot(w, 0)!;
    expect(s.nest).toBe(light.id);
    // 2 defenders want 4, but a strike is at least WEAK.min
    expect(s.order).toMatchObject({ t: 'move', p: 0, nest: light.id });
    expect(s.order.units.length).toBe(WEAK.min);
    expect(strikeOrder(w, 0, light.id)).toEqual(s.order);
    expect(strikeOrder(w, 0, held.id)).toBeNull();
  });

  it(`none with fewer than ${WEAK.min} idle dots in reach, or only well-held nests`, () => {
    const w = field();
    dots(w, 0, 1000, 1000, WEAK.min - 1);
    nest(w, 1, 1000, 1300);
    expect(weakSpot(w, 0)).toBeNull();
    dots(w, 0, 1000 + 40 * WEAK.secs + 600, 1000, 10); // too far
    expect(weakSpot(w, 0)).toBeNull();
    const w2 = field();
    dots(w2, 0, 1000, 1000, 12 * WEAK.ratio - 1); // one short of the strike on 12
    const n = nest(w2, 1, 1000, 1300);
    dots(w2, 1, n.x, n.y, 12);
    expect(weakSpot(w2, 0)).toBeNull();
  });

  it(`a strike leaves your nests ${DEFEND.keep} dots, and one under attack all of them`, () => {
    const w = field();
    const mine = nest(w, 0, 1000, 1000);
    const on = dots(w, 0, mine.x, mine.y, DEFEND.keep + WEAK.min - 1);
    const n = nest(w, 1, 1000, 1300);
    expect(weakSpot(w, 0)).toBeNull();
    dots(w, 0, mine.x, mine.y + 30, 1);
    expect(weakSpot(w, 0)!.nest).toBe(n.id);
    expect(weakSpot(w, 0, [mine.id])).toBeNull();
    expect(on.length).toBeGreaterThan(0);
  });
});

describe('how far dots come from (#456)', () => {
  /** A Tactical field with 20 idle dots of player 0 `secs` of walking from a nest of `owner`'s. */
  function away(pace: boolean, owner: number, secs: number, minute = 0) {
    const w = field();
    w.tick = minute * 60 * TICK_HZ;
    w.rules = { ...ruleset('tactical'), pace };
    const n = nest(w, owner, 300, 1000);
    const x = 300 + secs * UNIT_STATS[Kind.Dot].speed * moveOf(w);
    for (let i = 0; i < 20; i++) spawnUnit(w, 0, Kind.Dot, x, 1000, x, 1000, 0);
    w.grid.build(w);
    return { w, n };
  }
  const defends = (pace: boolean, secs: number, minute = 0) => {
    const { w, n } = away(pace, 0, secs, minute);
    return !!defendOrder(w, 0, n.id, 4);
  };
  const strikes = (pace: boolean, secs: number) => {
    const { w, n } = away(pace, 1, secs);
    expect(!!strikeOrder(w, 0, n.id)).toBe(!!weakSpot(w, 0));
    return !!weakSpot(w, 0);
  };

  it('quick defend reaches 10 s, and 28 s at the slower pace: as far either way', () => {
    expect([9.5, 10.5].map((s) => defends(false, s))).toEqual([true, false]);
    expect([10.5, 27.5, 28.5].map((s) => defends(true, s))).toEqual([true, true, false]);
  });

  it('quick defend comes down to 17 s as the slower pace ends', () => {
    expect([10.5, 27.5].map((s) => defends(true, s, 15))).toEqual([true, true]);
    expect([20.5, 21.5].map((s) => defends(true, s, 17.5))).toEqual([true, false]);
    expect([16.5, 17.5].map((s) => defends(true, s, 20))).toEqual([true, false]);
  });

  it('a strike on a weak spot reaches 10 s at either pace', () => {
    for (const pace of [false, true]) expect([9.5, 10.5].map((s) => strikes(pace, s))).toEqual([true, false]);
  });
});

describe('alerts on screen (#523)', () => {
  function rig(over: Partial<AlertHost> = {}) {
    const w = field();
    const camera = new Camera();
    camera.setView(800, 600);
    camera.setMap(w.width, w.height, null);
    camera.focus(400, 300, 1);
    const sent: Command[] = [];
    const sounds: string[] = [];
    const sfx = { ping: () => sounds.push('ping'), order: () => sounds.push('order') } as unknown as AudioEngine;
    let unfollowed = 0;
    const host: AlertHost = {
      get world() { return w; },
      viewer: 0,
      spectating: false,
      canOrder: true,
      unfollow: () => void unfollowed++,
      order: (c) => (sent.push(c), true),
      ringDur: 0.35,
      ...over,
    };
    const marks = new AlertMarks(camera, { dpr: 1, shape: () => {} } as unknown as Renderer, new Rings(), sfx, host);
    return { w, camera, marks, sent, sounds, unfollowed: () => unfollowed };
  }

  it('puts an off-screen alert at the edge, pointing at it, with the dots quick defend would send', () => {
    const { w, marks, sounds } = rig();
    const n = nest(w, 0, 2500, 300);
    dots(w, 0, 2200, 300, 12);
    w.tick = 1;
    marks.update(0);
    hit(w, n.id);
    w.tick = 2;
    marks.update(1);
    expect(sounds).toEqual(['ping']);
    const [s] = marks.spots;
    expect(s.edge).toBe(true);
    expect(s.x).toBeGreaterThan(700);
    expect(s.rot).toBeCloseTo(Math.PI / 2, 1);
    expect(s.send).toBe(DEFEND.min);
  });

  it("a nest under the HUD's top bar counts as off screen: its marker sits below the bar", () => {
    const { w, camera, marks } = rig();
    camera.inset.top = 80;
    const n = nest(w, 0, 400, 300);
    const p = camera.toScreenInto(n.x, n.y, new Float64Array(2));
    camera.focus(400, 300 + (300 - p[1]) + 290, 1);
    const q = camera.toScreenInto(n.x, n.y, new Float64Array(2));
    expect(q[1]).toBeGreaterThan(0);
    expect(q[1]).toBeLessThan(80);
    w.tick = 1;
    marks.update(0);
    hit(w, n.id);
    w.tick = 2;
    marks.update(1);
    const [s] = marks.spots;
    expect(s.edge).toBe(true);
    expect(s.y).toBeGreaterThanOrEqual(80);
  });

    it('B looks at the alert, again for the next; Shift+B sends the dots', () => {
    const { w, camera, marks, sent, sounds } = rig();
    const n1 = nest(w, 0, 2500, 300);
    const n2 = nest(w, 0, 1500, 1700);
    dots(w, 0, 2200, 300, 12);
    w.tick = 1;
    marks.update(0);
    hit(w, n1.id);
    hit(w, n2.id);
    for (let t = 2; t < 2 + ALERT.gap * TICK_HZ + 2; t++) {
      w.tick = t;
      marks.update(t / TICK_HZ);
    }
    expect(marks.jump()).toBe(true);
    const first = [camera.cx, camera.cy];
    expect(marks.jump()).toBe(true);
    expect([camera.cx, camera.cy]).not.toEqual(first);
    // look at n1, then defend the one in view
    marks.jump(marks.alerts.list.find((a) => a.nest === n1.id)!.id);
    expect(marks.send()).toBe(true);
    expect(sent).toEqual([expect.objectContaining({ t: 'move', p: 0, nest: n1.id })]);
    expect(sounds).toContain('order');
  });

  it('watching: no sound and no quick defend; a jump stops following', () => {
    const r = rig({ spectating: true, canOrder: false });
    const { w, marks, sent, sounds } = r;
    const n = nest(w, 0, 2500, 300);
    dots(w, 0, 2200, 300, 12);
    w.tick = 1;
    marks.update(0);
    hit(w, n.id);
    w.tick = 2;
    marks.update(1);
    expect(sounds).toEqual([]);
    expect(marks.spots[0].send).toBe(0);
    expect(marks.send()).toBe(false);
    expect(sent).toEqual([]);
    expect(marks.jump()).toBe(true);
    expect(r.unfollowed()).toBe(1);
  });

  it('the weak spot shows only with its setting on, even during an alert, and its button strikes it', () => {
    const { w, marks, sent } = rig();
    dots(w, 0, 1000, 1000, 20);
    const light = nest(w, 1, 1000, 1300);
    const mine = nest(w, 0, 2500, 300);
    w.tick = 1;
    setWeakSpots(false);
    marks.update(100);
    expect(marks.weak).toBe(-1);
    hit(w, mine.id);
    w.tick = 2;
    setWeakSpots(true);
    marks.update(102);
    expect(marks.alerts.list.length).toBe(1);
    expect(marks.weak).toBe(light.id);
    const s = marks.spots.find((x) => x.weak)!;
    expect(s).toMatchObject({ id: WEAK_ID, nest: light.id, send: WEAK.min });
    expect(marks.lookWeak()).toBe(true);
    expect(marks.strikeWeak()).toBe(true);
    expect(sent).toEqual([expect.objectContaining({ t: 'move', p: 0, nest: light.id })]);
    expect(marks.weak).toBe(-1);
    setWeakSpots(false);
  });

  it("quick defend's shield doesn't blink: it holds through a short gap, then goes", () => {
    const { w, marks, sent } = rig();
    const n = nest(w, 0, 2500, 300);
    const near = dots(w, 0, 2200, 300, 12);
    w.tick = 1;
    marks.update(0);
    hit(w, n.id);
    w.tick = 2;
    marks.update(1);
    const shield = () => marks.spots.find((x) => !x.weak)?.send ?? 0;
    expect(shield()).toBe(DEFEND.min);
    // the dots get busy for a moment: the shield stays, and a press sends the last order
    for (const s of near) w.engaged[s] = 1;
    marks.update(1.5);
    expect(shield()).toBe(DEFEND.min);
    expect(marks.send()).toBe(true);
    expect(sent).toEqual([expect.objectContaining({ t: 'move', nest: n.id })]);
    for (const s of near) w.engaged[s] = 0;
    marks.update(2);
    expect(shield()).toBe(DEFEND.min);
    // gone for longer than the grace: the shield goes
    for (const s of near) w.engaged[s] = 1;
    marks.update(3);
    expect(shield()).toBe(DEFEND.min);
    marks.update(4.5);
    expect(shield()).toBe(0);
  });

  it("the strike button doesn't blink: it holds through a short gap, then goes, and the mark with it", () => {
    const { w, marks, sent } = rig();
    const army = dots(w, 0, 1000, 1000, 20);
    const light = nest(w, 1, 1000, 1300);
    setWeakSpots(true);
    w.tick = 1;
    marks.update(100);
    expect(marks.weak).toBe(light.id);
    const send = () => marks.spots.find((x) => x.weak)?.send ?? 0;
    expect(send()).toBe(WEAK.min);
    // the dots get busy for a moment: the button stays
    for (const s of army) w.engaged[s] = 1;
    marks.update(101);
    expect(send()).toBe(WEAK.min);
    // pressed then, it sends the last strike
    expect(marks.strikeWeak()).toBe(true);
    expect(sent).toEqual([expect.objectContaining({ t: 'move', nest: light.id })]);
    // a new mark whose strike stays gone: the button goes after the grace, the mark after its hold
    marks.update(130);
    for (const s of army) w.engaged[s] = 0;
    marks.update(131);
    expect(marks.weak).toBe(light.id);
    for (const s of army) w.engaged[s] = 1;
    marks.update(132);
    expect(send()).toBe(WEAK.min);
    marks.update(134);
    expect(send()).toBe(0);
    expect(marks.weak).toBe(light.id);
    marks.update(140);
    expect(marks.weak).toBe(-1);
    setWeakSpots(false);
  });
});

describe('edge markers keep off the HUD cards (#523)', () => {
  const wheel = { l: 600, t: 80, r: 800, b: 260 };
  it('a marker on the right edge slides below a card in the top corner, toward the middle', () => {
    expect(slideOff(760, 120, Math.PI / 2, [wheel], 800, 600)).toEqual([760, 290]);
    expect(slideOff(760, 240, Math.PI / 2, [wheel], 800, 600)).toEqual([760, 290]);
  });
  it('above a card in a bottom corner', () => {
    expect(slideOff(760, 450, Math.PI / 2, [{ l: 600, t: 400, r: 800, b: 560 }], 800, 600)).toEqual([760, 370]);
  });
  it('a marker on the top edge slides sideways; one clear of every card stays', () => {
    expect(slideOff(620, 90, 0, [wheel], 800, 600)).toEqual([570, 90]);
    expect(slideOff(760, 400, Math.PI / 2, [wheel], 800, 600)).toEqual([760, 400]);
  });
});
