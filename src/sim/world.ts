import { ALL_NEST_TYPES, LEVEL, MAX_UNITS, NEUTRAL, NEUTRAL_TEAM, NUM_FACTIONS, UNIT_STATS } from './constants';
import { Rng } from './rng';
import { defaultMods, type FactionMods } from './mods';
import { Grid } from './spatial';
import { Terrain, emptyTerrain, type TerrainSpec } from './terrain';
import type { EventSpec } from './mapgen';
import type { Bot } from './ai/bot';
import type { Ping } from './pings';
import type { Gate } from './gates';
import type { Wall } from './walls';
import type { EchoState } from './echoes';
import { paceOf } from './playtest';
import { rulesOf, type Rules } from './rules';

export interface Nest {
  id: number;
  x: number;
  y: number;
  r: number;
  type: number;
  /** owning faction, -1 = unowned (neutralized) */
  owner: number;
  level: number;
  /** 0..1 control of `controller` (== owner once captured) */
  control: number;
  controller: number;
  spawnAcc: number;
  rallyX: number;
  rallyY: number;
  feedProgress: number;
  feedIncoming: number;
  /** tick of the last spawn, for render pulses */
  lastSpawn: number;
  /** true while hostile units stand on it */
  contested: boolean;
  /** tick until which a Lockdown stops spawning and control recovery */
  lockedUntil: number;
  /** who cast the Lockdown (Siphon), or -1 */
  lockedBy?: number;
  /** a player's starting nest: built-in turret + stronger home armor */
  capital: boolean;
  /** neutral guards this nest regrows toward (living-map events) */
  garrison: number;
  /** last tick anyone stood on it (unowned nests go wild again when left alone) */
  visited: number;
  /**
   * The player who last held it, while it's unowned (#460). Only set under
   * LEVEL.handover 'capture'; with it off, nests snapshot as they did before.
   */
  heldBy?: number;
  /**
   * The last tick a Spear sieged it (#468): it doesn't recover control the
   * tick after. Unset until a siege, so nests snapshot as they did before.
   */
  siegedAt?: number;
}

export interface FactionStats {
  spawned: number;
  kills: number;
  lost: number;
  captured: number;
  peak: number;
}

export interface Faction {
  id: number;
  active: boolean;
  team: number;
  human: boolean;
  energy: number;
  eliminated: boolean;
  eliminatedTick: number;
  /** gave up (#291); also eliminated */
  resigned: boolean;
  prodMult: number;
  /** hard army limit on top of supply (tutorial opponents); 0 = none */
  unitCap: number;
  /**
   * Bitmask of nest types this faction may use (bit = NestType). A locked type
   * still captures, but spawns Swarmers and grants no power (campaign unlocks).
   */
  nestTypes: number;
  /** campaign rewards and the like; identity by default (see mods.ts) */
  mods: FactionMods;
  /**
   * Doctrine (#461): the nest type whose strain this faction's kind gets, or
   * -1. Derived each tick in doctrine.ts; unset while doctrine is off, so
   * factions snapshot as they did before.
   */
  doctrine?: number;
  stats: FactionStats;
}

