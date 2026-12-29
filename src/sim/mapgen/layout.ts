// Where the nests go (#342): the layouts, the form and layout pickers, one
// placement attempt, the fairness measure between attempts, and key nests.
import { CAPITAL, KEYS, NestType } from '../constants';
import { PI, TAU, dcos, dsin } from '../mathx';
import type { Rng } from '../rng';
import { weightedIndex } from '../util';
import { islandDist, slotSpread, type Island, type Polar } from './frame';
import { shapeLayouts } from './shapes';
import { BAND, CROWDED_NO_LAYOUTS } from './crowded';
import type { FieldGrid } from './grids/polar';
import { CLASSIC_LAYOUTS, MAP_LAYOUTS, bigMap, minPerSector, type CaveParams, type MapForm, type MapLayout, type MapSize, type MapSpec, type NestSpec, type TerrainParams } from './params';

/**
 * The shapes a map can take (width over height), by player count: long maps
 * only for a 1v1, where both halves stay alike; with more players, extreme
 * shapes would stretch some sectors far more than others. Three starts stand on
 * a circle (#456), so a 1.6:1 map would only add empty ground at its ends.
 */
export const ASPECTS: Record<number, readonly number[]> = {
  2: [1, 1.3, 1.6, 2],
  3: [1, 1.3],
  4: [1, 1.3, 1.6],
  5: [1, 1.3],
  6: [1, 1.3],
};

/** odds of each layout when the seed picks one: Small and Medium keep to the first five (CLASSIC_LAYOUTS) */
const LAYOUT_ODDS: readonly number[] = [3, 2, 2, 2, 2];
/** Large and Giant (#409): sides only with even teams, strip only with two sides */
const BIG_ODDS = (teamed: boolean, two: boolean): readonly number[] => [3, 2, 2, 2, 2, teamed ? 3 : 0, two ? 2 : 0, 2, 2];

/** px an islands map keeps its neutral nests from a start: just past the turret's reach (CAPITAL.range) */
const START_REACH = CAPITAL.range + 8;

export interface LayoutCtx {
  sector: number;
  /** capital radius (fraction of the map ellipse) */
  capR: number;
  /** px per polar unit, roughly */
  unit: number;
  /** a river runs along the sector borders: keep pockets off them */
  river: boolean;
  /** player 0's start angle on the ellipse: `pos(r, base + a)` */
  base: number;
}

export interface LayoutSpec {
  center: 'hive2' | 'hive1' | 'crystal';
  /** 'one' natural expansion by each start, or 'pair': none or two small ones */
  naturals: 'one' | 'pair';
  /** scales the minimum spacing between nests */
  spacing: number;
  /** nests per sector beyond the size's default (tighter layouts fit more) */
  extra?: number;
  /** one sector per team, its players' starts side by side in it (#409); otherwise one per player */
  sides?: boolean;
  /** the map's shapes (width over height) with two sides; otherwise the usual ASPECTS */
  long?: readonly number[];
  /** rock between the nests on a walled open map, crossed by narrow paths (#409: hubs) */
  rocky?: boolean;
  /**
   * the open forms the seed may pick (#409; default all): spiral's arm would
   * replace the layout's own spread, and a ring's void or a river can split a
   * layout's pockets unevenly
   */
  forms?: readonly MapForm[];
  /** px no two nests come closer than, however crowded (#409: hubs packs its pockets) */
  minGap?: number;
  /** Set up one placement attempt; returns a sampler of candidate spots (radius, angle offset). */
  sampler: (rng: Rng, c: LayoutCtx) => () => [number, number];
}

