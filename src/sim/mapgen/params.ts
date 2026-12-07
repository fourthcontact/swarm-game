// What shapes a generated map (#342): sizes, the terrain, cave and event
// presets and their parsers, forms, layouts, and the MapSpec that comes out.
import type { FortressInfo } from '../modes/fortify';
import type { TerrainSpec } from '../terrain';

export type MapSize = 'small' | 'medium' | 'large' | 'giant';

/** Each size's reference map (its area, at 1.6:1) and nests per sector; the seed picks the actual shape (#98). */
export const MAP_SIZES: Record<MapSize, { w: number; h: number; perSector: number }> = {
  small: { w: 1300, h: 820, perSector: 3 },
  medium: { w: 1650, h: 1040, perSector: 4 },
  large: { w: 2100, h: 1320, perSector: 5 },
  // Twice Large's area (#389): 12 players get a 6-player Large map's ground each.
  giant: { w: 2970, h: 1870, perSector: 5 },
};

/**
 * A size's nests per sector, before the per-map roll. A Giant map keeps its
 * full house's density with fewer players (#389): its sectors grow as the
 * players drop, and so does what's in them.

 */
export function basePerSector(size: MapSize, players: number): number {
  const dims = MAP_SIZES[size];
  return size === 'giant' ? Math.round((dims.perSector * GIANT_FULL) / players) : dims.perSector;
}
/**
 * Fewest nests a sector may end with (#389): three quarters of what a Giant
 * one wants, so a seed whose layout can't fill a big sector isn't left empty.
 * Other sizes keep what their layout places.
 */
export function minPerSector(size: MapSize, perSector: number): number {
  return size === 'giant' ? Math.round(perSector * 0.75) : 0;
}
/** the player count a Giant map's perSector is set for */
const GIANT_FULL = 12;

/** Large and Giant share their terrain and spacing scales (#389): a Giant sector is about a Large one. */
export const bigMap = (size: MapSize) => size === 'large' || size === 'giant';

/**
 * How much of each terrain feature to place. 0 = none, 1 = standard; values
 * above 1 add more. Crystals count per sector.
 */
export interface TerrainParams {
  walls: number;
  nebula: number;
  rifts: number;
  crystals: number;
}

export type TerrainLevel = 'none' | 'light' | 'standard' | 'heavy';
export const TERRAIN_LEVELS: readonly TerrainLevel[] = ['none', 'light', 'standard', 'heavy'];

export const TERRAIN_PRESETS: Record<TerrainLevel, TerrainParams> = {
  none: { walls: 0, nebula: 0, rifts: 0, crystals: 0 },
  light: { walls: 0.6, nebula: 0.6, rifts: 0, crystals: 1 },
  standard: { walls: 1, nebula: 1, rifts: 1, crystals: 1 },
  heavy: { walls: 1.6, nebula: 1.4, rifts: 1.5, crystals: 1 },
};

/**
 * Cave layouts. 'full': the whole map is rock, with chambers around nests
 * and crystals joined by tunnels. 'belt': a ring of rock around the center,
 * crossed by the same tunnels; the rest of the map stays open.
 */
export interface CaveParams {
  /** 'noise' and 'ca' (#98): rock masses from a noise field or a cellular automaton, with the same chambers and tunnels cut through */
  mode: 'full' | 'belt' | 'noise' | 'ca';
  /** px of chamber around each nest */
  chamber: number;
  /** tunnel radius range, px */
  tunnel: [number, number];
  /** odds of each extra loop beyond the spanning tree (alternative routes) */
  loops: number;
  /** which chambers join (#98): a spanning tree (default), one hub, a single chain, or a tree with many loops */
  topology?: CaveTopology;
  /** wide tunnels' radius range, px; `choke` is the odds a tunnel is the narrow `tunnel` instead */
  wide?: [number, number];
  choke?: number;
  /** 'noise' mode: which noise, where it turns to rock, how big its features are, how much it's warped */
  field?: { kind: 'fbm' | 'ridged'; threshold: number; scale: number; warp: number };
}

export type CaveTopology = 'tree' | 'hub' | 'chain' | 'ring';

export type CaveLevel = 'off' | 'belt' | 'full';
export const CAVE_LEVELS: readonly CaveLevel[] = ['off', 'belt', 'full'];