export type FxType =
  | 'capture'
  | 'neutralize'
  | 'levelup'
  | 'leveldown'
  /** Attune (#461): faction `f` retyped nest `nest` (its id); `prev` is the type it had */
  | 'attune'
  /** a start retyped (#514): `r` is its new radius */
  | 'retype'
  | 'nova'
  | 'surge'
  | 'upgradeFail'
  | 'eliminated'
  | 'absorb'
  | 'escalation'
  | 'fortify'
  | 'barrage'
  | 'barrageHit'
  | 'blink'
  | 'lockdown'
  | 'crystal'
  | 'swarmSpawn'
  | 'dropIncoming'
  | 'dropTaken'
  | 'colossusSpawn'
  | 'colossusDown'
  | 'stomp'
  | 'domStart'
  | 'domBreak'
  | 'bloomSwarm'
  | 'surgeWarn'
  | 'bloomSurge'
  | 'heartWindup'
  | 'heartPulse'
  | 'heartPhase'
  | 'heartDown'
  | 'siegeWave'
  | 'capitalLost'
  | 'capitalRetaken'
  | 'boonOffer'
  | 'boonTaken'
  /** co-op (#228): a boon drops for faction `f`; `prev` is its index in the boon list */
  | 'boonDrop'
  | 'swarmCall'
  /** Warp (#407): gate `nest` (its id) cast by `f`: entry (x0, y0), exit (x, y) */
  | 'warp'
  /** gate `nest` opened */
  | 'warpOpen'
  /** `r` dots came through gate `nest` this tick: exit (x, y), entry (x0, y0) */
  | 'warpPass'
  /** gate `nest` closed: exit (x, y), entry (x0, y0) */
  | 'warpClose'
  | 'warpTake'
  /** a dot came out of gate `nest`: where it landed (x, y), from the exit (x0, y0) */
  | 'warpLand'
  /** Drawn walls (#534): faction `f` drew wall `nest` (its id) of `r` posts, centred at (x, y) */
  | 'wall'
  /** segment `r` of faction `f`'s wall `nest` was raised, or broken: its middle at (x, y) */
  | 'wallUp'
  | 'wallBreak'
  /** Echoes (#443): faction `f`'s Echo rises at (x, y) */
  | 'echoRise'
  /** faction `f`'s Echo voted for the drop spot (x, y) where a drop is coming in */
  | 'attuned'
  /** the command at index `r` of this tick's list did nothing; `nest` is its reason (an index into REJECTS) */
  | 'cmdFail';

export interface SurgeState {
  /** ticks: the warning, then the first wave; waves after it come `every` apart */
  warnAt: number;
  next: number;
  every: number;
  size: number;
  grow: number;
  swarms: number;
  wave: number;
}

export interface FxEvent {
  type: FxType;
  x: number;
  y: number;
  /** faction responsible */
  f: number;
  r: number;
  nest: number;
  /** previous owner, for capture/neutralize */
  prev: number;
  /** origin, for blink */
  x0: number;
  y0: number;
}

export interface Barrage {
  x: number;
  y: number;
  owner: number;
  /** tick the strike lands */
  impact: number;
  /** blast radius (bigger from a level-3 Spire) */
  r: number;
  /** the nest it was launched from, and when */
  x0: number;
  y0: number;
  t0: number;
  /** share of the usual damage budget (Cluster, Scorch) */
  budget?: number;
}

/** Scorch (#60): ground still burning after a Barrage. */
export interface Burn {
  x: number;
  y: number;
  r: number;
  owner: number;
  until: number;
}

/** An energy crystal; `holder` is the faction charging from it, or -1. */
export interface Crystal {
  x: number;
  y: number;
  r: number;
  /** energy rate multiple */
  value: number;
  holder: number;
  /** last faction to hold it, so passers-by don't re-announce it */
  last: number;
}

/** A supply drop: lands after a telegraph, then the only team on it fills `progress`. */
export interface Drop {
  x: number;
  y: number;
  lands: number;
  expires: number;
  /** 0..1, owned by `holder` (faction), -1 = nobody yet */
  progress: number;
  holder: number;
}

/** A wild swarm: neutral units hunting the biggest army nearby. */
export interface Swarm {
  uids: number[];
  tx: number;
  ty: number;
  /** a siege wave (#67): it hunts this team (#228), whatever else is near: its nearest capital, or (raiders) its nearest other nest */
  hunt?: number;
  raid?: boolean;
}

/** A Colossus walking its path; `leg` is the waypoint it heads for. */
export interface Colossus {
  uid: number;
  path: [number, number][];
  leg: number;
  maxHp: number;
  /** a siege Colossus (#67): at the end of its path it stays, rather than walking off */
  stay?: boolean;
}