export const LAYOUTS: Record<MapLayout, LayoutSpec> = {
  classic: {
    center: 'hive2',
    naturals: 'one',
    spacing: 1,
    sampler: (rng, c) => () => [rng.range(0.28, 1.0), rng.range(-0.46, 0.46) * c.sector],
  },
  open: {
    center: 'crystal',
    naturals: 'one',
    spacing: 1.05,
    sampler: (rng, c) => () => {
      const u = rng.next();
      return [1 - 0.6 * u * u, rng.range(-0.48, 0.48) * c.sector];
    },
  },
  core: {
    center: 'hive1',
    naturals: 'one',
    spacing: 0.9,
    sampler: (rng, c) => () => {
      const u = rng.next();
      return [0.22 + 0.6 * u * u, rng.range(-0.46, 0.46) * c.sector];
    },
  },
  clusters: {
    center: 'crystal',
    naturals: 'one',
    spacing: 0.72,
    extra: 1,
    sampler: (rng, c) => {
      // One pocket on each border between neighbors, filled from both sides,
      // so every border holds a dense contested cluster; open ground elsewhere.
      const r = rng.range(0.52, 0.72), a = (rng.next() < 0.5 ? -1 : 1) * (c.river ? 0.3 : 0.5) * c.sector;
      return () => {
        const off = rng.range(0.25, 1) * 120, t = rng.range(0, TAU);
        return [r + (off * dcos(t)) / c.unit, a + (off * dsin(t)) / c.unit / r];
      };
    },
  },
  lanes: {
    center: 'hive2',
    naturals: 'pair',
    spacing: 0.85,
    extra: 1,
    sampler: (rng, c) => {
      // Polar polylines out of the capital: one to the center, one or two to the neighbors.
      const side = rng.next() < 0.5 ? -1 : 1;
      const lanes: [number, number, number, number][] = [
        [c.capR, 0, 0.16, rng.range(-0.08, 0.08) * c.sector],
        [c.capR, 0, rng.range(0.5, 0.72), side * 0.5 * c.sector],
      ];
      return () => {
        const [r1, a1, r2, a2] = lanes[rng.int(lanes.length)];
        const t = rng.range(0.3, 1);
        return [r1 + (r2 - r1) * t + rng.range(-0.02, 0.02), a1 + (a2 - a1) * t + rng.range(-0.02, 0.02) * c.sector];
      };
    },
  },
  ...shapeLayouts((rng, c) => LAYOUTS.lanes.sampler(rng, c)),
};


/** A form that suits the map's caves and terrain, weighted. */
export function pickForm(rng: Rng, cp: CaveParams | null, tp: TerrainParams, only?: readonly MapForm[]): MapForm {
  const ok = (f: MapForm, o: number): number => (!only || only.includes(f) ? o : 0);
  const odds: [MapForm, number][] =
    cp?.mode === 'full'
      ? [['caves', 2], ['regions', 3], ['islands', 2], ['warrens', 2]]
      : cp?.mode === 'belt'
        ? [['classic', 3], ['spiral', ok('spiral', 2)]]
        : [
            ['classic', 3],
            ['ring', ok('ring', tp.walls > 0 || tp.rifts > 0 || tp.nebula > 0 ? 2 : 0)],
            ['river', ok('river', tp.walls > 0 || tp.rifts > 0 ? 3 : 0)],
            ['spiral', ok('spiral', 2)],
            ['islands', ok('islands', tp.rifts > 0 ? 2 : 0)],
          ];
  return odds[weightedIndex(rng, odds.map(([, o]) => o), 0)][0];
}

/**
 * `big`: Large or Giant; `teamed`: even teams, as teamSectors finds them; `two`: two sides (a 1v1, or two teams);
 * `crowd`: a crowded Giant map (#482), which skips CROWDED_NO_LAYOUTS.
 */
export function pickLayout(rng: Rng, big: boolean, teamed: boolean, two: boolean, crowd = false): MapLayout {
  if (!big) return CLASSIC_LAYOUTS[weightedIndex(rng, LAYOUT_ODDS, 0)];
  const odds = BIG_ODDS(teamed, two).map((o, i) => (crowd && CROWDED_NO_LAYOUTS.includes(MAP_LAYOUTS[i]) ? 0 : o));
  return MAP_LAYOUTS[weightedIndex(rng, odds, 0)];
}

function pickType(rng: Rng, weights: readonly number[]): number {
  return weightedIndex(rng, weights, NestType.Hive);
}

/** What one placement attempt reads from generateMap: the map's frame, its layout and the nest rules. */
export interface AttemptCtx {
  /** sectors */
  P: number;
  players: number;
  /** each start's angle in its sector (#409: several with a team to a sector; else just 0) */
  slots: readonly number[];
  /** the player at each start, sector by sector (start k * slots.length + j) */
  order: readonly number[];
  sector: number;
  base: number;
  capR: number;
  pos: (r: number, a: number) => [number, number];
  L: LayoutSpec;
  ring: boolean;
  cx: number;
  cy: number;
  w: number;
  h: number;
  islands: boolean;
  form: MapForm;
  size: MapSize;
  ctx: LayoutCtx;
  perSector: number;
  minDist: number;
  caverns: FieldGrid | null;
  hollows: number[];
  arm: { dir: number; twist: number } | null;
  weights: readonly number[];
  inGulf: (x: number, y: number) => boolean;
  /** nests each sector places in the band toward the middle first (#482: crowded Giant maps); 0 for none */
  band: number;
}