export const CAVE_PRESETS: Record<CaveLevel, CaveParams | null> = {
  off: null,
  belt: { mode: 'belt', chamber: 30, tunnel: [24, 32], loops: 0.7 },
  full: { mode: 'full', chamber: 42, tunnel: [24, 34], loops: 0.8 },
};

export function caveParams(c: MapParams['caves']): CaveParams | null {
  if (!c) return null;
  return typeof c === 'string' ? CAVE_PRESETS[c] : c;
}

/** Neutral map events (seconds). null / empty / 0 turns one off. */
export interface EventParams {
  /** wild swarms: first arrival, then every `every`; size grows with escalation */
  swarm: { first: number; every: number; size: number } | null;
  /** supply drops */
  drop: { first: number; every: number } | null;
  /** Colossus arrival times */
  colossus: number[];
  /** seconds per regrown guard on neutral nests (0 = off) */
  regrow: number;
  /** the swarms are the Bloom's (campaign): their own cue */
  bloom?: boolean;
}

export type EventLevel = 'off' | 'calm' | 'normal' | 'wild';
export const EVENT_LEVELS: readonly EventLevel[] = ['off', 'calm', 'normal', 'wild'];

export const EVENT_PRESETS: Record<EventLevel, EventParams> = {
  off: { swarm: null, drop: null, colossus: [], regrow: 0 },
  calm: { swarm: { first: 200, every: 240, size: 22 }, drop: { first: 120, every: 150 }, colossus: [], regrow: 20 },
  normal: { swarm: { first: 150, every: 150, size: 25 }, drop: { first: 105, every: 120 }, colossus: [240], regrow: 12 },
  wild: { swarm: { first: 100, every: 90, size: 40 }, drop: { first: 75, every: 80 }, colossus: [200, 420], regrow: 7 },
};

export function eventParams(e: MapParams['events']): EventParams {
  if (!e) return EVENT_PRESETS.off;
  return typeof e === 'string' ? EVENT_PRESETS[e] : e;
}

/** Where events happen, decided with the map so every start is treated alike. */
export interface EventSpec {
  params: EventParams;
  /** on the borders between sectors, at the map edge: away from every capital */
  swarmSpawns: [number, number][];
  /** open ground about equally far (walking) from every capital */
  dropSpots: [number, number][];
  /** Colossus walks: entry, the middle, then out the opposite side */
  colossusPaths: [number, number][][];
}

/** Everything that shapes a generated map. Same params + seed = same map. */
export interface MapParams {
  seed: number;
  size: MapSize;
  players: number;
  terrain?: TerrainLevel | TerrainParams;
  /** cave layout preset or explicit params (default: open map) */
  caves?: CaveLevel | CaveParams;
  events?: EventLevel | EventParams;
  /** key nests to mark (#87: campaign Domination) */
  keys?: number;
  /** nests per player sector, including the natural expansion (default by size) */
  nestsPerSector?: number;
  /** relative odds of each nest type, indexed by NestType */
  typeWeights?: readonly number[];
  /** how nests are spread (default: picked by the seed) */
  layout?: MapLayout | 'random';
  /** these players' capitals are walled in: a warlord's stronghold (#100), or the defenders holding the line (#67, #228) */
  fortress?: number | readonly number[];
  /** the map's large-scale form (default: picked by the seed, to suit its terrain and caves) */
  form?: MapForm | 'random';
  /** what fills an open form (default: picked by the seed); cave forms ignore it, and noise replaces a cave belt */
  fill?: MapFill | 'random';
  /**
   * each player's team (#409), for the layouts that start teams together
   * (`sides`, `strip`). Without it, or with uneven teams, every player gets
   * a sector of their own.
   */
  teams?: readonly number[];
  /** a random layout is one of CLASSIC_LAYOUTS whatever the size (#409: the campaign's finale keeps its maps) */
  classicOnly?: boolean;
  /** place fixed warp gate pairs (#408): skirmish and room matches on Large and Giant maps */
  gates?: boolean;
}

/**
 * A fixed warp gate (#408): a pair of ends, each beside the nest it anchors
 * to. A team enters from an end whose nest it holds; the other end can be anyone's.
 */