/** Runtime state of the map's events (schedule in `spec.params`). */
export interface EventState {
  spec: EventSpec;
  rng: Rng;
  nextSwarm: number;
  nextDrop: number;
  swarmCount: number;
  dropCount: number;
  swarms: Swarm[];
  drops: Drop[];
  colossi: Colossus[];
}

export const WILD_SWARM = 1;
export const WILD_COLOSSUS = 2;
/** the Bloom's heart: a rooted boss (campaign finale, see modes/heart.ts) */
export const WILD_HEART = 3;

/** How the finale ends: the heart alone, or the heart and then the rivals (Brutal). */
export type HeartRule = 'heart' | 'heart+rivals';

/** Hold the line (#67): the kinds of Bloom wave. */
export type WaveKind = 'swarm' | 'brutes' | 'spears' | 'raiders' | 'pincer' | 'colossus';

export interface Wave {
  /** tick it arrives */
  at: number;
  kind: WaveKind;
  /** units (a Colossus wave: its escort) */
  size: number;
  /** spawn indices (into SiegeState.spawns): two for a pincer */
  from: number[];
}

/** Hold the line (#67): hold your capital until `until`, against a schedule of waves. */
export interface SiegeState {
  until: number;
  waves: Wave[];
  /** the next wave to come (index) */
  next: number;
  /**
   * The defenders (#228: one in solo, up to four in a room, all on one team):
   * each faction, its capital nest, and the tick that capital fell (or -1).
   */
  defenders: Defender[];
  spawns: [number, number][];
  /** the field's nests (neutral at the start): each one the Bloom still holds makes the waves bigger */
  bloomNests: number[];
  /** a boon on offer between waves: pick one before `until`, or the first is taken for you */
  offer: { ids: BoonId[]; until: number } | null;
  /** when the next offer opens (tick), or -1 */
  offerAt: number;
  /** boons taken so far */
  boons: BoonId[];
  /** co-op (#228): boons dropped on the field instead of offered; whoever captures one gets it */
  drops: BoonDrop[];
}

/** A defender of the line (#228). */
export interface Defender {
  f: number;
  capital: number;
  lostAt: number;
  /** co-op: where this defender's boons drop, outside its walls (null in solo, or if there's no room) */
  drop: [number, number] | null;
}

/** A boon dropped on the field in co-op (#228): captured like a supply drop. */
export interface BoonDrop extends Drop {
  id: BoonId;
}

/** Holding the line (#67): what you can pick between waves. */
export type BoonId = 'reinforce' | 'production' | 'energy' | 'levels';

/** The Bloom's heart and its nests (campaign finale). */
export interface HeartState {
  uid: number;
  x: number;
  y: number;
  maxHp: number;
  strength: number;
  rule: HeartRule;
  /** 0, 1, 2: drops at 66% and 33% hp */
  phase: number;
  /** Bloom nests (ids): they release swarms while neutral and ward the heart */
  nests: number[];
  /** tick each Bloom nest next releases a swarm */
  nestNext: number[];
  nextPulse: number;
  /** tick the telegraphed pulse lands, or -1 */
  pulseAt: number;
  nextLob: number;
  nextCall: number;
  /** last tick an enemy was close */
  threat: number;
  /** wild swarms rally to the heart until this tick */
  recall: number;
  slain: boolean;
}

export const UNIT_FEEDING = 1;
/** Skirmish (#60): falling back to a nest to heal */
export const UNIT_RETREAT = 2;

/** Most samples a faction's `history` keeps: when full, every other one goes and sampling slows by half (#317). */
export const HISTORY_MAX = 1024;

/**
 * Seconds between history samples at match second `sec` (from 1): 1 up to
 * HISTORY_MAX, then doubling each time the history fills. A function of the
 * tick, not a World field: snapshots get no new field, and a match under
 * HISTORY_MAX seconds snapshots and hashes as before (#317).
 */
export function historyEvery(sec: number): number {
  let e = 1;
  while (sec > HISTORY_MAX * e) e *= 2;
  return e;
}

