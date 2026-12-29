/** The smaller scale (#456): what a Tactical match draws, and the varied maps of a skirmish. */
import { describe, expect, it, vi } from 'vitest';
import { fitScale, SMALL_DRAW } from '../../src/game/scale';
import type { AppContext } from '../../src/app/context';
import '../../src/sim/playtestLoad';
import { RIFT_STYLES, ROCK_STYLES } from '../../src/render/rockStyle';
import { ANCHORS, detailTile, rockShader } from '../../src/render/rockLook';
import type { GameView } from '../../src/game/view';
import type { Renderer } from '../../src/render/renderer';
import { between, CLOSE, closeRange, Peek } from '../../src/game/scale/peek';
import { Camera } from '../../src/render/camera';
import { DRAW, dotScale, unitShape } from '../../src/render/drawSize';
import { sceneHooks } from '../../src/render/scene';
import { BG_FS } from '../../src/render/shaders';
import { nodeSetup } from '../../src/campaign/battle';
import { newRun } from '../../src/campaign/run';
import { matchRules } from '../../src/game/matchSetup';
import { MISSIONS } from '../../src/game/tutorial';
import { Kind, NEST_RADIUS } from '../../src/sim/constants';
import { generateMap } from '../../src/sim/mapgen';
import { createWorld, mapOf, mapParamsOf, type MatchSetup } from '../../src/sim/setup';
import { siegeAt } from '../../src/sim/modes/siege';
import { capsuleDist, Terrain } from '../../src/sim/terrain';

describe('the smaller scale', () => {
  it('is off to begin with, and in any match without the rule', () => {
    const usual = { dot: 1, nest: 1, thin: 1, wide: 0, crystal: 1 }, camera = new Camera();
    expect(DRAW).toEqual(usual);
    expect(unitShape(Kind.Lancer)).toBe(Kind.Lancer);
    expect(sceneHooks.small).toBeNull();
    expect(camera.range).toBeNull();
    // (without the rule nothing is made, so this needs no page)
    for (const rules of [undefined, matchRules('rush', 'conquest'), MISSIONS[0].setup().rules]) fitScale({ camera } as AppContext, rules);
    expect(DRAW).toEqual(usual);
    expect(camera.range).toBeNull();
  });

  it('draw Spears and Raiders bigger against the others, and never the Colossus', () => {
    Object.assign(DRAW, { dot: 0.5, thin: 1.4 });
    expect([Kind.Dot, Kind.Tank, Kind.Lancer, Kind.Swift, Kind.Colossus].map(dotScale)).toEqual([0.5, 0.5, 0.7, 0.7, 1]);
    Object.assign(DRAW, { dot: 1, thin: 1 });
  });

  it('widen a Spear and nothing else, and keep it a Spear', () => {
    DRAW.wide = 0.2;
    expect([Kind.Dot, Kind.Tank, Kind.Swift, Kind.Colossus].map(unitShape)).toEqual([Kind.Dot, Kind.Tank, Kind.Swift, Kind.Colossus]);
    // the shader reads 1.5 to 2.5 as a Spear
    expect(unitShape(Kind.Lancer)).toBeCloseTo(2.2);
    DRAW.wide = 0;
  });

  it('keep a small nest inside its capture circle at every level', () => {
    // the outermost ring scene.ts draws: level 3, its second tier
    expect(SMALL_DRAW.nest * 1.2 * (1.12 + 0.26)).toBeLessThan(1);
  });

  it('build the rock shaders from the game’s own, one line at each anchor, and leave the floor alone', () => {
    for (const a of Object.values(ANCHORS)) expect(BG_FS.split(a).length, a).toBe(2);
    const floor = BG_FS.slice(BG_FS.indexOf('  float minor'), BG_FS.indexOf(ANCHORS.outline));
    for (const rock of ROCK_STYLES) {
      for (const rift of RIFT_STYLES) {
        const fs = rockShader(rock, rift);
        expect(fs).toContain(floor);
        // each style changes its own part only
        expect(fs.includes('rim * vec3(0.28, 0.40, 0.72)'), rock).toBe(rock !== 'plain');
        expect(fs.includes('plates(w'), rift).toBe(rift === 'lava');
      }
    }
  });

  it('draw detail that is even on the whole, so it fades to nothing far out', () => {
    const t = detailTile();
    const mean = [0, 0, 0, 0];
    for (let i = 0; i < t.length; i++) mean[i & 3] += t[i] / (t.length / 4);
    for (const c of [0, 2, 3]) expect(Math.abs(mean[c] - 128)).toBeLessThan(20);
    expect(mean[1]).toBeLessThan(40);
  });

  it('hold the zoom to the size of a dot, and let a peek show the whole map', () => {
    // a phone on Medium: 0.31 CSS px a unit fits the map, at 2 device px each
    const r = closeRange(0.62, 2, true, false);
    expect([r.min, r.open, r.max]).toEqual([CLOSE.minPhone * 2, CLOSE.open * 2, CLOSE.max * 2]);
    expect(closeRange(0.62, 2, true, true).min).toBeLessThan(0.62);
    // a small map on a big screen fits closer in than the limit: no wider than that
    expect(closeRange(3, 2, false, false).min).toBe(3);
    // nor does its opening, whose range goes out to the whole map, end wider than it began
    expect(closeRange(3, 2, false, true).open).toBe(3);
  });

  it('open the camera where its range says, and stop it there', () => {
    const c = new Camera();
    c.setView(750, 1000);
    c.setMap(1479, 1137);
    c.range = (fit) => closeRange(fit, 2, true, false);
    c.open(700, 500, 2);
    expect(c.zoom).toBeCloseTo(CLOSE.open * 2);
    c.zoomAt(300, 300, 0.01);
    expect(c.zoom).toBeCloseTo(CLOSE.minPhone * 2);
  });

  it('a peek is no pan of the player’s own, and a jump to an alert closes it there', () => {
    vi.stubGlobal('window', { addEventListener() {} });
    vi.stubGlobal('document', { body: { classList: { contains: () => false } } });
    const c = new Camera();
    c.setView(1000, 800);
    c.setMap(2000, 1600);
    const p = new Peek(c, { dpr: 1 } as Renderer, () => ({ waiting: false }) as GameView);
    p.on = true;
    c.range = p.range;
    c.focus(500, 400, 2);
    const moves = c.moves;
    let t = 0;
    const run = () => { for (let k = 0; k < 20; k++) p.update((t += 0.05)); };
    p.enter();
    run();
    expect(c.zoom).toBeCloseTo(c.fitZoom);
    p.leave();
    run();
    expect([c.zoom.toFixed(6), c.moves]).toEqual(['2.000000', moves]);
    p.enter();
    run();
    c.focus(1200, 900);
    run();
    const [x, y] = c.middle([0, 0]);
    expect([Math.round(x), Math.round(y), Math.round(c.zoom), p.active]).toEqual([1200, 900, 2, false]);
    expect(c.moves).toBeGreaterThan(moves);
    vi.unstubAllGlobals();
  });

  it('move between two views from one to the other', () => {
    const a = { x: 0, y: 0, z: 2 }, b = { x: 100, y: 50, z: 0.5 };
    expect(between(a, b, 0)).toEqual(a);
    const e = between(a, b, 1);
    expect([e.x, e.y, e.z].map((v) => +v.toFixed(6))).toEqual([100, 50, 0.5]);
    expect(between(a, { ...b, z: 2 }, 0.5).x).toBeCloseTo(50);
  });
});

