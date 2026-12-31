// Map generation (#342): generateMap and the public API. The parts are
// params (types and presets), layout (nests), terrain, caves, grids/ and events.
import { fortify } from '../modes/fortify';
import { PI, TAU, datan2, dcos, dsin } from '../mathx';
import { Rng } from '../rng';
import { bandNests, crowded, crowdedForms } from './crowded';
import { generateEvents } from './events';
import type { Frame } from './frame';
import { fieldGrid } from './grids/field';
import { ASPECTS, LAYOUTS, attempt, expansionSpread, markKeys, pickForm, pickLayout, type AttemptCtx, type LayoutCtx } from './layout';
import { teamSectors } from './shapes';
import { CAVE_FORMS, CAVE_PRESETS, DEFAULT_TYPE_WEIGHTS, MAP_FORMS, MAP_SIZES, basePerSector, bigMap, caveParams, eventParams, terrainParams, type CaveTopology, type MapFill, type MapParams, type MapSpec } from './params';
import { generateTerrain } from './terrain';
import { gatesRolled, placeGates } from './warps';

export {
  CAVE_LEVELS,
  CAVE_PRESETS,
  CLASSIC_LAYOUTS,
  DEFAULT_TYPE_WEIGHTS,
  EVENT_LEVELS,
  EVENT_PRESETS,
  MAP_FORMS,
  MAP_LAYOUTS,
  MAP_SIZES,
  TERRAIN_LEVELS,
  TERRAIN_PRESETS,
  caveParams,
  eventParams,
  terrainParams,
  type CaveLevel,
  type CaveParams,
  type CaveTopology,
  type EventLevel,
  type EventParams,
  type EventSpec,
  type GateSpec,
  type MapFill,
  type MapForm,
  type MapLayout,
  type MapParams,
  type MapSize,
  type MapSpec,
  type NestSpec,
  type TerrainLevel,
  type TerrainParams,
} from './params';
export { expansionSpread } from './layout';
export { teamSectors } from './shapes';
export { groundHeight } from './terrain';

/**
 * Rotationally symmetric map: nests and terrain are generated in player 0's
 * sector (in polar coordinates on the map's ellipse) and copied into every
 * other sector, so each start has the same options. The layout, nest count,
 * spacing and start placement vary by seed (#38). A layout that starts teams
 * together (#409) gives each team one sector, its players side by side in it,
 * so the teams get the same options and teammates are neighbours.
 */