/**
 * Entire game state. Units live in structure-of-arrays typed arrays indexed
 * by slot; dead slots are recycled through `free`. `uid` is a stable id used
 * by commands, since slots get reused.
 */
/** A side of bots thinking of giving up (the `pace` rule, ai/bot/resign.ts). */
export interface Concede {
  team: number;
  /** the tick it fell too far behind; 0 when it isn't */
  since: number;
  /** players are being asked until this tick; 0 when they aren't */
  until: number;
  /** it may ask again from this tick */
  again: number;
  /** who said yes, and who said no */
  yes: number[];
  no: number[];
  /** its bots resign at their next think */
  granted: boolean;
}

/** Convert (convert.ts): the batch one nest is working on. */
export interface Convert {
  nest: number;
  p: number;
  /** the kind going in, and the kind promised to come out, whatever the nest makes by then */
  kind: number;
  out: number;
  /** the machine they walk into and come out of, just outside the nest */
  x: number;
  y: number;
  /** dots still walking there, as of the last nest update */
  coming: number;
  /** uids of dots called off to defend the nest: they turn round again once it is clear, unless given another order */
  back: number[];
  /** dots gone in, less the share of them already come out again: they use supply until then */
  inside: number;
  /** spawn time (s) banked and not yet come out as dots, and how much is worked off toward the next */
  bank: number;
  work: number;
}

export class World {
  tick = 0;
  readonly seed: number;
  readonly width: number;
  readonly height: number;
  readonly rng: Rng;

  /** high-water slot count; iterate 0..n and check alive */
  n = 0;
  count = 0;
  nextUid = 1;