describe('varied rocks', () => {
  const setup = (seed: number, players: number, over: Partial<MatchSetup> = {}): MatchSetup => ({
    seed,
    size: players > 4 ? 'large' : players > 2 ? 'medium' : 'small',
    terrain: 'standard',
    rules: matchRules('tactical', 'conquest'),
    players: Array.from({ length: players }, (_, i) => ({ faction: i, team: i, human: i === 0 })),
    ...over,
  });

  it('keep rifts off the ground of drops and swarms', () => {
    for (const seed of [8, 37, 46]) {
      const s = setup(seed, 4, { events: 'normal' }), map = generateMap(mapParamsOf(s)), v = mapOf(s);
      const gap = (m: typeof map, [x, y]: [number, number]) => Math.min(Infinity, ...m.terrain.fields.filter((f) => f.kind === 'rift').map((c) => capsuleDist(c, x, y)));
      for (const [spots, d] of [[v.events.dropSpots, 40], [v.events.swarmSpawns, 45]] as const)
        for (const p of spots) expect(gap(v, p)).toBeGreaterThanOrEqual(Math.min(d, gap(map, p)) - 0.02);
    }
  });

  it('keep every nest reachable and clear, and change nothing else on the map', () => {
    let changed = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const s = setup(seed * 977, [2, 3, 4, 6][seed % 4]);
      const map = generateMap(mapParamsOf(s)), v = mapOf(s);
      if (JSON.stringify(v) === JSON.stringify(map)) continue;
      changed++;
      const other = (m: typeof map) => ({ ...m, terrain: { ...m.terrain, walls: [], fields: m.terrain.fields.filter((f) => f.kind !== 'rift') } });
      expect(other(v)).toEqual(other(map));
      const rifts = v.terrain.fields.filter((f) => f.kind === 'rift');
      expect(rifts.length % s.players.length).toBe(0);
      // no nearer a nest than mapgen's own gap, or than the rift it came from
      const was = map.terrain.fields.filter((f) => f.kind === 'rift');
      const near = (l: typeof rifts, n: (typeof v.nests)[0]) => Math.min(Infinity, ...l.map((c) => capsuleDist(c, n.x, n.y)));
      for (const n of v.nests) expect(near(rifts, n)).toBeGreaterThanOrEqual(Math.min(NEST_RADIUS[n.type] + 40, near(was, n)) - 1e-6);
      // every way stays open without crossing a rift
      const dry = new Terrain({ ...v.terrain, walls: [...v.terrain.walls, ...rifts], fields: [] }, v.width, v.height);
      expect(dry.connected(v.nests.map((n) => [n.x, n.y])), `seed ${seed} dry`).toBe(true);
      const t = new Terrain({ ...v.terrain, fields: [] }, v.width, v.height);
      expect(t.connected(v.nests.map((n) => [n.x, n.y])), `seed ${seed}`).toBe(true);
      for (const c of v.terrain.walls) for (const n of v.nests) expect(capsuleDist(c, n.x, n.y)).toBeGreaterThan(NEST_RADIUS[n.type] + 25);
      // the same setup always gives the same rocks
      expect(mapOf(s)).toEqual(v);
    }
    expect(changed).toBeGreaterThan(15);
  });

  it('give every player the same rocks', () => {
    const v = mapOf(setup(4242, 4));
    const by = new Map<number, number>();
    for (const c of v.terrain.walls) by.set(c.r, (by.get(c.r) ?? 0) + 1);
    // (a middle disc is shared, so it is there once)
    const odd = [...by.values()].filter((k) => k % 4);
    expect(odd.length).toBeLessThanOrEqual(1);
  });

  it('go in Rush too, and stay out of the campaign, the tutorial and hand-made maps', () => {
    const s = setup(5, 4), plain = generateMap(mapParamsOf(s));
    expect(mapOf(s)).not.toEqual(plain);
    expect(mapOf({ ...s, rules: matchRules('rush', 'conquest') })).toEqual(mapOf(s));
    for (const name of ['rush', 'tactical'] as const) {
      const run = newRun('1', 0, 'swarm', 0, 'standard', name);
      const id = run.nodes.find((n) => n.kind === 'conquest')!.id;
      expect(nodeSetup(run, id, run.broods.map((b) => b.id)).rules, name).not.toHaveProperty('varied');
    }
    for (const m of MISSIONS) expect(m.setup().rules, m.title).not.toHaveProperty('varied');
    expect(createWorld({ ...s, map: plain }).terrain.spec.walls).toEqual(plain.terrain.walls);
  });

  it('vary the rocks round a fortress, and leave its walls as built and everyone a way in', () => {
    const key = (c: { x1: number; y1: number; x2: number; y2: number; r: number }) => [c.x1, c.y1, c.x2, c.y2, c.r].join();
    for (const over of [{ siege: siegeAt(0.5), players: [{ faction: 0, team: 0, human: true }] }, { stronghold: { player: 1, scale: 1 } }]) {
      for (const seed of [31, 62, 93]) {
        const s = setup(seed, 3, over), params = mapParamsOf(s), was = generateMap(params), v = mapOf(s);
        const natural = new Set(generateMap({ ...params, fortress: undefined }).terrain.walls.map(key)), now = new Set(v.terrain.walls.map(key));
        const [rocks, fort] = [was.terrain.walls.filter((c) => natural.has(key(c))), was.terrain.walls.filter((c) => !natural.has(key(c)))];
        expect(fort.length).toBeGreaterThan(5);
        expect(fort.every((c) => now.has(key(c)))).toBe(true);
        if (rocks.length) expect(rocks.some((c) => !now.has(key(c)))).toBe(true);
        const t = new Terrain({ ...v.terrain, fields: [] }, v.width, v.height), home = v.nests.find((n) => n.player >= 0)!;
        for (const [x, y] of [...v.nests.map((n) => [n.x, n.y]), ...v.events.swarmSpawns]) expect(Number.isFinite(t.pathDist(x, y, home.x, home.y, 0))).toBe(true);
      }
    }
  });

  it('leave a varied map its start picker and Warp', () => {
    const w = createWorld({ ...setup(5, 4), size: 'large' });
    expect([w.startUntil > 0, w.warpOn]).toEqual([true, true]);
  });
});