export function generateMap(p: MapParams): MapSpec {
  const rng = new Rng(p.seed ^ 0xa5a5a5);
  const dims = MAP_SIZES[p.size];
  const players = p.players;
  const groups = teamSectors(p.teams, players);
  // Crowded Giant maps (#482) skip the rim layout; teams that end up sharing sectors are judged again below.
  const layout = !p.layout || p.layout === 'random' ? pickLayout(rng, bigMap(p.size) && !p.classicOnly, !!groups, (groups ? groups.length : Math.max(2, players)) === 2, crowded(p.size, Math.max(2, players))) : p.layout;
  const L = LAYOUTS[layout];
  const weights = p.typeWeights ?? DEFAULT_TYPE_WEIGHTS;
  const teamed = L.sides && groups ? groups : null;
  /** sectors, starts in each, and the player at each start (sector by sector) */
  const P = teamed ? teamed.length : Math.max(2, players);
  const m = teamed ? teamed[0].length : 1;
  const order = teamed ? teamed.flat() : Array.from({ length: P }, (_, i) => i);
  const caps = P * m;
  const sector = TAU / P;
  const crowd = crowded(p.size, P);

  // The map's shape and density come from the seed alone, never the screen
  // (#98): every player sees the same map, and the camera turns it to fit.
  // On its own stream, so the nest draws don't shift with it.
  const shape = new Rng(p.seed ^ 0x5a9e01);
  // Team sectors (#409) take the shapes their player count would: a wide one stretches teammates apart.
  const aspect = shape.pick(L.long && P === 2 ? L.long : ASPECTS[Math.min(caps, 6)]);
  const density = shape.next();
  // Sparse maps spread the same nests over more ground: long crossings.
  const area = dims.w * dims.h * (1.35 - 0.5 * density) * shape.range(0.95, 1.05);
  const w = Math.round(Math.sqrt(area * aspect)), h = Math.round(area / Math.sqrt(area * aspect));
  // The form suits the terrain: cave forms need full caves, ring and river need something to build with.
  const tp = terrainParams(p.terrain);
  let cp = caveParams(p.caves);
  // A crowded Giant map (#482) keeps its middle: no ring void, and no sea there.
  const forms = crowd ? crowdedForms(L.forms ?? MAP_FORMS, L.center !== 'crystal') : L.forms;
  const form = p.form && p.form !== 'random' ? p.form : pickForm(shape, cp, tp, forms);
  // Islands are a cave form on a caves map; elsewhere they sit in a rift sea.
  const sea = form === 'islands' && cp?.mode !== 'full';
  if (sea) cp = null;
  else if (CAVE_FORMS.includes(form)) {
    const full = cp?.mode === 'full' ? cp : CAVE_PRESETS.full!;
    const topology: CaveTopology = form === 'regions' ? shape.pick(['tree', 'hub', 'ring', 'chain'] as const) : form === 'islands' ? shape.pick(['chain', 'tree'] as const) : 'tree';
    if (form === 'regions') cp = { ...full, chamber: full.chamber * 1.9, tunnel: [22, 28], wide: [46, 62], choke: 0.5, loops: 0.6, topology };
    else if (form === 'islands') cp = { ...full, chamber: full.chamber * 0.85, tunnel: [22, 26], loops: 0.3, topology };
    else if (form === 'warrens') cp = { mode: 'ca', chamber: full.chamber * 0.9, tunnel: [24, 30], loops: 0.6 };
    else cp = full;
  }
  // Open forms on a walled map: scattered rocks, or (about a third) rock masses from warped noise.
  // Asked for, a fill applies to any open form (noise rock replaces a cave belt).
  const fill: MapFill | undefined = CAVE_FORMS.includes(form)
    ? undefined
    : p.fill && p.fill !== 'random'
      ? p.fill
      : cp
        ? undefined
        : tp.walls > 0 && (L.rocky || shape.next() < 0.35)
          ? 'noise'
          : 'sprinkle';
  if (fill === 'noise') {
    const kind = shape.next() < 0.6 ? 'fbm' : 'ridged';
    cp = { mode: 'noise', chamber: 36, tunnel: [26, 34], loops: 0.7, field: { kind, threshold: kind === 'fbm' ? shape.range(0.6, 0.66) : shape.range(0.84, 0.9), scale: shape.range(3, 5), warp: shape.range(0, 0.6) } };
    // Hubs (#409): more rock, and fewer, narrower paths through it.
    if (L.rocky) cp = { ...cp, chamber: 44, tunnel: [22, 28], loops: 0.35, field: { ...cp.field!, threshold: cp.field!.threshold - (kind === 'fbm' ? 0.1 : 0.12) } };
  }
  const ring = form === 'ring', spiral = form === 'spiral';
  const cx = w / 2, cy = h / 2;

  // Per-map variety: nests per sector and spacing follow the density (dense:
  // more nests, packed; sparse: fewer, far apart), starts a little in or out
  // and turned, and a slightly squashed or stretched ellipse.
  const roll = Math.max(-1, Math.min(2, Math.round(-1 + 3 * density + rng.range(-0.5, 0.5))));
  const base0 = basePerSector(p.size, caps);
  let perSector = p.nestsPerSector ?? Math.max(2, base0 + (L.extra ?? 0) + roll);
  // A 1v1 has only two sectors to fill: never sparser than the size's
  // default (one more each when there's no center nest), and only varies upward.
  if (!p.nestsPerSector && caps === 2) perSector = Math.max(perSector, base0 + (L.center === 'crystal' ? 1 : 0) + Math.max(0, roll));
  // A team's sector (#409) holds each of its players' share.
  perSector *= m;
  const spacing = L.spacing * (1.35 - 0.6 * density) * rng.range(0.92, 1.08);
  const capR = rng.range(0.76, 0.9);
  // Spiral: each sector's nests follow one arm, curling `twist` (radians) from the middle out.
  const arm = spiral ? { dir: rng.next() < 0.5 ? -1 : 1, twist: rng.range(0.55, 0.9) * sector } : null;
  // Two sectors: player 0 starts on the left, turned a little by the seed; opposite sides are always alike.
  // Four starts go in the corners (#456): two at the ends of a wide map won twice as many bot matches as two
  // in the middle of its long sides. They take no turn: any brings one pair nearer the middle again.
  // Other counts have no even places on a wide ellipse, so they stand on a circle (`round`, below). Six turn a
  // quarter sector, so none sits at an end with the spare ground behind it. The draw stays, so later ones don't shift.
  const turn = rng.range(-0.15, 0.15);
  const round = P !== 2 && P !== 4;
  const base = PI + (P === 2 ? turn : P === 4 ? 0.5 : P === 6 ? 0.25 : 0) * sector;
  // A team's starts (#409): side by side, closer than a sector each apart, so the team holds one side.
  const tight = m > 1 ? rng.range(0.5, 0.7) : 0;
  const slots = Array.from({ length: m }, (_, j) => (j - (m - 1) / 2) * tight * (sector / m));
  const ax = w * 0.5 * 0.88 * rng.range(0.96, 1.04), ay = h * 0.5 * 0.84 * rng.range(0.96, 1.04);
  // The starts farthest from the middle win most (#456), so `round` puts them all as far from it: a circle as
  // wide as the map's height allows. Only the ground beyond the starts stretches, to fill a wide map.
  let R = 0;
  if (round) {
    let top = 0;
    for (let k = 0; k < P; k++) for (const a of slots) top = Math.max(top, Math.abs(dsin(base + a + k * sector)));
    R = Math.min(ax, ay / top);
  }
  /** how much faster the ground beyond the starts runs outward, by direction */
  const stretch = (c: number, s: number) => Math.max(0, 1 / Math.sqrt((c / ax) ** 2 + (s / ay) ** 2) - R) / (1 - capR);
  const pos = (r: number, a: number): [number, number] => {
    const c = dcos(a), s = dsin(a);
    if (!round) return [cx + c * r * ax, cy + s * r * ay];
    const d = r * R + (r > capR ? (r - capR) * stretch(c, s) : 0);
    return [cx + c * d, cy + s * d];
  };
  /** pos's inverse: polar radius and angle from `base`, in [-PI, PI) */
  const polarOf = (x: number, y: number): [number, number] => {
    const u = (x - cx) / (round ? 1 : ax), v = (y - cy) / (round ? 1 : ay);
    let a = datan2(v, u) - base;
    a -= TAU * Math.floor((a + PI) / TAU);
    const d = Math.sqrt(u * u + v * v);
    if (!round) return [d, a];
    if (d <= capR * R) return [d / R, a];
    const k = stretch(u / d, v / d);
    return [(d + capR * k) / (R + k), a];
  };
  const steep = Math.max(stretch(1, 0), stretch(0, 1));
  const knee: Frame['knee'] = round ? { r: capR, inner: R, outer: R + steep, wide: 1.1 * R + (1.1 - capR) * steep } : null;
  const ctx: LayoutCtx = { sector, capR, unit: Math.min(w * 0.44, h * 0.42), river: form === 'river', base };
  const minDist = (p.size === 'small' ? 100 : 110) * spacing;
  const islands = form === 'islands';
  // Warrens: grow the caverns first, so nests can spread through them out to the edges.
  const caverns = cp?.mode === 'ca' ? fieldGrid(new Rng(p.seed ^ 0x2c4a77), cp, { sector, pos, w, h, knee }) : null;
  const hollows: number[] = [];
  if (caverns) {
    // Cells well inside a cavern: open, with most of their neighbors open too.
    const { rows, cols, rock } = caverns;
    for (let i = 1; i < rows - 1; i++) {
      for (let j = 0; j < cols; j++) {
        if (rock[i * cols + j]) continue;
        let n = 0;
        for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) n += rock[(i + di) * cols + ((j + dj + cols) % cols)] ? 0 : 1;
        if (n >= 8) hollows.push(i * cols + j);
      }
    }
  }
  // Gulfs: on some maps, empty ground in every sector that nests stay out of
  // (a packed core with an empty rim, or pockets with gulfs between).
  const gulfs: [number, number, number][] = [];
  if (rng.next() < 0.35 && !islands && !caverns) {
    const n = 1 + rng.int(2);
    for (let tries = 0; tries < 20 && gulfs.length < n; tries++) {
      const r = rng.range(0.35, 0.85), da = rng.range(-0.45, 0.45) * sector, R = rng.range(90, 160) * (bigMap(p.size) ? 1.15 : 1);
      const [gx, gy] = pos(r, base + da);
      // Never over a start, the middle, or a natural expansion.
      if (slots.some((a) => { const [kx, ky] = pos(capR, base + a); return (gx - kx) ** 2 + (gy - ky) ** 2 < (R + 140) ** 2; }) || (gx - cx) ** 2 + (gy - cy) ** 2 < (R + 60) ** 2) continue;
      gulfs.push([gx, gy, R]);
    }
  }
  const inGulf = (x: number, y: number) => gulfs.some(([gx, gy, R]) => (gx - x) ** 2 + (gy - y) ** 2 < R * R);

  const ac: AttemptCtx = { P, players, slots, order, sector, base, capR, pos, L, ring, cx, cy, w, h, islands, form, size: p.size, ctx, perSector, minDist, caverns, hollows, arm, weights, inGulf, band: crowd ? bandNests(perSector) : 0 };

  // The ellipse stretches each sector differently, so with 3+ players one
  // start can end up with nearer expansions. Try a few and keep the fairest.
  let best = attempt(rng, ac), bestSpread = expansionSpread(best.nests, caps, m);
  for (let k = 0; k < 6 && bestSpread > 1.08; k++) {
    const next = attempt(new Rng(rng.int(0x7fffffff)), ac);
    const spread = expansionSpread(next.nests, caps, m);
    if (spread < bestSpread) {
      best = next;
      bestSpread = spread;
    }
  }
  const { nests, polar, isl } = best;

  // Terrain gets its own stream so tuning it never reshuffles the nests.
  const frame: Frame = { w, h, P, m, caps, sector, base, pos, polarOf, knee, nests, polar, size: p.size, centerCrystal: L.center === 'crystal' && !ring, form, arm, unit: ctx.unit, islands: isl, caverns, density };
  const terrain = generateTerrain(new Rng(p.seed ^ 0x7e4a1c), tp, cp, frame);
  const events = generateEvents(new Rng(p.seed ^ 0x3c9d17), eventParams(p.events), terrain, frame);
  const spec: MapSpec = { width: w, height: h, nests, terrain, events, layout, aspect: w / h, density, form, topology: cp?.topology, fill };
  // A fortress goes up last, on its own stream: the rest is the same map.
  // Every wild-swarm spawn must reach it too (Hold the line's waves come from them).
  // Co-op Hold the line (#228) walls in every defender, each on a stream of its own.
  const forts = p.fortress === undefined ? [] : typeof p.fortress === 'number' ? [p.fortress] : p.fortress;
  // Earlier fortresses' walls are kept when a later one clears its ground.
  const built = new Set<object>();
  forts.forEach((f, i) => {
    const before = new Set<object>(spec.terrain.walls);
    const info = fortify(spec, f, p.size, new Rng((p.seed ^ 0x51f0a7) + i * 7919), events.swarmSpawns, built) ?? undefined;
    for (const c of spec.terrain.walls) if (!before.has(c)) built.add(c);
    if (i === 0) spec.fortress = info;
  });
  if (p.keys) markKeys(spec, caps, p.keys);
  // Fixed gates (#408) last: their front ends seek the key nests, and they need the finished terrain.
  if (p.gates && gatesRolled(p.seed)) spec.gates = placeGates(spec, frame);
  return spec;
}
