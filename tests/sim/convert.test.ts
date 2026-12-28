// Convert (#456): dots walk into a Forge, Spire or Den and come out as its kind.
import { describe, expect, it } from 'vitest';
import { applyCommand, type Command } from '../../src/sim/commands';
import { FACTION_UNIT_CAP, Kind, NestType, TICK_HZ, UNIT_STATS } from '../../src/sim/constants';
import { CONVERT, MACHINE, convertAt, convertPick } from '../../src/sim/convert';
import { worldHash } from '../../src/sim/hash';
import '../../src/sim/playtestLoad';
import { ruleset } from '../../src/sim/rules';
import { sanitizeCommand } from '../../src/sim/sanitize';
import { createWorld } from '../../src/sim/setup';
import { Terrain } from '../../src/sim/terrain';
import { fullHash, restoreWorld, snapshotWorld } from '../../src/sim/snapshot';
import { removeUnit, spawnUnit, UNIT_FEEDING, type Nest, type World } from '../../src/sim/world';
import { arena, botMatch, nest, runTicks } from '../helpers';

const OFF = -1e9; // a nest that spawns nothing itself

/** p0 holds a nest of `type` at (500, 300); each side has a Hive far off, so the match goes on. */
function field(type: number = NestType.Forge, o: Partial<Nest> = {}): { w: World; n: Nest } {
  const w = arena(3, 1000, 600);
  w.rules = { ...ruleset('tactical'), convert: true };
  const n = nest(w, 0, 500, 300, { type, spawnAcc: OFF, ...o });
  nest(w, 0, 60, 60, { spawnAcc: OFF });
  nest(w, 1, 940, 560, { spawnAcc: OFF });
  return { w, n };
}
/** `k` dots of p's in rows from (x, 300). */
const put = (w: World, k: number, kind: number = Kind.Dot, x = 420, p = 0): number[] =>
  Array.from({ length: k }, (_, i) => spawnUnit(w, p, kind, x - (i % 6) * 8, 280 + Math.floor(i / 6) * 8, x, 300, 60));
const uids = (w: World, s: number[]) => s.map((i) => w.uid[i]);
const convert = (w: World, n: Nest, s: number[]) => applyCommand(w, { t: 'convert', p: 0, nest: n.id, units: uids(w, s) });
function kinds(w: World, p = 0): number[] {
  const k = [0, 0, 0, 0];
  for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === p) k[w.kind[i]]++;
  return k;
}