  readonly x = new Float64Array(MAX_UNITS);
  readonly y = new Float64Array(MAX_UNITS);
  readonly px = new Float64Array(MAX_UNITS);
  readonly py = new Float64Array(MAX_UNITS);
  readonly vx = new Float64Array(MAX_UNITS);
  readonly vy = new Float64Array(MAX_UNITS);
  readonly hp = new Float64Array(MAX_UNITS);
  readonly dmg = new Float64Array(MAX_UNITS);
  /** damage taken multiplier this tick (home turf, Bastion aura) */
  readonly armor = new Float64Array(MAX_UNITS);
  /** order point and arrival radius */
  readonly ox = new Float64Array(MAX_UNITS);
  readonly oy = new Float64Array(MAX_UNITS);
  readonly arrive = new Float64Array(MAX_UNITS);
  /**
   * Arrived (#481): 1 once the unit has stopped at its order point, or against
   * a groupmate that has. Others in its group stop on meeting it, so a big
   * group packs out from the point instead of stopping at its spread radius.
   */
  readonly settled = new Uint8Array(MAX_UNITS);
  /** Drawn walls (#534): 1 while the unit holds a wall post in place (walls.ts) */
  readonly wallHold = new Uint8Array(MAX_UNITS);
  /** Drawn walls (#534): while the unit stands at its guard post behind a wall, 1 in the front row and 2 in the second (walls.ts) */
  readonly wallGuard = new Uint8Array(MAX_UNITS);
  /** Drawn walls (#534): 1 when a wall stopped the unit last step and it should break through (walls.ts) */
  readonly wallHit = new Uint8Array(MAX_UNITS);
  readonly owner = new Uint8Array(MAX_UNITS);
  readonly kind = new Uint8Array(MAX_UNITS);
  readonly alive = new Uint8Array(MAX_UNITS);
  readonly state = new Uint8Array(MAX_UNITS);
  readonly engaged = new Uint8Array(MAX_UNITS);
  readonly lastHit = new Int8Array(MAX_UNITS);
  /** the nest a UNIT_FEEDING unit walks to; -2 - its id for one going in to convert (convert.ts); else -1 */
  readonly feedNest = new Int16Array(MAX_UNITS);
  readonly uid = new Uint32Array(MAX_UNITS);
  readonly tgt = new Int32Array(MAX_UNITS);
  readonly tgtUid = new Uint32Array(MAX_UNITS);
  /** tick until which the unit is surged */
  readonly surge = new Int32Array(MAX_UNITS);
  /** tick until which the unit is fortified */
  readonly fortify = new Int32Array(MAX_UNITS);
  /** last unit that hit this one (slot + uid), for retaliation */
  readonly attacker = new Int32Array(MAX_UNITS);
  readonly attackerUid = new Uint32Array(MAX_UNITS);
  /** last tick this unit alerted its neighbors (rate limit) */
  readonly alertTick = new Int32Array(MAX_UNITS);
  /**
   * Outriders (#513): the nest a Raider has peeled off to, its id + 1, or 0.
   * While set, (ox, oy) is that nest and (outX, outY) with outAr is the order
   * it goes back to.
   */
  readonly outNest = new Int16Array(MAX_UNITS);
  readonly outX = new Float64Array(MAX_UNITS);
  readonly outY = new Float64Array(MAX_UNITS);
  readonly outAr = new Float64Array(MAX_UNITS);
  /** Elbow room (#511): short-range attackers that hit this unit last tick */
  readonly crowd = new Uint8Array(MAX_UNITS);
  /** ticks a Spear has had an enemy in reach, up to its aim time (PACE.trial.aim, #456) */
  readonly aim = new Uint8Array(MAX_UNITS);
  /** the way a Spear faces, a unit vector (facing.ts, PACE.spear, #456); 0 without the slower pace */
  readonly dirX = new Float64Array(MAX_UNITS);
  readonly dirY = new Float64Array(MAX_UNITS);
  /** nearby friendly Dots last tick (pack bonus) */
  readonly pack = new Uint8Array(MAX_UNITS);
  /** Swarm-call (#60): tick until which the unit is roused */
  readonly called = new Int32Array(MAX_UNITS);
  /** rift heat in ticks (#58): builds inside a rift, drains outside */
  readonly heat = new Uint8Array(MAX_UNITS);
  /** Echo (#60): a ghost's expiry tick, or 0 for a real unit */
  readonly ghost = new Int32Array(MAX_UNITS);
  /** Echo ghosts alive (most matches have none) */
  ghosts = 0;
  /** Phalanx (#60): nearby friendly Shields last tick */
  readonly guard = new Uint8Array(MAX_UNITS);
  /** spawned by a level-3 nest: extra HP */
  readonly vet = new Uint8Array(MAX_UNITS);
  /** neutral event units: WILD_SWARM, WILD_COLOSSUS or WILD_HEART, else 0 */
  readonly wild = new Uint8Array(MAX_UNITS);
  /** a campaign brood's starting unit (#134): its brood id + 1, else 0 */
  readonly brood = new Int32Array(MAX_UNITS);
  /**
   * Warp (#407): the gate this unit is walking into, or 0: its id going in at
   * end a, minus its id going in at end b. While set, (ox, oy) is the entry,
   * and (viaX, viaY) with viaArrive is the order it takes up at the far end
   * (viaArrive -1: hold where it comes out).
   */
  readonly via = new Int32Array(MAX_UNITS);
  readonly viaX = new Float64Array(MAX_UNITS);
  readonly viaY = new Float64Array(MAX_UNITS);
  readonly viaArrive = new Float64Array(MAX_UNITS);
  /**
   * Formation moves (#505, src/sim/formation.ts). `march` is the group's travel
   * pace (0: none) and `marchEnd` the tick its schedule reaches the lanes. It holds while the
   * order is still the lane (laneX, laneY) it was given: any other order
   * cancels it. (formX, formY) is the order point (a nest's centre for an
   * order onto it) and (faceX, faceY) the facing, so a repeated order keeps
   * its facing; a paced plain order has no facing (0, 0). All stay 0 with formations
   * off, and snapshots leave them out while they are (snapshot.ts SPARSE).
   */
  readonly march = new Float64Array(MAX_UNITS);
  readonly marchEnd = new Int32Array(MAX_UNITS);
  readonly laneX = new Float64Array(MAX_UNITS);
  readonly laneY = new Float64Array(MAX_UNITS);
  readonly formX = new Float64Array(MAX_UNITS);
  readonly formY = new Float64Array(MAX_UNITS);
  readonly faceX = new Float64Array(MAX_UNITS);
  readonly faceY = new Float64Array(MAX_UNITS);
  /** bound for a nest (#505): the arrival radius of the order onto it, taken once the march ends; 0 otherwise */
  readonly thenAr = new Float64Array(MAX_UNITS);