/** One placement attempt: all nests, in polar terms too. */
export function attempt(rng: Rng, c: AttemptCtx) {
  const { P, players, slots, order, sector, base, capR, pos, L, ring, cx, cy, w, h, islands, form, size, ctx, perSector, minDist, caverns, hollows, arm, weights, inGulf, band } = c;
  const m = slots.length;
  /** the angle each start has to itself: its sector's, split among its team (#409) */
  const cell = sector / m;
  const nests: NestSpec[] = [];
  /** where each nest sits in polar terms: radius, angle from `base`, sector */
  const polar: Polar[] = [];
  for (let k = 0; k < P; k++) {
    for (let j = 0; j < m; j++) {
      const i = k * m + j;
      const [x, y] = pos(capR, base + slots[j] + k * sector);
      nests.push({ x, y, type: NestType.Hive, level: 1, player: i < players ? order[i] : -1, garrison: i < players ? 0 : 8 });
      polar.push({ r: capR, a: slots[j] + k * sector, sec: k });
    }
  }
  if (L.center !== 'crystal' && !ring) {
    const big = L.center === 'hive2';
    nests.push({ x: cx, y: cy, type: NestType.Hive, level: big ? 2 : 1, player: -1, garrison: big ? 14 + P * 2 : 8 + P });
    polar.push({ r: 0, a: 0, sec: 0 });
  }

  // Islands: the home island round the start, one in the middle if there's
  // a center nest, and more spread through the sector with sea between.
  // The home island is big enough to hold nests out of the start's reach (nests go up to 0.8 of the way to its edge).
  const home = (START_REACH * 1.5) / ctx.unit;
  const isl: Island[] | null = islands ? slots.map((a) => ({ r: capR, a, R: Math.max(home, rng.range(0.22, 0.27)) })) : null;
  if (isl) {
    if (L.center !== 'crystal' && !ring) isl.push({ r: 0, a: 0, R: rng.range(0.18, 0.24) });
    const want = isl.length + Math.max(1, Math.min(4, Math.round((perSector - 1) / 2)));
    const gap = (70 * (bigMap(size) ? 1.15 : 1)) / ctx.unit;
    const put = (min: number, max: number, sea: number) => {
      const R = rng.range(min, max), r = rng.range(0.32, 1.0), a = rng.range(-0.42, 0.42) * sector;
      // Clear of the others (and of its own copies next door), with sea between.
      if (isl.some((o) => islandDist(o, r, a, sector) < o.R + R + sea)) return;
      if (r * Math.min(1, sector) < R + sea / 2) return;
      isl.push({ r, a, R });
    };
    const bare = isl.length;
    for (let tries = 0; tries < 80 && isl.length < want; tries++) put(0.19, 0.26, gap);
    // A home island that holds its nests off the start (above) can leave a small map no room for another:
    // smaller ones then, nearer by, so there is still ground between the players to fight over (#456).
    // With 5 or more starts most maps never had room, and their nests sit close enough as it is.
    for (let tries = 0; tries < 200 && P < 5 && isl.length === bare; tries++) put(0.12, 0.17, gap * 0.6);
  }

  /** `tight` < 1 lets a crowded sector squeeze its last nests in. */
  const fits = (r: number, da: number, tight = 1) => {
    // A ring keeps its middle clear for the void; warrens reach out into the caverns.
    if (r < (ring ? 0.42 : 0.12) || r > (caverns ? 1.16 : 1.02)) return false;
    // A river keeps its banks clear: nests stay off the sector borders.
    if (form === 'river' && 0.5 * sector - Math.abs(da) < 75 / (r * ctx.unit)) return false;
    // Islands pack their nests close, but never closer than 70 px.
    const md = Math.max(L.minGap ?? 0, isl ? Math.max(70, minDist * tight * 0.72) : minDist * tight);
    // ...and never in a start's reach: its dots and the guards would shoot each other from the first second.
    // About 1 islands match in 20 never got going, everyone stuck on one nest with a dot or two (#456).
    const ms = isl ? Math.max(md, START_REACH) : md;
    for (let k = 0; k < P; k++) {
      const [x, y] = pos(r, base + da + k * sector);
      if (x < 60 || x > w - 60 || y < 60 || y > h - 60) return false;
      for (const [i, n] of nests.entries()) {
        const far = i < P * m ? ms : md;
        if ((n.x - x) ** 2 + (n.y - y) ** 2 < far * far) return false;
      }
    }
    // Clear of the open middle, kept for its crystal.
    if (L.center === 'crystal' && !ring && (pos(r, base + da)[0] - cx) ** 2 + (pos(r, base + da)[1] - cy) ** 2 < 90 * 90) return false;
    return true;
  };
  const place = (r: number, da: number, type: number, level: number, garrison: number) => {
    for (let k = 0; k < P; k++) {
      const [x, y] = pos(r, base + da + k * sector);
      nests.push({ x, y, type, level, player: -1, garrison });
      polar.push({ r, a: da + k * sector, sec: k });
    }
  };

  // Keep the mix varied: at most one Bastion and two of any other type per
  // start, so a seed can't produce a map that is mostly turrets.
  const typeCount = new Map<number, number>();
  const allowed = (t: number) => (typeCount.get(t) ?? 0) < (t === NestType.Bastion ? 1 : 2) * m;

  let placed = 0;
  if (isl || caverns) {
    // Islands and warrens place every nest with their own sampler below.
  } else if (L.naturals === 'one') {
    // A cheap "natural expansion" right next to each start: Hive, Forge or Spire.
    const naturalType = rng.pick([NestType.Hive, NestType.Forge, NestType.Spire]);
    for (const a0 of slots) {
      for (let tries = 0; tries < 40; tries++) {
        const da = a0 + (rng.next() < 0.5 ? -1 : 1) * rng.range(0.12, 0.28) * cell;
        const r = capR - rng.range(0.18, 0.31);
        if (fits(r, da)) {
          place(r, da, naturalType, 1, naturalType === NestType.Forge ? 6 : 4);
          typeCount.set(naturalType, (typeCount.get(naturalType) ?? 0) + 1);
          placed++;
          break;
        }
      }
    }
  } else if (rng.next() < 0.5) {
    // Two small Hives flanking the start, or none at all.
    for (const a0 of slots) {
      for (const side of [-1, 1]) {
        for (let tries = 0; tries < 30; tries++) {
          const da = a0 + side * rng.range(0.14, 0.26) * cell;
          const r = capR - rng.range(0.16, 0.28);
          if (fits(r, da)) {
            place(r, da, NestType.Hive, 1, 3);
            typeCount.set(NestType.Hive, (typeCount.get(NestType.Hive) ?? 0) + 1);
            placed++;
            break;
          }
        }
      }
    }
  }

  const sample = isl
    ? () => {
        // Anywhere on one of the islands.
        const o = isl[rng.int(isl.length)];
        const rr = Math.sqrt(rng.next()) * o.R * 0.8, t = rng.range(-PI, PI);
        if (o.r === 0) return [Math.max(0.13, rr), rng.range(-0.5, 0.5) * sector] as [number, number];
        return [o.r + rr * dcos(t), o.a + (rr * dsin(t)) / Math.max(o.r, 0.25)] as [number, number];
      }
    : caverns && hollows.length
    ? () => {
        // Deep in a cavern, weighted by area (outer cells are bigger).
        for (;;) {
          const k = hollows[rng.int(hollows.length)];
          const r = caverns.rAt(Math.floor(k / caverns.cols));
          if (rng.next() * 1.2 < r) return [r, caverns.aAt(k % caverns.cols)] as [number, number];
        }
      }
    : arm
    ? () => {
        // Along the arm, a little either side of it.
        const t = rng.next();
        return [0.24 + 0.76 * t + rng.range(-0.04, 0.04), arm.dir * arm.twist * (0.5 - t) + rng.range(-0.06, 0.06) * sector] as [number, number];
      }
    : L.sampler(rng, ctx);
  const put = (r: number, da: number) => {
    let type = pickType(rng, weights);
    for (let k = 0; k < 6 && !allowed(type); k++) type = pickType(rng, weights);
    if (!allowed(type)) type = [NestType.Forge, NestType.Spire, NestType.Swift, NestType.Hive].find(allowed) ?? NestType.Hive;
    typeCount.set(type, (typeCount.get(type) ?? 0) + 1);
    const level = rng.next() < 0.15 ? 2 : 1;
    let g = Math.round(4 + (1 - Math.min(1, r)) * 9 + rng.int(4) + (level - 1) * 6);
    if (type === NestType.Bastion) g = Math.round(g * 0.6);
    if (type === NestType.Forge) g += 2;
    place(r, da, type, level, g);
    placed++;
  };
  // Crowded Giant maps (#482): part of the sector goes in the band toward the
  // middle before the layout's own spread, so every start has ground inward.
  // Islands and warrens keep their own spread.
  if (band && !isl && !caverns) {
    const goal = Math.min(perSector, placed + band);
    for (let tries = 0; tries < 200 && placed < goal; tries++) {
      const r = rng.range(BAND.r[0], BAND.r[1]), da = rng.range(-0.46, 0.46) * sector;
      if (fits(r, da) && !inGulf(...pos(r, base + da))) put(r, da);
    }
  }
  for (let tries = 0; tries < 400 && placed < perSector; tries++) {
    const [r, da] = sample();
    // Late tries ignore the gulfs and squeeze closer, so a crowded sector still fills.
    if (!fits(r, da, tries < 300 ? 1 : 0.8) || (tries < 300 && inGulf(...pos(r, base + da)))) continue;
    put(r, da);
  }
  // A Giant sector the layout's sampler left short (#389: its narrow bands
  // and arms can't fill a big sector) takes the rest from anywhere in it.
  const floor = isl || caverns ? 0 : minPerSector(size, perSector);
  for (let tries = 0; tries < 600 && placed < floor; tries++) {
    const r = rng.range(0.22, 1.0), da = rng.range(-0.46, 0.46) * sector;
    if (fits(r, da, 0.8)) put(r, da);
  }
  return { nests, polar, isl };
}
/**
 * Key nests (#87): `count` neutral nests, each as far as it can be from the
 * nearest start (so nobody's natural expansion is one), at least KEYS.apart
 * from each other. Where that doesn't fit them all (#232: up to seven), they're
 * spread instead: each next one the nest farthest from every start and every
 * key nest already picked. Their guards are KEYS.garrison times the usual.
 */