describe('convert', () => {
  it('24 Swarmers go into a Forge and 8 Shields come out, as the pick said', () => {
    const { w, n } = field();
    const s = put(w, 30);
    expect(convertPick(w, 0, n, s)).toMatchObject({ kind: Kind.Dot, out: Kind.Tank, count: 8 });
    expect(convert(w, n, s)).toBeNull();
    expect(kinds(w)).toEqual([30, 0, 0, 0]);
    runTicks(w, 60 * TICK_HZ);
    expect(kinds(w)).toEqual([6, 8, 0, 0]);
    expect(convertAt(w, n.id)).toBeUndefined();
  });

  it.each([
    [NestType.Spire, Kind.Dot, 24, Kind.Lancer, 13],
    [NestType.Hive, Kind.Tank, 9, Kind.Dot, 19],
    [NestType.Hive, Kind.Lancer, 15, Kind.Dot, 21],
    [NestType.Hive, Kind.Swift, 37, Kind.Dot, 21],
    [NestType.Swift, Kind.Dot, 24, Kind.Swift, 33],
    [NestType.Spire, Kind.Tank, 9, Kind.Lancer, 12],
    [NestType.Forge, Kind.Swift, 37, Kind.Tank, 8],
  ])('nest type %i turns kind %i (%i of them) into kind %i (%i)', (type, from, inN, out, outN) => {
    const { w, n } = field(type);
    expect(convert(w, n, put(w, 45, from))).toBeNull();
    runTicks(w, 80 * TICK_HZ);
    const k = kinds(w);
    expect(k[from]).toBe(45 - inN);
    expect(k[out]).toBe(outN);
  });

  it('takes the commonest other kind, the nearest of it, and leaves the rest their orders', () => {
    const { w, n } = field();
    const near = put(w, 10, Kind.Lancer, 460), many = put(w, 26, Kind.Dot, 400), own = put(w, 40, Kind.Tank, 380);
    const order = [...near, ...own].map((i) => [w.ox[i], w.oy[i], w.state[i]]);
    expect(convert(w, n, [...near, ...many, ...own])).toBeNull();
    expect([...near, ...own].map((i) => [w.ox[i], w.oy[i], w.state[i]])).toEqual(order);
    const gone = many.filter((i) => w.state[i] === UNIT_FEEDING);
    expect(gone).toHaveLength(24);
    const d = (i: number) => Math.hypot(w.x[i] - n.x, w.y[i] - n.y);
    expect(Math.max(...gone.map(d))).toBeLessThanOrEqual(Math.min(...many.filter((i) => !gone.includes(i)).map(d)));
  });

  it('says why not: a Bastion, Swarmers at a Hive, a busy nest, dots out of reach or in a fight, too few, an enemy nest, the rule off', () => {
    const bastion = field(NestType.Bastion);
    expect(convert(bastion.w, bastion.n, put(bastion.w, 24, Kind.Tank))).toBe('target');
    expect(convertPick(bastion.w, 0, bastion.n, put(bastion.w, 24, Kind.Tank))).toBeNull();
    const hive = field(NestType.Hive);
    expect(convert(hive.w, hive.n, put(hive.w, 24))).toBe('units');
    const { w, n } = field();
    expect(convert(w, n, put(w, 24, Kind.Dot, 500 - CONVERT.reach - 1))).toBe('units');
    expect(convert(w, n, put(w, 2))).toBe('units');
    const s = put(w, 24);
    for (const i of s) w.engaged[i] = 1;
    expect(convert(w, n, s)).toBe('units');
    for (const i of s) w.engaged[i] = 0;
    n.contested = true;
    expect(convert(w, n, s)).toBe('target');
    n.contested = false;
    expect(applyCommand(w, { t: 'convert', p: 0, nest: 2, units: uids(w, s) })).toBe('target');
    expect(convert(w, n, s)).toBeNull();
    expect(convert(w, n, put(w, 24))).toBe('needless');
    const off = field();
    off.w.rules.convert = false;
    expect(convert(off.w, off.n, put(off.w, 24))).toBe('locked');
  });

  it.each([[1, 24, 8], [2, 36, 13], [3, 48, 17]])('a level-%i nest takes %i Swarmers for %i Shields, over about 30 s, and sends them to its rally point', (level, inN, outN) => {
    const { w, n } = field(NestType.Forge, { level, rallyX: 700, rallyY: 300 });
    expect(convert(w, n, put(w, 60, Kind.Dot, 470))).toBeNull();
    const t = runTicks(w, 90 * TICK_HZ, { each: (v) => !convertAt(v, n.id) }) / TICK_HZ;
    expect(kinds(w)).toEqual([60 - inN, outN, 0, 0]);
    expect(t).toBeGreaterThan(24);
    expect(t).toBeLessThan(36);
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.kind[i] === Kind.Tank) expect(w.ox[i]).toBe(700);
  });

  it('the machine stands clear of the nest on the side the dots come from; they go in and come out there', () => {
    const { w, n } = field(NestType.Forge, { rallyX: 700, rallyY: 300 });
    convert(w, n, put(w, 24, Kind.Dot, 300));
    const c = convertAt(w, n.id)!;
    expect(c.x).toBeLessThan(n.x);
    expect(Math.hypot(c.x - n.x, c.y - n.y) - MACHINE.r).toBeGreaterThan(n.r + 15);
    let near = Infinity, first = -1;
    runTicks(w, 30 * TICK_HZ, { each: (v) => {
      for (let i = 0; i < v.n; i++) if (v.alive[i]) {
        if (v.state[i] === UNIT_FEEDING) near = Math.min(near, Math.hypot(v.x[i] - n.x, v.y[i] - n.y));
        if (v.kind[i] === Kind.Tank) first = i;
      }
      return first >= 0;
    } });
    expect(near).toBeGreaterThan(n.r);
    expect(Math.hypot(w.x[first] - c.x, w.y[first] - c.y)).toBeLessThan(MACHINE.r + 6);
  });

  it('with the small sizes on, a small machine stands close by, and new dots find places round the nest, not in a row', () => {
    const { w, n } = field();
    w.rules = { ...w.rules, spacing: 0.45, sizes: { home: 0.7, machine: 0.5 } };
    convert(w, n, put(w, 24, Kind.Dot, 300));
    const c = convertAt(w, n.id)!;
    expect(Math.hypot(c.x - n.x, c.y - n.y)).toBeCloseTo(n.r + MACHINE.out / 2);
    runTicks(w, 60 * TICK_HZ);
    expect(kinds(w)).toEqual([0, 8, 0, 0]);
    const at: [number, number][] = [];
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.kind[i] === Kind.Tank) at.push([w.x[i] - n.x, w.y[i] - n.y]);
    for (const [x, y] of at) expect(Math.hypot(x, y)).toBeLessThan(n.r * 0.85);
    // a row lies on a line; these spread both ways
    const [mx, my] = [0, 1].map((k) => at.reduce((sum, q) => sum + q[k], 0) / at.length);
    let xx = 0, yy = 0, xy = 0;
    for (const [x, y] of at) (xx += (x - mx) ** 2), (yy += (y - my) ** 2), (xy += (x - mx) * (y - my));
    const d = Math.sqrt((xx - yy) ** 2 + 4 * xy * xy);
    expect((xx + yy - d) / (xx + yy + d)).toBeGreaterThan(0.1);
  });

  it('the machine moves round to a side with room: off the map, or behind a ring of wall Shields', () => {
    const edge = field(NestType.Forge, { x: 40 });
    convert(edge.w, edge.n, put(edge.w, 24, Kind.Dot, 45).map((i) => ((edge.w.x[i] = 10), i)));
    expect(convertAt(edge.w, edge.n.id)!.x).toBeGreaterThan(MACHINE.r);
    const { w, n } = field();
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      w.wallHold[spawnUnit(w, 0, Kind.Tank, n.x + Math.cos(a) * (n.r + 32), n.y + Math.sin(a) * (n.r + 32), 0, 0, 10)] = 1;
    }
    convert(w, n, put(w, 24, Kind.Dot, 300));
    const c = convertAt(w, n.id)!;
    expect(Math.hypot(c.x - n.x, c.y - n.y)).toBeLessThanOrEqual(n.r + MACHINE.r);
  });

  it('every part of a batch that decides what happens next is in the hash', () => {
    const { w, n } = field();
    convert(w, n, put(w, 24, Kind.Dot, 470));
    runTicks(w, 6 * TICK_HZ);
    const c = convertAt(w, n.id)! as unknown as Record<string, unknown>;
    const was = worldHash(w);
    for (const k of Object.keys(c)) {
      if (k === 'coming') continue; // counted anew by every nest update
      const v = c[k];
      c[k] = Array.isArray(v) ? [...v, 7] : (v as number) + 1;
      expect(worldHash(w), k).not.toBe(was);
      c[k] = v;
    }
    expect(worldHash(w)).toBe(was);
  });

  /** 24 Swarmers on their way, then one enemy Raider on the nest that lives for `ticks`; `hp` 1e6 so nothing else kills it. */
  function raided(ticks: number, during?: (w: World, n: Nest, s: number[]) => void): { w: World; n: Nest; s: number[] } {
    const { w, n } = field();
    const s = put(w, 24, Kind.Dot, 300);
    expect(convert(w, n, s)).toBeNull();
    runTicks(w, 5);
    const foe = spawnUnit(w, 1, Kind.Swift, 500, 300, 500, 300, 10);
    w.hp[foe] = 1e6;
    runTicks(w, ticks);
    during?.(w, n, s);
    removeUnit(w, foe);
    return { w, n, s };
  }

  it('an enemy on the nest calls the walkers to defend it; once it is clear they go in after all', () => {
    const { w, n } = raided(30, (v, m, s) => {
      expect(s.every((i) => v.state[i] === 0 && v.ox[i] === m.x)).toBe(true);
      expect(convertAt(v, m.id)).toMatchObject({ coming: 0, inside: 0 });
      expect(convertAt(v, m.id)!.back).toHaveLength(24);
    });
    runTicks(w, 70 * TICK_HZ);
    expect(kinds(w)).toEqual([0, 8, 0, 0]);
    expect(convertAt(w, n.id)).toBeUndefined();
  });

  it('a nest drained from afar takes nobody in either, until it is whole again', () => {
    const { w, n } = field();
    const s = put(w, 24, Kind.Dot, 300);
    convert(w, n, s);
    runTicks(w, 5);
    n.control = 0.9;
    runTicks(w, 2);
    expect(n.contested).toBe(false);
    expect(convertAt(w, n.id)).toMatchObject({ coming: 0, inside: 0 });
    expect(convertAt(w, n.id)!.back).toHaveLength(24);
    n.control = 1;
    runTicks(w, 70 * TICK_HZ);
    expect(kinds(w)).toEqual([0, 8, 0, 0]);
  });

  it('may pass the supply cap, never the hard cap on dots', () => {
    const { w, n } = field(NestType.Hive);
    w.factions[0].unitCap = 24;
    convert(w, n, put(w, 24, Kind.Tank, 470));
    runTicks(w, 40 * TICK_HZ);
    expect(kinds(w)).toEqual([19, 15, 0, 0]);
    const full = field(NestType.Hive);
    convert(full.w, full.n, put(full.w, 24, Kind.Tank, 470));
    runTicks(full.w, 4 * TICK_HZ);
    const inside = convertAt(full.w, full.n.id)!.inside, count = full.w.unitCount[0];
    full.w.unitCount[0] = FACTION_UNIT_CAP;
    runTicks(full.w, 5 * TICK_HZ);
    expect(convertAt(full.w, full.n.id)!.inside).toBe(inside);
    full.w.unitCount[0] = count;
    runTicks(full.w, 40 * TICK_HZ);
    expect(convertAt(full.w, full.n.id)).toBeUndefined();
  });

  it('the machine is never behind a thin wall from its nest', () => {
    const { w, n } = field();
    // a wall just outside the nest, between it and the dots
    Object.assign(w, { terrain: new Terrain({ ...w.terrain.spec, walls: [{ x1: n.x - n.r - 8, y1: 200, x2: n.x - n.r - 8, y2: 400, r: 4 }] }, w.width, w.height) });
    convert(w, n, put(w, 24, Kind.Dot, 300));
    const c = convertAt(w, n.id)!;
    expect(w.terrain.los(n.x, n.y, c.x, c.y)).toBe(true);
    expect(c.x).toBeGreaterThan(n.x - n.r - 8);
  });

  it('dots called off and then ordered elsewhere are let go, and the batch goes on without them', () => {
    const { w, n } = raided(30, (v, _m, s) => {
      expect(applyCommand(v, { t: 'move', p: 0, units: uids(v, s.slice(0, 12)), x: 100, y: 300, nest: -1 })).toBeNull();
    });
    runTicks(w, 70 * TICK_HZ);
    expect(kinds(w)).toEqual([12, 4, 0, 0]);
    expect(convertAt(w, n.id)).toBeUndefined();
  });

  it('a batch comes out as the kind promised, even if its nest is retyped', () => {
    const { w, n } = field();
    convert(w, n, put(w, 24, Kind.Dot, 495));
    runTicks(w, 5 * TICK_HZ);
    n.type = NestType.Hive;
    runTicks(w, 60 * TICK_HZ);
    expect(kinds(w)).toEqual([0, 8, 0, 0]);
  });

  it('dots inside are lost with the nest, and nothing comes out for whoever takes it', () => {
    const { w, n } = field();
    convert(w, n, put(w, 24, Kind.Dot, 495));
    runTicks(w, 6 * TICK_HZ);
    const inside = convertAt(w, n.id)!.inside;
    expect(inside).toBeGreaterThan(15);
    const lost = w.factions[0].stats.lost;
    n.owner = 1;
    n.controller = 1;
    runTicks(w, 2);
    expect(convertAt(w, n.id)).toBeUndefined();
    expect(w.factions[0].stats.lost - lost).toBe(Math.ceil(inside));
    runTicks(w, 40 * TICK_HZ);
    expect(kinds(w, 1)[Kind.Tank]).toBe(0);
  });

  it('dots inside still use supply: a full army gets no new dots until the batch is out', () => {
    const { w, n } = field();
    const hive = w.nests[1];
    w.factions[0].unitCap = 30;
    convert(w, n, put(w, 30, Kind.Dot, 495));
    hive.spawnAcc = 0;
    runTicks(w, 8 * TICK_HZ);
    const c = convertAt(w, n.id)!;
    expect(w.unitCount[0] + c.inside).toBeGreaterThanOrEqual(24);
    expect(w.factions[0].stats.spawned).toBeLessThanOrEqual(30 - Math.floor(w.unitCount[0] + c.inside) + 8);
    const early = w.factions[0].stats.spawned;
    runTicks(w, 60 * TICK_HZ);
    expect(w.factions[0].stats.spawned).toBeGreaterThan(early + 8);
  });

  it('feeding an upgrade is untouched by dots on their way to convert', () => {
    const { w, n } = field();
    convert(w, n, put(w, 24, Kind.Dot, 300));
    expect(n.feedIncoming).toBe(0);
    runTicks(w, 40 * TICK_HZ);
    expect(n.feedIncoming).toBe(0);
    expect(n.feedProgress).toBe(0);
  });

  it('a level-3 nest converts too', () => {
    const { w, n } = field(NestType.Forge, { level: 3 });
    convert(w, n, put(w, 24));
    runTicks(w, 40 * TICK_HZ);
    expect(kinds(w)[Kind.Tank]).toBe(8);
  });

  it('is worth the spawn time less the fee', () => {
    const { w, n } = field();
    const p = convertPick(w, 0, n, put(w, 24))!;
    const worth = (p.count * UNIT_STATS[p.out].interval) / (p.slots.length * UNIT_STATS[p.kind].interval);
    expect(worth).toBeLessThanOrEqual(1 - CONVERT.fee);
    expect(worth).toBeGreaterThan(1 - CONVERT.fee - 0.1);
  });

  it('snapshots mid-batch and plays on the same', () => {
    const setup = { ...botMatch(9, 2, 'small'), rules: { ...ruleset('tactical'), startPick: false, convert: true } };
    const w = createWorld(setup);
    runTicks(w, 900);
    const n = w.nests.find((m) => m.owner === 0)!;
    n.type = NestType.Forge;
    n.control = 1;
    const s = put(w, 24, Kind.Dot).map((i, k) => ((w.x[i] = n.x - 60 + (k % 6) * 8), (w.y[i] = n.y + 40), i));
    n.contested = false;
    expect(convert(w, n, s)).toBeNull();
    runTicks(w, 60);
    expect(w.converts).toHaveLength(1);
    const r = restoreWorld(setup, snapshotWorld(w));
    for (const v of [w, r]) runTicks(v, 900);
    expect(fullHash(r)).toBe(fullHash(w));
    expect(worldHash(r)).toBe(worldHash(w));
  });

  it('the command survives sanitizing, and bad ones do not', () => {
    const { w } = field();
    const c: Command = { t: 'convert', p: 0, nest: 0, units: [1, 2] };
    expect(sanitizeCommand(w, c)).toEqual(c);
    expect(sanitizeCommand(w, { ...c, nest: 99 })).toBeNull();
    expect(sanitizeCommand(w, { ...c, units: 'x' })).toBeNull();
  });
});