  readonly free: number[] = [];
  readonly uidToSlot = new Map<number, number>();

  readonly factions: Faction[] = [];
  readonly teamOf = new Int32Array(NUM_FACTIONS);
  readonly unitCount = new Int32Array(NUM_FACTIONS);
  nests: Nest[] = [];
  readonly grid: Grid;
  readonly terrain: Terrain;
  crystals: Crystal[] = [];
  /** living-map events, or null when they're off */
  events: EventState | null = null;
  /** the Bloom's heart (campaign finale), or null */
  heart: HeartState | null = null;
  /** a stronghold's citadel nest (#100): a human taking it wins; -1 if none */
  citadel = -1;
  /** key nests (#87): scoring on them wins; none outside campaign Domination */
  keys: number[] = [];
  /** key-nest score per team: one point per tick per key nest held uncontested */
  readonly keyScore = new Int32Array(NEUTRAL_TEAM + 1);
  /** key nests can't be taken before this tick */
  keySealUntil = 0;
  /** Conquest's late Bloom surge (#87), or null */
  bloomSurge: SurgeState | null = null;
  /** Hold the line (#67), or null */
  siege: SiegeState | null = null;
  bots: Bot[] = [];

  /** Swarm-call rings drawn this tick (combat.ts): per world, so restored or parallel worlds don't share it */
  callFxTick = -1;
  callFx = 0;

  /** attacker/target pairs this tick; attacker < 0 means nest -(a+1) */
  readonly beams = new Int32Array(MAX_UNITS * 2 + 512);
  beamCount = 0;
  /** x, y, owner, wild (1 for the Bloom's units: they burst into spores, #94); drained by the client */
  deaths: number[] = [];
  fx: FxEvent[] = [];
  /** pending Barrage strikes */
  barrages: Barrage[] = [];
  /** Scorch burns on the ground */
  burns: Burn[] = [];
  /** map pings and flags (#402), oldest first */
  pings: Ping[] = [];
  /** the next ping's id */
  pingSeq = 1;
  /** Echoes (#443): defeated players' wisps and the drop vote; null unless the room turned them on */
  echoes: EchoState | null = null;
  /** each player's ping limit (#402): see pingWait */
  readonly pingTat = new Int32Array(NUM_FACTIONS);
  /** Warp (#407): on for this match (Large and Giant maps; see createWorld) */
  warpOn = false;
  /** gates winding up or open, in id order (gates.ts) */
  gates: Gate[] = [];
  /**
   * Drawn walls (#534, walls.ts): absent until the first is drawn, so other
   * matches snapshot as before. `wallSeq` is the last id; `shelter` counts
   * each nest's ticks inside a closed ring. `wallHeld` and `wallSegs` are
   * rebuilt at every step's start, so snapshots skip them.
   */
  walls?: Wall[];
  /** the slower pace: sides of bots that see no way back, and the players' answers (ai/bot/resign.ts); absent until the first */
  concedes?: Concede[];
  /** Convert (convert.ts): batches under way, one a nest at most; absent until the first */
  converts?: Convert[];
  wallSeq?: number;
  shelter?: number[];
  /** wear a Shield took with it off a standing segment: [uid, hit points, tick last struck, ...]; its next segment starts from that */
  worn?: number[];
  /** units posted behind a wall by the `guard` order: [uid, post x, post y, wall id, row, ...]; absent until the first */
  guards?: number[];
  wallHeld: number[] = [];
  wallSegs: number[] = [];
  /** this step's strikes on walls, for the art: [attacker slot, x, y, ...]; never hashed */
  wallShots: number[] = [];
  /** the next gate's id */
  gateSeq = 1;
  /** the tick each player may open a gate again */
  readonly warpReady = new Int32Array(NUM_FACTIONS);

