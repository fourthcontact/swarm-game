import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/sim/commands';
import { Kind, NEUTRAL, TICK_HZ } from '../../src/sim/constants';
import { step } from '../../src/sim/step';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena as field, nest } from '../helpers';

const NX = 300, NY = 250, NR = 26;

function arena(withNest: boolean): World {
  const w = field(9, 800, 500);
  // Faction 1 holds a far nest and a far unit, so nobody wins or dominates mid-test.
  if (withNest) site(w, 0, NX, NY);
  site(w, 1, 760, 40);
  spawnUnit(w, 1, Kind.Tank, 780, 480, 780, 480, 4);
  return w;
}

/** A nest that never spawns. */
function site(w: World, owner: number, x: number, y: number) {
  nest(w, owner, x, y, { r: NR, spawnAcc: -1e9 });
}

/** Park 14 Swarmers at the nest point, then march Shields past just outside the ring. */
function passBy(withNest: boolean, passY: number) {
  const w = arena(withNest);
  const uids: number[] = [];
  for (let k = 0; k < 14; k++) uids.push(w.uid[spawnUnit(w, 0, Kind.Dot, NX - 15 + (k % 5) * 7, NY - 10 + Math.floor(k / 5) * 7, NX, NY, 20)]);
  w.grid.build(w);
  applyCommand(w, { t: 'move', p: 0, units: uids, x: NX, y: NY, nest: withNest ? 0 : -1 });
  for (let t = 0; t < 3 * TICK_HZ; t++) step(w, []);
  const foes: number[] = [];
  for (let k = 0; k < 3; k++) foes.push(w.uid[spawnUnit(w, 1, Kind.Tank, 120 - k * 12, passY, 520, passY, 10)]);
  let farthest = 0;
  for (let t = 0; t < 14 * TICK_HZ; t++) {
    step(w, []);
    for (const u of uids) {
      const s = w.uidToSlot.get(u);
      if (s !== undefined) farthest = Math.max(farthest, Math.hypot(w.x[s] - NX, w.y[s] - NY));
    }
  }
  return { w, farthest, foes };
}

describe('holding a nest', () => {
  it('defenders stay in the ring while enemies pass just outside', () => {
    const { farthest } = passBy(true, NY + 50);
    expect(farthest).toBeLessThan(NR + 6);
  });

  it('the same blob in the open field still chases', () => {
    const { farthest } = passBy(false, NY + 50);
    expect(farthest).toBeGreaterThan(NR + 12);
  });

  it('defenders still fight anything that steps into the ring', () => {
    const w = arena(true);
    const uids: number[] = [];
    for (let k = 0; k < 14; k++) uids.push(w.uid[spawnUnit(w, 0, Kind.Dot, NX - 15 + (k % 5) * 7, NY - 10 + Math.floor(k / 5) * 7, NX, NY, 20)]);
    w.grid.build(w);
    applyCommand(w, { t: 'move', p: 0, units: uids, x: NX, y: NY, nest: 0 });
    for (let t = 0; t < 2 * TICK_HZ; t++) step(w, []);
    // A Raider runs across the ring.
    const r = w.uid[spawnUnit(w, 1, Kind.Swift, NX - 120, NY + 20, NX + 300, NY + 20, 10)];
    for (let t = 0; t < 8 * TICK_HZ; t++) step(w, []);
    expect(w.uidToSlot.has(r)).toBe(false);
  });
});

describe('capturing a nest', () => {
  function emptyWorld() {
    // Two live factions so the match does not end immediately.
    const w = field(5, 600, 400);
    spawnUnit(w, 1, Kind.Dot, 580, 380, 580, 380, 4);
    nest(w, NEUTRAL, 300, 200);
    return w;
  }

  it('an uncontested army captures a neutral nest', () => {
    const w = emptyWorld();
    for (let k = 0; k < 12; k++) spawnUnit(w, 0, Kind.Dot, 300 + (k % 4) * 4, 200 + Math.floor(k / 4) * 4, 300, 200, 20);
    for (let t = 0; t < 12 * TICK_HZ && w.nests[0].owner !== 0; t++) step(w, []);
    expect(w.nests[0].owner).toBe(0);
    expect(w.fx.some((f) => f.type === 'capture')).toBe(true);
  });

  it('a garrison blocks capture', () => {
    const w = emptyWorld();
    for (let k = 0; k < 40; k++) spawnUnit(w, NEUTRAL, Kind.Tank, 300, 200, 300, 200, 4);
    spawnUnit(w, 0, Kind.Dot, 300, 200, 300, 200, 4);
    for (let t = 0; t < 60; t++) step(w, []);
    expect(w.nests[0].owner).toBe(NEUTRAL);
  });
});