export interface GateSpec {
  /** the nests the ends anchor to (indices into MapSpec.nests) */
  a: number;
  b: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

/**
 * A map's large-scale form (#98), on top of its layout:
 * - open maps: `classic` (scattered terrain), `ring` (a solid void in the
 *   middle), `river` (bands along the sector borders, crossed at fords),
 *   `spiral` (nests along a curving arm, walls between the arms);
 * - full caves: `caves` (as #15), `regions` (big chambers, each tunnel a wide
 *   opening or a choke, joined as a hub, ring, chain or tree), `islands`
 *   (small chambers on long narrow bridges), `warrens` (organic caverns grown
 *   by a cellular automaton).
 */
export type MapForm = 'classic' | 'ring' | 'river' | 'spiral' | 'caves' | 'regions' | 'islands' | 'warrens';
export const MAP_FORMS: readonly MapForm[] = ['classic', 'ring', 'river', 'spiral', 'caves', 'regions', 'islands', 'warrens'];
export const CAVE_FORMS: readonly MapForm[] = ['caves', 'regions', 'islands', 'warrens'];

/** What fills an open form between its nests (#98): scattered rocks, or rock masses from a warped noise field. */
export type MapFill = 'sprinkle' | 'noise';

export interface NestSpec {
  x: number;
  y: number;
  type: number;
  level: number;
  /** player index (into MatchSetup.players), or -1 for neutral */
  player: number;
  /** neutral: guards; player: starting army (0 = the default) */
  garrison: number;
  /** a player's nest is their capital unless this is false (hand-authored maps) */
  capital?: boolean;
  /** a key nest (#87): campaign Domination is won by scoring on them */
  key?: boolean;
}

export interface MapSpec {
  width: number;
  height: number;
  nests: NestSpec[];
  terrain: TerrainSpec;
  events: EventSpec;
  /** the layout a generated map used */
  layout?: MapLayout;
  /** a generated map's width over height (always ≥ 1: the camera turns it to fit the screen) */
  aspect?: number;
  /** a generated map's density, 0 (sparse: few nests, far apart, big) to 1 (packed) */
  density?: number;
  /** a generated map's large-scale form, and its caves' topology if any */
  form?: MapForm;
  topology?: CaveTopology;
  fill?: MapFill;
  /** a walled-in player's fortress, as it came out (#100, #67) */
  fortress?: FortressInfo;
  /** fixed warp gates (#408), every start's alike */
  gates?: GateSpec[];
}

/** Hive, Forge, Spire, Den, Bastion */
export const DEFAULT_TYPE_WEIGHTS: readonly number[] = [20, 22, 22, 18, 14];

export function terrainParams(t: MapParams['terrain']): TerrainParams {
  if (!t) return TERRAIN_PRESETS.none;
  return typeof t === 'string' ? TERRAIN_PRESETS[t] : t;
}

/**
 * How nests are spread over the map (#38). Every layout is still generated in
 * player 0's sector and rotated into the others, so starts stay symmetric.
 * - classic: a ring of nests around a strong center Hive
 * - open: no center nest (a contested crystal when the map has crystals), most nests out near the rim
 * - core: nests crowd toward the middle around a small center Hive
 * - clusters: a few tight pockets of nests with open ground between them
 * - lanes: nests strung along routes from each start to the center and the neighbors
 *
 * The rest (#409) change the map's shape, not just where its nests go:
 * - sides: each team starts together on its own side; one sector per team, not per player
 * - strip: sides on a long map, one team at each end, nests in lanes along it
 * - hubs: dense pockets of nests, rock between them crossed by narrow paths
 * - rim: an empty middle and a crowded edge
 */
export type MapLayout = 'classic' | 'open' | 'core' | 'clusters' | 'lanes' | 'sides' | 'strip' | 'hubs' | 'rim';
export const MAP_LAYOUTS: readonly MapLayout[] = ['classic', 'open', 'core', 'clusters', 'lanes', 'sides', 'strip', 'hubs', 'rim'];
/** the layouts before #409: what Small and Medium maps pick from when the seed picks */
export const CLASSIC_LAYOUTS: readonly MapLayout[] = ['classic', 'open', 'core', 'clusters', 'lanes'];