  /** share of nests a team must hold for DOMINATION.ticks to win */
  domShare = 0.7;
  /**
   * Team matches (#213): each team's own share, from its starting slice of the
   * map; 0 (FFA, or a share the setup fixed) means `domShare`.
   */
  readonly domShares = new Float64Array(NEUTRAL_TEAM + 1);
  over = false;
  winnerTeam = -1;
  /** no elimination or domination win (tutorial missions without an opponent) */
  endless = false;
  /** the opening (#235): through this tick the world waits, then the match starts */
  opening = 0;
  /** Choose your start (#514): the last tick a start pick is taken; 0 when the match has no picks. Set from the setup, so snapshots skip it. */
  startUntil = 0;
  /** Rulesets (#520): which #456 rules this match plays with. Set from the setup, so snapshots skip it. */
  rules: Rules = rulesOf(undefined);
  /** how the match ended */
  winReason: '' | 'elimination' | 'domination' | 'heart' | 'citadel' | 'held' | 'fallen' | 'resign' = '';
  /** consecutive ticks each team has held the domination share; with key nests, the team past KEYS.threat (its score) */
  readonly domTicks = new Int32Array(NEUTRAL_TEAM + 1);
  /**
   * per-faction unit counts for the end screen's chart, sampled every
   * `historyEvery(second)` seconds. Capped at HISTORY_MAX samples (#317):
   * an endless tutorial map would grow it forever.
   */
  readonly history: number[][] = [];

  constructor(seed: number, width: number, height: number, terrain: TerrainSpec = emptyTerrain(), fine = false) {
    this.seed = seed >>> 0;
    this.width = width;
    this.height = height;
    this.rng = new Rng(seed ^ 0x51f15e);
    this.grid = new Grid(width, height);
    this.terrain = new Terrain(terrain, width, height, fine);
    this.crystals = terrain.crystals.map((c) => ({ x: c.x, y: c.y, r: c.r, value: c.value ?? 1, holder: -1, last: -1 }));
    for (let f = 0; f < NUM_FACTIONS; f++) {
      this.factions.push({
        id: f,
        active: f === NEUTRAL,
        team: f === NEUTRAL ? NEUTRAL_TEAM : f,
        human: false,
        energy: 0,
        eliminated: false,
        eliminatedTick: 0,
        resigned: false,
        prodMult: 1,
        unitCap: 0,
        nestTypes: ALL_NEST_TYPES,
        mods: defaultMods(),
        stats: { spawned: 0, kills: 0, lost: 0, captured: 0, peak: 0 },
      });
      this.teamOf[f] = f === NEUTRAL ? NEUTRAL_TEAM : f;
      this.history.push([]);
    }
  }

  /** the share of nests `team` must hold to dominate */
  domShareOf(team: number): number {
    const share = (team >= 0 && this.domShares[team]) || this.domShare;
    return paceOf(this)?.winShare(this, share) ?? share;
  }

  /** how many nests `team` must hold to dominate */
  domNeed(team: number): number {
    return Math.ceil(this.nests.length * this.domShareOf(team));
  }

  setTeam(f: number, team: number): void {
    this.factions[f].team = team;
    this.teamOf[f] = team;
  }

  hostile(a: number, b: number): boolean {
    return this.teamOf[a] !== this.teamOf[b];
  }
}

/**
 * Where unit i's order sends it (#505). A formation order gives each unit a
 * lane beside or short of the point it was sent to; this is that point. Bots
 * and the proxy read it to ask "is this dot headed onto nest n?". With
 * formations off, (ox, oy).
 */
