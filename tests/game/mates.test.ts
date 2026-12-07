import { describe, expect, it } from 'vitest';
import { ALLY_FLASH_SECS, AllyFlash } from '../../src/game/view/allyFlash';
import { homeOf, MateMarks, mateHomes, tagSpot } from '../../src/game/view/mates';
import type { Camera } from '../../src/render/camera';
import type { EdgeMarkers } from '../../src/game/view/markers';
import type { Renderer } from '../../src/render/renderer';
import { arena, nest } from '../helpers';

/** You (0) with 2, against 1. */
function teamWorld() {
  const w = arena(1, 800, 800);
  w.factions[2].active = true;
  w.setTeam(2, 0);
  return w;
}

describe('teammates at the start (#410)', () => {
  it('finds each teammate’s home: their capital, else their first nest', () => {
    const w = teamWorld();
    nest(w, 0, 100, 100, { capital: true });
    nest(w, 2, 300, 100);
    const cap = nest(w, 2, 500, 100, { capital: true });
    nest(w, 1, 700, 700, { capital: true });
    expect(mateHomes(w, 0)).toEqual([{ f: 2, nest: cap.id }]);
    expect(homeOf(w, 2)).toBe(cap);
  });

  it('marks nobody in free-for-all, or when watching', () => {
    const w = arena(1, 800, 800);
    nest(w, 0, 100, 100);
    nest(w, 1, 700, 700);
    expect(mateHomes(w, 0)).toEqual([]);
    expect(mateHomes(teamWorld(), -1)).toEqual([]);
  });

  it('tags only while the beacon shows, and drops a home its owner lost', () => {
    const w = teamWorld();
    nest(w, 0, 100, 100, { capital: true });
    const home = nest(w, 2, 500, 100, { capital: true });
    const m = new MateMarks();
    m.arm(w, 0);
    const spot = () => ({ x: 0, y: 0, tx: 1, ty: 2, place: 'above' as const });
    expect(m.at(w, 0, spot)).toEqual([]);
    expect(m.at(w, 0.5, spot)).toEqual([{ ...spot(), f: 2, level: 0.5 }]);
    home.owner = 1;
    expect(m.at(w, 1, spot)).toEqual([]);
  });

  it('puts the tag below the nest when above would sit under the top bar', () => {
    const w = teamWorld();
    const n = nest(w, 2, 0, 0);
    const markers = { edgeOf: () => null } as unknown as EdgeMarkers;
    const cam = (sy: number, top: number) =>
      ({ zoom: 1, inset: { top }, toScreenInto: (_x: number, _y: number, out: Float64Array) => ((out[0] = 300), (out[1] = sy), out) }) as unknown as Camera;
    const pt = new Float64Array(2);
    // no inset: room above at y 200
    expect(tagSpot(cam(200, 0), markers, 1, n, pt).place).toBe('above');
    // a 160px top bar: the same spot would sit under it (and the banner below it)
    expect(tagSpot(cam(200, 160), markers, 1, n, pt).place).toBe('below');
    // dpr 2: inset and screen are device px, the tag is CSS px
    expect(tagSpot(cam(400, 160), markers, 2, n, pt).place).toBe('above');
  });
});

describe('an order onto an ally’s nest (#410)', () => {
  /** A Renderer that only counts beams and records their widths. */
  const recorder = () => {
    const widths: number[] = [];
    const r = { beam: (_a: number, _b: number, _c: number, _d: number, _r: number, _g: number, _bl: number, _al: number, wd: number) => widths.push(wd) };
    return { r: r as unknown as Renderer, widths };
  };

  it('flashes a big chevron that settles and goes', () => {
    const w = teamWorld();
    const n = nest(w, 2, 400, 400);
    const f = new AllyFlash();
    f.add(n.id, 2, 10);
    const first = recorder();
    f.draw(first.r, w, 10);
    // two arms, each an outline and a colour pass, half again as wide as the resting chevron's
    expect(first.widths).toEqual([3.4 * 1.5, 3.4 * 1.5, 1.6 * 1.5, 1.6 * 1.5]);
    const late = recorder();
    f.draw(late.r, w, 10 + ALLY_FLASH_SECS * 0.9);
    expect(late.widths[0]).toBeLessThan(first.widths[0]);
    const done = recorder();
    f.draw(done.r, w, 10 + ALLY_FLASH_SECS + 0.01);
    expect(done.widths).toEqual([]);
    expect(f.size).toBe(0);
  });

  it('a second order on the same nest starts it again, not twice', () => {
    const w = teamWorld();
    const n = nest(w, 2, 400, 400);
    const f = new AllyFlash();
    f.add(n.id, 2, 0);
    f.add(n.id, 2, 0.5);
    expect(f.size).toBe(1);
    const rec = recorder();
    f.draw(rec.r, w, 0.5);
    expect(rec.widths.length).toBe(4);
  });

  it('stops if the nest changes hands mid-flash', () => {
    const w = teamWorld();
    const n = nest(w, 2, 400, 400);
    const f = new AllyFlash();
    f.add(n.id, 2, 0);
    n.owner = 1;
    const rec = recorder();
    f.draw(rec.r, w, 0.1);
    expect(rec.widths).toEqual([]);
    expect(f.size).toBe(0);
  });
});