export function markKeys(spec: MapSpec, P: number, count: number): void {
  const caps = spec.nests.slice(0, P);
  const d2 = (a: NestSpec, b: NestSpec) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  const fromStarts = (n: NestSpec) => Math.min(...caps.map((c) => d2(c, n)));
  const pool = spec.nests
    .map((n, i) => ({ n, i, d: fromStarts(n) }))
    .filter((c) => c.n.player < 0)
    .sort((a, b) => b.d - a.d || a.i - b.i);
  let picked: NestSpec[] = [];
  for (const c of pool) {
    if (picked.length >= count) break;
    if (!picked.some((k) => d2(k, c.n) < KEYS.apart * KEYS.apart)) picked.push(c.n);
  }
  if (picked.length < count) {
    // Spread them: farthest from every start and every key nest so far.
    picked = [];
    const near = pool.map((c) => c.d);
    while (picked.length < Math.min(count, pool.length)) {
      let best = -1;
      for (let j = 0; j < pool.length; j++) if (!picked.includes(pool[j].n) && (best < 0 || near[j] > near[best])) best = j;
      const k = pool[best].n;
      picked.push(k);
      pool.forEach((c, j) => (near[j] = Math.min(near[j], d2(c.n, k))));
    }
  }
  for (const k of picked) {
    k.key = true;
    k.garrison = Math.round(k.garrison * KEYS.garrison);
  }
}

/**
 * How unevenly the starts are served: each capital's walk (straight line) to
 * its 3 nearest neutral nests, as max over min across capitals. `m`: capitals
 * per sector (#409); only those the rotation maps onto each other are compared.
 */
export function expansionSpread(nests: readonly NestSpec[], P: number, m = 1): number {
  const reach: number[] = [];
  for (let k = 0; k < P; k++) {
    const c = nests[k];
    const d = nests
      .filter((n, i) => i >= P && n.player < 0)
      .map((n) => Math.sqrt((n.x - c.x) ** 2 + (n.y - c.y) ** 2))
      .sort((a, b) => a - b);
    reach.push(d.slice(0, 3).reduce((s, v) => s + v, 0));
  }
  return m === 1 ? Math.max(...reach) / Math.max(1, Math.min(...reach)) : slotSpread(reach, m);
}
