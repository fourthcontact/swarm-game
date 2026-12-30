// The flow-field store (#534): every answer matches a plain shortest-path pass
// over the whole map, whatever was asked before and whatever was dropped, and
// the work stays bounded with more posts on the map than it used to have room for.
import { afterEach, describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/sim/commands';
import { Kind, TERRAIN, WALLS } from '../../src/sim/constants';
import '../../src/sim/playtestLoad';
import { generateMap } from '../../src/sim/mapgen';
import { fullHash } from '../../src/sim/snapshot';
import { Rng } from '../../src/sim/rng';
import { Terrain, T_BLOCK, T_DEEP, T_NEBULA, T_RIFT } from '../../src/sim/terrain';
import { NONE, NX, NY, STRAIGHT, UNREACHED, type FieldSet } from '../../src/sim/terrain/fields';
import { nearestFreeTile } from '../../src/sim/terrain/tiles';
import { spawnUnit, type World } from '../../src/sim/world';
import { arena, nest, runTicks } from '../helpers';

const LIMITS = { flowPages: TERRAIN.flowPages, maxFields: TERRAIN.maxFields, flowSlack: TERRAIN.flowSlack };
afterEach(() => void Object.assign(TERRAIN, LIMITS));

/** The whole field by relaxing until nothing changes, then each tile's step by the rule in fields.ts. */
function reference(t: Terrain, target: number, extra: Uint16Array | null): { dist: number[]; dir: number[] } {
  const { cols, rows, flags } = t, n = cols * rows;
  const seed = nearestFreeTile(flags, cols, rows, target);
  const step = (u: number, k: number): [number, number] | null => {
    const x = (u % cols) + NX[k], y = ((u / cols) | 0) + NY[k];
    if (x < 0 || y < 0 || x >= cols || y >= rows) return null;
    const v = y * cols + x, a = u + NX[k], b = u + NY[k] * cols;
    if (flags[v] & T_BLOCK || (k >= 4 && (flags[a] & T_BLOCK || flags[b] & T_BLOCK))) return null;
    const m = flags[v] & T_DEEP ? TERRAIN.riftDeepCost : flags[v] & T_RIFT ? TERRAIN.riftCost : flags[v] & T_NEBULA ? TERRAIN.nebulaCost : 1;
    return [v, Math.round((k < 4 ? 10 : 14) * m) + (extra ? (k < 4 ? extra[v] : Math.max(extra[v], extra[a], extra[b])) : 0)];
  };
  const dist = new Array<number>(n).fill(UNREACHED), from = new Array<number>(n).fill(-1), dir = new Array<number>(n).fill(NONE);
  dist[seed] = 0;
  let queue = [seed];
  while (queue.length) {
    const next = new Set<number>();
    for (const u of queue) for (let k = 0; k < 8; k++) {
      const s = step(u, k);
      if (s && dist[u] + s[1] < dist[s[0]]) (dist[s[0]] = dist[u] + s[1]), next.add(s[0]);
    }
    queue = [...next];
  }
  for (let u = 0; u < n; u++) if (dist[u] !== UNREACHED) for (let k = 0; k < 8; k++) {
    const s = step(u, k);
    if (!s || dist[u] + s[1] !== dist[s[0]] || s[0] === seed) continue;
    const o = from[s[0]];
    if (o < 0 || dist[u] < dist[o] || (dist[u] === dist[o] && u < o)) (from[s[0]] = u), (dir[s[0]] = [1, 0, 3, 2, 7, 6, 5, 4][k]);
  }
  // straight where the line costs no more than open ground and is clear of fields and walls
  const sx = seed % cols, sy = (seed / cols) | 0;
  const memo = new Map<number, boolean>([[seed, true]]);
  const clear = (v: number): boolean => {
    let ok = memo.get(v);
    if (ok !== undefined) return ok;
    const dx = sx - (v % cols), dy = sy - ((v / cols) | 0), gx = Math.sign(dx), gy = Math.sign(dy) * cols;
    ok = !(flags[v] & (T_NEBULA | T_RIFT)) && !extra?.[v] && clear(Math.abs(dx) > Math.abs(dy) ? v + gx : Math.abs(dy) > Math.abs(dx) ? v + gy : v + gx + gy) && (!dx || !dy || clear(v + gx + gy));
    memo.set(v, ok);
    return ok;
  };
  for (let v = 0; v < n; v++) {
    const dx = Math.abs((v % cols) - sx), dy = Math.abs(((v / cols) | 0) - sy);
    if (v === seed || (dist[v] <= 10 * Math.max(dx, dy) + 4 * Math.min(dx, dy) && clear(v))) dir[v] = STRAIGHT;
  }
  return { dist, dir };
}

describe('flow fields', () => {
  for (const [name, caves, terrain] of [['walls, nebula and rifts', 'off', 'heavy'], ['caves', 'full', 'none']] as const) {
    it(`answer as a whole-map pass does, in any order and however little is kept (${name})`, () => {
      const m = generateMap({ seed: 11, players: 4, size: 'small', terrain, caves, events: 'off' } as never);
      const rng = new Rng(3);
      const probe = new Terrain(m.terrain, m.width, m.height), n = probe.cols * probe.rows;
      const extra = new Uint16Array(n);
      for (let k = 0; k < 6; k++) for (let j = 0, v = Math.floor(rng.next() * n); j < 12 && v < n; j++, v += probe.cols) extra[v] = 200;
      const targets = Array.from({ length: 14 }, () => Math.floor(rng.next() * n));
      const want = targets.map((g, k) => reference(probe, g, k % 2 ? extra : null));
      for (const pages of [LIMITS.flowPages, 300]) {
        TERRAIN.flowPages = pages;
        const t = new Terrain(m.terrain, m.width, m.height), walls: FieldSet = { extra, fields: new Map() };
        for (let q = 0; q < 6000; q++) {
          const k = Math.floor(rng.next() * targets.length), v = Math.floor(rng.next() * n);
          const f = t.flows.field(targets[k], q, k % 2 ? walls : t.flows.own);
          expect(t.flows.dist(f, v)).toBe(want[k].dist[v]);
          expect(t.flows.dir(f, v)).toBe(want[k].dir[v]);
        }
        if (pages === 300) expect(t.flows.stats.dropped).toBeGreaterThan(0);
        expect(t.flows.bytes).toBeLessThan(pages * 266 + 6e5);
      }
    });
  }

  it('asked for many tiles at once, search once and answer the same (#456)', () => {
    const m = generateMap({ seed: 11, players: 4, size: 'small', terrain: 'heavy', caves: 'off', events: 'off' } as never);
    const rng = new Rng(4), t = new Terrain(m.terrain, m.width, m.height), n = t.cols * t.rows;
    // walls all the way across, so most ways cross one
    const extra = new Uint16Array(n);
    for (const y of [0.3, 0.6]) for (let x = 0; x < t.cols; x++) extra[Math.floor(t.rows * y) * t.cols + x] = 200;
    let crossed = 0;
    for (let round = 0; round < 12; round++) {
      const g = rng.int(n), set: FieldSet = { extra, fields: new Map() }, want = reference(t, g, extra), free = reference(t, g, null);
      const tiles = Array.from({ length: 12 }, () => rng.int(n));
      t.flows.want(t.flows.field(g, round), tiles);
      const before = t.flows.stats.searches, f = t.flows.field(g, round, set);
      t.flows.want(f, tiles);
      for (const v of tiles) {
        expect(t.flows.dist(f, v)).toBe(want.dist[v]);
        expect(t.flows.dir(f, v)).toBe(want.dir[v]);
        if (want.dist[v] !== free.dist[v]) crossed++;
      }
      expect(t.flows.stats.searches - before).toBeLessThanOrEqual(1);
    }
    expect(crossed).toBeGreaterThan(20);
  });

  it('solid() says what clearance() <= 0 does (#456)', () => {
    for (const caves of ['off', 'full']) {
      const m = generateMap({ seed: 6, players: 4, size: 'small', terrain: caves === 'off' ? 'heavy' : 'none', caves, events: 'off' } as never);
      const t = new Terrain(m.terrain, m.width, m.height);
      let solid = 0;
      for (let y = 7.5; y < m.height + 15; y += 15) for (let x = 7.5; x < m.width + 15; x += 15) {
        const want = t.clearance(x, y) <= 0;
        if (t.solid(x, y) !== want) expect([x, y, t.solid(x, y)]).toEqual([x, y, want]);
        if (want) solid++;
      }
      expect(solid).toBeGreaterThan(50);
    }
  });

  it('a change of wall costs forgets every answer it could change', () => {
    const m = generateMap({ seed: 5, players: 4, size: 'small', terrain: 'heavy', caves: 'off', events: 'off' } as never);
    const rng = new Rng(8);
    const t = new Terrain(m.terrain, m.width, m.height), n = t.cols * t.rows, set: FieldSet = { extra: null, fields: new Map() };
    const targets = Array.from({ length: 10 }, () => rng.int(n));
    const near = (v: number) => Math.max(0, Math.min(n - 1, v + rng.int(13) - 6 + (rng.int(13) - 6) * t.cols));
    let kept = 0;
    for (let round = 0; round < 40; round++) {
      // walls of 17 tiles go up a few tiles from a target, and later some of a wall's tiles fall
      const extra = set.extra ? set.extra.slice() : new Uint16Array(n);
      const g = targets[rng.int(10)], c = (g % t.cols) + 2 + rng.int(3), y = (g / t.cols) | 0;
      if (round % 2) for (let v = 0; v < n; v++) extra[v] = extra[v] && rng.int(8) ? 200 : 0;
      else if (c < t.cols) for (let k = Math.max(0, y - 8); k < Math.min(t.rows, y + 9); k++) extra[k * t.cols + c] = 200;
      const was = set.fields.size;
      t.flows.recost(set, extra);
      kept += was ? set.fields.size : 0;
      for (const g of targets) {
        const want = reference(t, g, extra), f = t.flows.field(g, round, set);
        for (let q = 0; q < 40; q++) {
          const v = near(g);
          expect(t.flows.dist(f, v)).toBe(want.dist[v]);
          expect(t.flows.dir(f, v)).toBe(want.dir[v]);
        }
      }
    }
    expect(kept).toBeGreaterThan(20);
  });
});

/** p0 holds a wall with `posts` units posted one by one round a map with rock in it; p1 holds a wall across it. */
function garrison(posts: number, W: number, H: number): { w: World; shields: number[] } {
  const w = arena(5, W, H, { walls: [{ x1: W / 2, y1: 120, x2: W / 2, y2: H - 120, r: 14 }], fields: [], crystals: [] });
  w.rules.walls = true;
  for (const f of w.factions) f.energy = 100;
  nest(w, 0, 60, H - 40, { spawnAcc: -1e9 });
  nest(w, 1, W - 60, 40, { spawnAcc: -1e9 });
  const wall = (p: number, x: number): number[] => {
    const s: number[] = [];
    // a little off their places, as Shields arrive: they root as soon as they are within 10 px
    for (let k = 0; k < 12; k++) s.push(spawnUnit(w, p, Kind.Tank, x + 9, 200 + WALLS.space * (k + 0.5), x + 9, 200 + WALLS.space * (k + 0.5), 0));
    expect(applyCommand(w, { t: 'wall', p, units: s.map((i) => w.uid[i]), pts: [x, 200, x, 200 + 12 * WALLS.space] })).toBeNull();
    return s;
  };
  const shields = wall(0, 200);
  wall(1, W - 200);
  const rng = new Rng(2);
  for (let k = 0; k < posts; k++) {
    // every other one crosses the map, round the rock
    const ox = 40 + rng.next() * (W - 80), oy = 40 + rng.next() * (H - 80);
    const x = k % 2 ? ox : 40 + rng.next() * (W - 80), y = k % 2 ? oy : 40 + rng.next() * (H - 80);
    spawnUnit(w, 0, Kind.Dot, x, y, ox, oy, 0);
  }
  return { w, shields };
}

describe('routing work with drawn walls (#534)', () => {
  // The old store kept 192 whole-map fields: with more posts than that each unit's was built again every tick.
  for (const [name, posts, W, H] of [['medium', 500, 1650, 1040], ['Giant', 900, 2970, 1870]] as const) {
    it(`a post of its own for each of ${posts} units costs a search each, not one a tick (${name})`, () => {
      const { w } = garrison(posts, W, H);
      const { flows, cols, rows } = w.terrain, s = flows.stats;
      let most = 0;
      runTicks(w, 1);
      // the orders' own tick: a search or so for each, of a part of the map
      expect(s.searches).toBeLessThan(posts * 2);
      expect(s.tiles).toBeLessThan(posts * cols * rows * 0.35);
      const first = s.searches;
      for (let k = 0; k < 10 * 30; k++) {
        const at = s.searches;
        runTicks(w, 1);
        most = Math.max(most, s.searches - at);
      }
      expect((s.searches - first) / 300).toBeLessThan(posts * 0.02);
      expect(most).toBeLessThan(posts * 0.4);
      expect(flows.bytes).toBeLessThan(16e6);
    });
  }

  it('Shields rooted in a wall ask for no routes', () => {
    const { w, shields } = garrison(0, 1650, 1040);
    runTicks(w, 30);
    expect(shields.every((i) => w.wallHold[i] === 2)).toBe(true);
    // short of their places, so their orders still say to walk
    expect(shields.some((i) => Math.hypot(w.x[i] - w.ox[i], w.y[i] - w.oy[i]) > 8)).toBe(true);
    let asked = 0;
    const { flows } = w.terrain, field = flows.field.bind(flows);
    flows.field = (...a) => (asked++, field(...a));
    runTicks(w, 30);
    expect(asked).toBe(0);
  });

  it('how much is kept never changes the match', () => {
    const play = (pages: number, fields: number, slack: number): number => {
      Object.assign(TERRAIN, { flowPages: pages, maxFields: fields, flowSlack: slack });
      const { w } = garrison(100, 1650, 1040);
      runTicks(w, 3 * 30);
      return fullHash(w);
    };
    const want = play(LIMITS.flowPages, LIMITS.maxFields, LIMITS.flowSlack);
    expect(play(600, 40, 0)).toBe(want);
    expect(play(2000, 100, 200)).toBe(want);
  });
});