export function orderX(w: World, i: number): number {
  return w.laneX[i] !== 0 && w.laneX[i] === w.ox[i] && w.laneY[i] === w.oy[i] ? w.formX[i] : w.ox[i];
}
export function orderY(w: World, i: number): number {
  return w.laneX[i] !== 0 && w.laneX[i] === w.ox[i] && w.laneY[i] === w.oy[i] ? w.formY[i] : w.oy[i];
}

export function spawnUnit(
  w: World,
  owner: number,
  kind: number,
  x: number,
  y: number,
  ox: number,
  oy: number,
  arrive: number,
): number {
  if (w.count >= MAX_UNITS) return -1;
  const i = w.free.length > 0 ? w.free.pop()! : w.n++;
  w.x[i] = x;
  w.y[i] = y;
  w.px[i] = x;
  w.py[i] = y;
  w.vx[i] = 0;
  w.vy[i] = 0;
  w.hp[i] = UNIT_STATS[kind].hp * w.factions[owner].mods.kind[kind].hp;
  w.dmg[i] = 0;
  w.armor[i] = 1;
  w.ox[i] = ox;
  w.oy[i] = oy;
  w.arrive[i] = arrive;
  w.settled[i] = 0;
  w.wallHold[i] = 0;
  w.wallGuard[i] = 0;
  w.wallHit[i] = 0;
  w.march[i] = 0;
  w.laneX[i] = 0;
  w.owner[i] = owner;
  w.grid.touch(i, owner);
  w.kind[i] = kind;
  w.alive[i] = 1;
  w.state[i] = 0;
  w.engaged[i] = 0;
  w.lastHit[i] = -1;
  w.feedNest[i] = -1;
  w.tgt[i] = -1;
  w.tgtUid[i] = 0;
  w.surge[i] = 0;
  w.fortify[i] = 0;
  w.pack[i] = 0;
  w.crowd[i] = 0;
  w.aim[i] = 0;
  w.dirX[i] = 0;
  w.dirY[i] = 0;
  w.outNest[i] = 0;
  w.called[i] = 0;
  w.heat[i] = 0;
  w.guard[i] = 0;
  w.ghost[i] = 0;
  w.wild[i] = 0;
  w.brood[i] = 0;
  w.vet[i] = 0;
  w.via[i] = 0;
  w.attacker[i] = -1;
  w.attackerUid[i] = 0;
  w.alertTick[i] = -1000;
  const uid = w.nextUid++;
  w.uid[i] = uid;
  w.uidToSlot.set(uid, i);
  w.count++;
  w.unitCount[owner]++;
  return i;
}

/** A unit's full HP (it isn't stored: rebuilt from its kind, mods and veterancy). */
export function maxHp(w: World, i: number): number {
  const k = w.kind[i];
  return UNIT_STATS[k].hp * w.factions[w.owner[i]].mods.kind[k].hp * (w.vet[i] ? LEVEL.veteranHp : 1);
}

/**
 * A unit that takes orders and counts as army: alive, not walking off to feed
 * a nest, and not one of Echo's ghosts (#60).
 */
export function inArmy(w: World, i: number): boolean {
  return w.alive[i] === 1 && w.state[i] !== UNIT_FEEDING && !w.ghost[i];
}

export function removeUnit(w: World, i: number): void {
  if (!w.alive[i]) return;
  if (w.state[i] === UNIT_FEEDING) {
    const n = w.nests[w.feedNest[i]];
    if (n) n.feedIncoming--;
    w.state[i] = 0;
  }
  w.alive[i] = 0;
  w.uidToSlot.delete(w.uid[i]);
  w.free.push(i);
  w.count--;
  // Ghosts never counted toward the army (supply, elimination).
  if (w.ghost[i]) w.ghosts--;
  else w.unitCount[w.owner[i]]--;
}

export function pushFx(
  w: World,
  type: FxType,
  x: number,
  y: number,
  f: number,
  r = 0,
  nest = -1,
  prev = -1,
  x0 = 0,
  y0 = 0,
): void {
  w.fx.push({ type, x, y, f, r, nest, prev, x0, y0 });
}
