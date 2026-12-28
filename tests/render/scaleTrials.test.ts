/** The `?scale` trials (#456): off by default, and what they promise when on. */
import { describe, expect, it } from 'vitest';
import { LOOKS, parseScale, scaleOf, SIZES, withTrials, withVariedRocks, type Start } from '../../src/app/dev/scale';
import { RIFT_STYLES, ROCK_STYLES } from '../../src/render/rockStyle';
import { ANCHORS, detailTile, rockShader } from '../../src/render/rockLook';
import { between, CLOSE, closeRange } from '../../src/app/dev/scale/peek';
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
import { mapParamsOf, type MatchSetup } from '../../src/sim/setup';
import { capsuleDist, Terrain } from '../../src/sim/terrain';

describe('?scale trials', () => {
  it('change nothing until the flag starts them', () => {
    expect(DRAW).toEqual({ dot: 1, nest: 1, thin: 1, wide: 0, crystal: 1 });
    expect(unitShape(Kind.Lancer)).toBe(Kind.Lancer);
    expect(sceneHooks.scale).toBeNull();
    expect(new Camera().range).toBeNull();
    expect(LOOKS.now).toEqual({ dot: 1, nest: 1, thin: 1, wide: 0, crystal: 1 });
  });

  it('reads the look and the camera from the flag, in any order', () => {
    const off = { look: 'now', close: false, rocks: false, space: 1, paths: false, range: 1, sizes: '', speed: 1, capture: 1 };
    expect(parseScale('')).toEqual(off);
    expect(parseScale('I,close')).toEqual({ ...off, look: 'i', close: true });
    expect(parseScale('rocks,paths,tight,j')).toEqual({ ...off, look: 'j', rocks: true, space: 0.45, paths: true });
    expect(parseScale('all')).toEqual({ look: 'i', close: true, rocks: true, space: 0.45, paths: true, range: 0.65, sizes: 's', speed: 0.6, capture: 0.6 });
    expect(parseScale('nonsense')).toEqual(off);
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
    for (const l of Object.values(LOOKS)) if (l.nest < 1) expect(l.nest * 1.2 * (1.12 + 0.26)).toBeLessThan(1);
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
      const s = setup(seed, 4, { events: 'normal' }), map = generateMap(mapParamsOf(s)), v = withVariedRocks(s)!.map!;
      const gap = (m: typeof map, [x, y]: [number, number]) => Math.min(Infinity, ...m.terrain.fields.filter((f) => f.kind === 'rift').map((c) => capsuleDist(c, x, y)));
      for (const [spots, d] of [[v.events.dropSpots, 40], [v.events.swarmSpawns, 45]] as const)
        for (const p of spots) expect(gap(v, p)).toBeGreaterThanOrEqual(Math.min(d, gap(map, p)) - 0.02);
    }
  });

  it('keep every nest reachable and clear, and change nothing else on the map', () => {
    let changed = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const s = setup(seed * 977, [2, 3, 4, 6][seed % 4]);
      const map = generateMap(mapParamsOf(s)), v = withVariedRocks(s)?.map;
      if (!v) continue;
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
      expect(withVariedRocks(s)!.map).toEqual(v);
    }
    expect(changed).toBeGreaterThan(15);
  });

  it('give every player the same rocks', () => {
    const v = withVariedRocks(setup(4242, 4))!.map!;
    const by = new Map<number, number>();
    for (const c of v.terrain.walls) by.set(c.r, (by.get(c.r) ?? 0) + 1);
    // (a middle disc is shared, so it is there once)
    const odd = [...by.values()].filter((k) => k % 4);
    expect(odd.length).toBeLessThanOrEqual(1);
  });

  it('put spacing and paths in a match’s own rules, all of them only in a Tactical skirmish', () => {
    const s = setup(5, 4), plain: Start = { rocks: false, space: 1, paths: false, range: 1, sizes: '', speed: 1, capture: 1 }, on: Start = { ...plain, space: 0.6, paths: true };
    expect(withTrials(s, on)!.rules).toEqual({ ...s.rules, spacing: 0.6, gaps: true });
    expect(withTrials(s, plain)).toBeNull();
    expect(withTrials(s, { ...plain, range: 0.65, sizes: 's' })!.rules!.sizes).toEqual({ ...SIZES.s, range: 0.65, spear: 0.85, guard: 0.5 });
    expect(withTrials(s, { ...plain, speed: 0.6, capture: 0.6 })!.rules!.sizes).toEqual({ speed: 0.6, capture: 0.6 });
    // Rush: the paths, and its own spacing, range and zones
    const rush = { ...s, rules: matchRules('rush', 'conquest') };
    expect(withTrials(rush, { ...on, range: 0.65, sizes: 's' })!.rules).toEqual({ ...rush.rules, gaps: true });
    expect(withTrials(rush, { ...plain, space: 0.45, range: 0.65, sizes: 's' })).toBeNull();
  });

  it('go in Rush too, and stay out of the campaign, the tutorial, fortresses and hand-made maps', () => {
    const s = setup(5, 4);
    // (the same map as Tactical's)
    expect(withVariedRocks({ ...s, rules: matchRules('rush', 'conquest') })!.map).toEqual(withVariedRocks(s)!.map);
    for (const name of ['rush', 'tactical'] as const) {
      const run = newRun('1', 0, 'swarm', 0, 'standard', name);
      const id = run.nodes.find((n) => n.kind === 'conquest')!.id;
      const battle = nodeSetup(run, id, run.broods.map((b) => b.id));
      expect(scaleOf(battle), name).toBe('none');
      expect(withVariedRocks(battle)).toBeNull();
    }
    for (const m of MISSIONS) expect(scaleOf(m.setup()), m.title).toBe('none');
    expect(withVariedRocks({ ...s, stronghold: { player: 1 } } as MatchSetup)).toBeNull();
    expect(withVariedRocks({ ...s, map: generateMap(mapParamsOf(s)) })).toBeNull();
  });
});
