import { describe, expect, it } from 'vitest';
import { HoverTag, LINGER, SWITCH_AFTER, ownerNear, type OwnerHit } from '../../src/game/view/ownerHover';
import { Kind } from '../../src/sim/constants';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, nest } from '../helpers';

const unit = (w: World, owner: number, x: number, y: number) => spawnUnit(w, owner, Kind.Dot, x, y, x, y, 4);

/** Three factions: you (0), and 1 and 2. */
function world(): World {
  const w = arena(3, 2000, 2000);
  w.factions[2].active = true;
  w.setTeam(2, 2);
  return w;
}

describe('names on hover: what is under the cursor (#410)', () => {
  it('picks a nest under the cursor first, sized to the nest', () => {
    const w = world();
    const n = nest(w, 1, 500, 500);
    unit(w, 2, 505, 500);
    expect(ownerNear(w, 500, 500, 40, 0)).toEqual({ f: 1, x: 500, y: 500, r: n.r });
  });

  it('picks the owner with the most dots in reach, tagged over their middle, sized to their spread', () => {
    const w = world();
    unit(w, 1, 100, 100);
    unit(w, 1, 120, 100);
    unit(w, 2, 105, 102);
    expect(ownerNear(w, 108, 100, 40, 0)).toEqual({ f: 1, x: 110, y: 100, r: 10 });
  });

  it('breaks a tie by the nearer dot', () => {
    const w = world();
    unit(w, 1, 130, 100);
    unit(w, 2, 104, 100);
    expect(ownerNear(w, 100, 100, 40, 0)?.f).toBe(2);
  });

  it('skips your own, and finds nothing out of reach', () => {
    const w = world();
    nest(w, 0, 500, 500);
    unit(w, 0, 100, 100);
    unit(w, 1, 300, 300);
    expect(ownerNear(w, 500, 500, 40, 0)).toBeNull();
    expect(ownerNear(w, 100, 100, 40, 0)).toBeNull();
    // watching (no seat): everyone counts
    expect(ownerNear(w, 100, 100, 40, -1)?.f).toBe(0);
  });
});

describe('names on hover: a calm tag (#410)', () => {
  const hit = (f: number, x = 0, y = 0): OwnerHit => ({ f, x, y, r: 5 });
  const frames = (t: HoverTag, h: OwnerHit | null, secs: number) => {
    for (let s = 0; s < secs; s += 1 / 60) t.step(h, 1 / 60);
  };

  it('shows the first owner at once, and fades in', () => {
    const t = new HoverTag();
    t.step(hit(1, 50, 20), 1 / 60);
    expect([t.f, t.x, t.y]).toEqual([1, 50, 20]);
    expect(t.alpha).toBeGreaterThan(0);
    frames(t, hit(1, 50, 20), 0.3);
    expect(t.alpha).toBe(1);
  });

  it('glides after its group instead of jumping', () => {
    const t = new HoverTag();
    t.step(hit(1, 0, 0), 1 / 60);
    t.step(hit(1, 100, 0), 1 / 60);
    expect(t.x).toBeGreaterThan(0);
    expect(t.x).toBeLessThan(30);
    frames(t, hit(1, 100, 0), 1);
    expect(t.x).toBeCloseTo(100, 0);
  });

  it('waits before moving to a new owner, so a mixed crowd does not flicker', () => {
    const t = new HoverTag();
    frames(t, hit(1), 0.3);
    // the cursor wobbles between two crowds faster than the debounce
    for (let k = 0; k < 10; k++) {
      frames(t, hit(2, 200), SWITCH_AFTER / 2);
      frames(t, hit(1), SWITCH_AFTER / 2);
    }
    expect(t.f).toBe(1);
    expect(t.alpha).toBe(1);
    // held on the other crowd: it moves
    frames(t, hit(2, 200), SWITCH_AFTER + 0.05);
    expect([t.f, t.x]).toEqual([2, 200]);
  });

  it('keeps showing over a crowd of two others flickering, and moves to whoever is on top', () => {
    const t = new HoverTag();
    frames(t, hit(1), 0.3);
    // owner 1 has left reach; 2 and 3 swap places every few frames
    for (let k = 0; k < 6; k++) {
      t.step(hit(2, 50), 1 / 60);
      t.step(hit(3, 80), 1 / 60);
    }
    expect(t.alpha).toBe(1);
    frames(t, hit(2, 50), SWITCH_AFTER);
    expect(t.f).toBe(2);
    expect(t.alpha).toBe(1);
  });

  it('lingers a moment off target, then fades out', () => {
    const t = new HoverTag();
    frames(t, hit(1), 0.3);
    frames(t, null, LINGER / 2);
    expect(t.alpha).toBe(1);
    frames(t, null, LINGER);
    expect(t.alpha).toBeLessThan(1);
    frames(t, null, 1);
    expect([t.f, t.alpha]).toEqual([-1, 0]);
    // back on in the meantime: no flicker
    const u = new HoverTag();
    frames(u, hit(1), 0.3);
    frames(u, null, LINGER / 2);
    frames(u, hit(1), 0.1);
    expect(u.alpha).toBe(1);
  });
});
