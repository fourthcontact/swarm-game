import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Services } from '../../src/game/view';
import { WarpAim, warpState } from '../../src/game/view/warp';
import { RING_PICK, ringPick, warpEnds } from '../../src/game/view/warpArt';
import type { Camera } from '../../src/render/camera';
import { applyCommand, type Command } from '../../src/sim/commands';
import { Kind, TICK_HZ, WARP } from '../../src/sim/constants';
import { dcos, dsin } from '../../src/sim/mathx';
import { POWER_LOCK } from '../../src/sim/mods';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, nest, runTicks } from '../helpers';

/** Faction 0 and its ally 1: nests at x 200 (0), 1400 (1) and 1600 (0). */
function field(): World {
  const w = arena(3, 2400, 800);
  w.setTeam(1, 0);
  w.warpOn = true;
  // one team: no win by elimination while the clock runs
  w.endless = true;
  nest(w, 0, 200, 400, { spawnAcc: -1e9 });
  nest(w, 1, 1400, 400, { spawnAcc: -1e9 });
  nest(w, 0, 1600, 400, { spawnAcc: -1e9 });
  w.factions[0].energy = 100;
  return w;
}

/** A WarpAim on `w` for faction 0, recording orders and sounds. */
function aim(w: World, center: [number, number] | null = null, selected: number[] = []) {
  const orders: Command[] = [];
  const sounds: string[] = [];
  const sfx = new Proxy({}, { get: (_t, k) => () => void sounds.push(String(k)) });
  const s = { renderer: { dpr: 1 }, sfx, toast: () => {} } as unknown as Services;
  const a = new WarpAim(s, { world: w, human: 0, order: (c) => (orders.push(c), true), selectionCenter: () => center, selected: () => selected, idle: false });
  return { a, orders, sounds };
}

describe('Warp aim (#407)', () => {
  // the aim's clicks run in the art, which a Warp match loads on its own
  beforeAll(async () => {
    aim(field());
    await vi.dynamicImportSettled();
    await new Promise((r) => setTimeout(r));
  });

  it('X arms it; a click near a team nest places the entry, the next the exit, and the order goes', () => {
    const w = field();
    const { a, orders } = aim(w);
    a.start();
    expect(a.active).toBe(true);
    expect(a.click(260, 420, 0, 0)).toBe(true);
    expect(a.entry).toEqual({ x: 260, y: 420 });
    // the points clicked go; the sim places the ends
    a.click(1400, 100, 0, 0);
    expect(orders).toEqual([{ t: 'warp', p: 0, x: 260, y: 420, tx: 1400, ty: 100, units: [] }]);
    expect(a.active).toBe(false);
    expect(applyCommand(w, orders[0])).toBeNull();
    // an ally's nest anchors the exit; the point is pulled in to within the hop
    expect(w.gates[0]).toMatchObject({ na: 0, nb: 1, bx: 1400, by: 400 - WARP.hop });
  });

  it('with dots selected, the entry starts at the team nest nearest them', () => {
    const w = field();
    const { a } = aim(w, [1580, 300]);
    a.start();
    expect(a.entry).toEqual({ x: 1580, y: 300 });
    expect(warpEnds(w, 0, a.entry!, { x: 200, y: 400 })![0].nest).toBe(2);
  });

  it('with dots selected round their nest, the entry opens beside the nest, facing the exit, and the dots go in (#452)', () => {
    const w = field();
    const q: number[] = [];
    for (let k = 0; k < 12; k++) q.push(w.uid[spawnUnit(w, 0, Kind.Dot, 1600 + dcos(k) * 30, 400 + dsin(k) * 30, 1600, 400, 20)]);
    // the dots' centre is the nest's
    const { a, orders } = aim(w, [1600, 400], q);
    a.start();
    a.click(220, 400, 0, 0);
    expect(orders[0]).toMatchObject({ units: q });
    expect(applyCommand(w, orders[0])).toBeNull();
    const g = w.gates[0], n = w.nests[2];
    // off the nest's body and the ring with it, on the side facing the exit
    expect(g.na).toBe(2);
    expect(Math.hypot(g.ax - n.x, g.ay - n.y)).toBeGreaterThanOrEqual(n.r + WARP.ring);
    expect(g.ax).toBeLessThan(n.x);
    for (const u of q) expect(w.via[w.uidToSlot.get(u)!]).toBe(g.id);
  });

  it('an exit too close, or on the entry’s nest, buzzes and waits for another click', () => {
    const w = field();
    const { a, orders, sounds } = aim(w);
    a.start();
    a.click(1400, 400, 0, 0);
    a.click(1600, 400, 0, 0); // 200 px away
    a.click(1450, 400, 0, 0); // the same nest
    expect(orders).toHaveLength(0);
    expect(sounds.filter((k) => k === 'fail')).toHaveLength(2);
    expect(a.active).toBe(true);
  });

  it('an order near a ring on screen snaps onto it, zoomed out too (#452)', () => {
    const w = field();
    applyCommand(w, { t: 'warp', p: 0, x: 260, y: 400, tx: 1340, ty: 400, units: [] });
    const g = w.gates[0];
    // zoomed out: one world px is a fifth of a screen px (dpr 1)
    const cam = (z: number) => ({ toScreen: (x: number, y: number) => [x * z, y * z] }) as unknown as Camera;
    const off = (RING_PICK - 2) * 5;
    expect(off).toBeGreaterThan(WARP.ring);
    expect(ringPick(w, cam(0.2), 1, g.bx, g.by - off)).toEqual([g.bx, g.by]);
    // zoomed in, that far is off the ring
    expect(ringPick(w, cam(2), 1, g.bx, g.by - off)).toBeNull();
    // inside the ring always counts
    expect(ringPick(w, cam(2), 1, g.ax + WARP.ring - 1, g.ay)).toEqual([g.ax, g.ay]);
  });

  it('a click on an edge arrow picks its nest', () => {
    const w = field();
    const { a, orders } = aim(w);
    a.start();
    a.click(200, 400, 0, 0);
    a.arrows.push({ nest: 2, sx: 500, sy: 300 });
    a.click(0, 0, 510, 305);
    expect(orders[0]).toMatchObject({ tx: 1600, ty: 400 });
  });

  it("doesn't arm off Large and Giant maps, when locked, short of energy, or while a gate is up or cooling down", () => {
    const w = field();
    const { a } = aim(w);
    w.warpOn = false;
    a.start();
    expect(a.active).toBe(false);
    expect(warpState(w, 0).show).toBe(false);
    w.warpOn = true;
    w.factions[0].mods.lockedPowers = POWER_LOCK.warp;
    a.start();
    expect(a.active).toBe(false);
    w.factions[0].mods.lockedPowers = 0;
    w.factions[0].energy = WARP.cost - 1;
    a.start();
    expect(a.active).toBe(false);
    w.factions[0].energy = 100;
    applyCommand(w, { t: 'warp', p: 0, x: 200, y: 400, tx: 1400, ty: 400, units: [] });
    expect(warpState(w, 0)).toMatchObject({ show: true, open: true, ready: false });
    a.start();
    expect(a.active).toBe(false);
    runTicks(w, WARP.windup + WARP.open + TICK_HZ);
    expect(warpState(w, 0)).toMatchObject({ open: false, ready: false, secs: WARP.cooldown / TICK_HZ - 1 });
  });
});
