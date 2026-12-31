/**
 * A scripted stand-in for the human player (#29, #37), for probes and the
 * campaign run sims. It plays the way the recordings show the owner playing:
 *
 * - Expand fast, moving one big blob (box-select everything).
 * - Hold at the front nest, inside turret cover, levelling it, with every
 *   nest rallied there.
 * - Punish: when an enemy wave reaches our territory, the whole blob answers
 *   it (after a human reaction time) with Surge, Fortify and Nova.
 * - Counter: once our army clearly outweighs the enemy's, push the weakest
 *   nearby enemy nest, and fall back to Hold if the push bleeds out.
 *
 * Recorded targets (scripts/death-split.ts on the recording builds): K/L about
 * 1.7-2; the human's losses split about 35% attacking, 36% defending, 19% at
 * neutral nests and 11% in the open, while bots lose about half theirs
 * attacking. The `skill` dial (0..1) scales it down toward a typical player.
 *
 * It only issues Commands from outside the sim, the way a client does, so it
 * plays any setup: 1v1, FFA, domination, and campaign battles.
 *
 * The recorded preset (PROXY_PRESETS.recorded, #457) plays like two later
 * recordings, where the owner expands about three times as fast as the
 * default proxy. Its knobs are off by default:
 * - `squad`/`squadShare`: neutral nests are taken by capture squads, the
 *   dots nearest the nest, while the rest of the army stays put. The default
 *   blob takes one nest at a time and walks the whole army to each.
 * - `rallyMove`: each order rallies the nests the group set off from to its
 *   target, so new dots stream to the front.
 * - `surgeMove`: Surge goes with each order into a fight.
 * - `cap`: no attack order moves more dots than this (the recordings: 93).
 * - `upgradeFrom`: no level-ups before then; the recordings expand first.
 */

import { barrageLaunch, feedNeed, hasPower, novaHits, surgeOrderCost, surgePick, type Command } from '../sim/commands';
import { orderCost } from '../sim/powerPrice';
import { Kind, LEVEL, MAX_LEVEL, NEST_KIND, NEUTRAL, NestType, POWER, START_PICK, TICK_HZ, UNIT_STATS, UPGRADE_COST, UPGRADE_PICK_RADIUS, WALLS, bastionTurret } from '../sim/constants';
import { TAU, dcos, dsin } from '../sim/mathx';
import { heartSlot, shieldedHeart, standingNests } from '../sim/modes/heart';
import { POWER_LOCK } from '../sim/mods';
import { supplyCap } from '../sim/nests';
import { convertSim } from '../sim/playtest';
import { sizeOf } from '../sim/rules';
import { queryRadius } from '../sim/spatial';
import { canPickStart } from '../sim/starts';
import { inArmy, orderX, orderY, type Nest, type World } from '../sim/world';

/** `goal` while assaulting the Bloom's heart (not a nest id) */
const HEART_GOAL = -2;
/** blob size at which the proxy goes for a stronghold's citadel... */
const CITADEL_BLOB = 60;
/**
 * Blob size at which the proxy marches on the finale's wards, then the heart.
 * At 45 a big starting army dove at a ward before it expanded, so a bigger
 * army won less often; at 75 it expands first, like a player (#274).
 */
export const WARD_BLOB = 75;
/** ...once it outnumbers the hostile units within CITADEL_R of it this many times over */
const CITADEL_EDGE = 1.5;
const CITADEL_R = 300;
/** Key nests (#87): worth this much more as a goal once open; while sealed, a little less (nobody can take them yet). */
const KEY_VALUE = 3;
const KEY_SEALED = 0.5;
/** hostile units this close to its capital send a sieged proxy home (#67) */
const SIEGE_ALARM = 380;

export interface ProxyKnobs {
  /** seconds between strategic decisions */
  every: number;
  /** seconds a held order is re-issued after, even if the goal didn't change */
  refresh: number;
  /** force over the defenders before taking a nest */
  margin: number;
  /** seconds before reacting to a nest under attack (recordings: 6-9 s) */
  react: number;
  /** enemy weight near one of our nests that counts as a wave */
  wave: number;
  /** push enemy nests only while our army outweighs the target's owner by this much */
  counter: number;
  /** abandon a push when the blob is down to this share of its size at the start */
  bleed: number;
  /** seconds between level-ups at most */
  upgradeEvery: number;
  /** seconds between powers of one kind at most */
  powerEvery: number;
  /** share of the army (the stragglers furthest from the blob) left out of orders */
  straggle: number;
  /** share of the enemy army near an enemy nest counted as its defense */
  scout: number;
  /** the same, for pushes made without the upper hand overall (border retakes, domination emergencies) */
  scoutBehind: number;
  /** enemy nests this close to one of ours are fair game without outweighing their owner */
  border: number;
  /** a detachment answering a wave is this many times its weight (plus 4) */
  defend: number;
  /** energy at which any fight gets a Surge (recordings bank about 55 after 30 s) */
  dumpAt: number;
  /** a rival this many nests short of the domination share becomes the main target */
  domWatch: number;
  /** in an FFA, how strongly to leave weaker rivals alone (0: no preference) */
  buffer: number;
  /**
   * Share of the army that moves as a second group with its own goal, for
   * measuring other plans against the blob (#457). 0: one blob.
   */
  split: number;
  /**
   * Share of the army detached to raid enemy nests while the blob fights,
   * Raiders first (#457). The detachment rejoins the blob while no enemy nest
   * is weak enough to take. 0: no detachment.
   */
  raid: number;
  /**
   * Outriders (#511 design note): the raiding detachment is exactly the
   * army's Raiders, re-picked every decision, whatever `raid` says. Tests
   * whether Raiders leaving the line on their own beats the plain blob.
   */
  raidKind: boolean;
  /**
   * Extra dots the blob waits for before it takes a neutral nest, to slow its
   * expansion for a probe (#457). 0: it goes as soon as it can win the nest.
   */
  hesitate: number;
  /**
   * Capture squads (#457): when > 0, neutral nests are taken by squads of the
   * idle dots nearest them, each this many dots or enough to beat its nest
   * (fewer early on, when the army is smaller), and the blob only pushes
   * enemy nests, holds, or takes a neutral no squad can reach. 0: the blob
   * takes them all.
   */
  squad: number;
  /** a capture squad is at least this share of the army (with `squad` > 0) */
  squadShare: number;
  /** each order rallies the nests its dots left from to its target, instead of all nests when the goal changes */
  rallyMove: boolean;
  /** each order into a fight (a defended neutral or an enemy nest) gets a Surge, energy allowing */
  surgeMove: boolean;
  /**
   * The siege plan (#468): on an enemy-held nest, the blob's Spears stand off
   * at its ring, where they siege it, while the rest go onto it. false: they
   * all go onto it.
   */
  siege: boolean;
  /** most dots one attack order (a squad, the blob) moves, the nearest its target; answers to a wave are not capped (0: no cap) */
  cap: number;
  /** no level-ups before this many seconds: the recordings expand first (0: any time) */
  upgradeFrom: number;
  /**
   * Drawn walls (#534), with Rules.walls on: most walls held at once (0:
   * none). Each is a ring of `wallSize` Shields round one of our nests, from
   * `wallFrom` s: the rear nest with most of our nests round it ('rear'), the
   * one nearest an enemy ('front'), or every nest in turn ('all', a turtle).
   * 'threat' rings a nest only once enemies are near it.
   */
  walls: number;
  wallSize: number;
  wallFrom: number;
  wallAt: 'rear' | 'front' | 'all' | 'threat';
  /**
   * Convert, with Rules.convert on: a batch whenever one of our nests makes a
   * kind the army has too little of for `convertMix` (shares by Swarmer,
   * Shield, Spear, Raider), from the kind it has most too much of.
   */
  convert: boolean;
  convertMix: number[];
  /** ...only with this many dots, and no more batches at once than `convertMost` */
  convertFrom: number;
  convertMost: number;
  /** ...only these kinds go in, and only with the army at this share of its supply cap or more */
  convertKinds: number[];
  convertFill: number;
  /** ...or pick by the fight probe instead: spare Raiders into Shields and Spears, and Swarmers into Spears only against a rival army heavy in Shields */
  convertCounter: boolean;
}

/** Tuned to the recordings (see the module comment). */
export const EXPERT: ProxyKnobs = {
  every: 2,
  refresh: 15,
  margin: 1.1,
  react: 6,
  wave: 6,
  counter: 1.35,
  bleed: 0.55,
  upgradeEvery: 40,
  powerEvery: 12,
  straggle: 0,
  scout: 0.25,
  scoutBehind: 0.25,
  border: 420,
  defend: 1.2,
  dumpAt: 80,
  domWatch: 3,
  buffer: 0,
  split: 0,
  raid: 0,
  raidKind: false,
  hesitate: 0,
  squad: 0,
  squadShare: 0,
  rallyMove: false,
  surgeMove: false,
  siege: false,
  cap: 0,
  upgradeFrom: 0,
  walls: 0,
  wallSize: 10,
  wallFrom: 60,
  wallAt: 'rear',
  convert: false,
  convertMix: [0.3, 0.4, 0.3, 0],
  convertFrom: 0,
  convertMost: 99,
  convertKinds: [0, 1, 2, 3],
  convertFill: 0,
  convertCounter: false,
};

/**
 * Named knob sets for the probes (PRESET=<name>). `recorded` (#457) fits the
 * owner's 2026-12-11 recordings (4-player and 1v1 Conquest on large maps):
 * nest 3 by about 33 s and 6 by 60 s, 20-dot squads with Surge on each
 * capture, a rally with nearly every order, and no order of 100 dots or more.
 */
export const PROXY_PRESETS: Record<string, Partial<ProxyKnobs>> = {
  default: {},
  recorded: { squad: 20, squadShare: 0.33, rallyMove: true, surgeMove: true, cap: 90, upgradeFrom: 45 },
};

/** A preset by name, or throw with the names there are. */
export function preset(name: string): Partial<ProxyKnobs> {
  const k = PROXY_PRESETS[name];
  if (!k) throw new Error(`unknown proxy preset ${name}: ${Object.keys(PROXY_PRESETS).join(', ')}`);
  return k;
}

/** Knobs for a player of `skill` (1: like the recordings, 0: a struggling beginner). */
export function knobsFor(skill: number): ProxyKnobs {
  const s = Math.max(0, Math.min(1, skill));
  const lack = 1 - s;
  return {
    ...EXPERT,
    every: EXPERT.every + 6 * lack,
    refresh: EXPERT.refresh + 15 * lack,
    react: EXPERT.react + 15 * lack,
    // Weaker players are slow and timid: they wait for bigger odds before taking a
    // nest, rarely counter, answer waves with too few dots, and forget stragglers.
    margin: EXPERT.margin + 0.9 * lack,
    counter: EXPERT.counter + 0.8 * lack,
    defend: EXPERT.defend - 0.5 * lack,
    upgradeEvery: EXPERT.upgradeEvery + 80 * lack,
    powerEvery: EXPERT.powerEvery + 60 * lack,
    dumpAt: EXPERT.dumpAt + 20 * lack,
    straggle: 0.5 * lack,
    scout: EXPERT.scout * s,
    scoutBehind: EXPERT.scoutBehind * s,
  };
}

export interface ProxyOptions {
  knobs?: Partial<ProxyKnobs>;
  /** skill 0..1 (default 1); explicit knobs override it */
  skill?: number;
  /** Nova is locked (on top of a lock in the faction's mods, which the proxy always honours) */
  novaLocked?: boolean;
  /** blob size at which it goes for a stronghold's citadel (default CITADEL_BLOB; low = a rush) */
  citadelBlob?: number;
  /** blob size at which it marches on the finale's wards and heart (default WARD_BLOB) */
  wardBlob?: number;
}

const NO_SKIP: number[] = [];

/** Is a unit in the second group (#457)? A fixed hash of its uid, so membership never changes. */
const inWing = (uid: number, share: number) => (Math.imul(uid, 0x9e3779b1) >>> 0) / 2 ** 32 < share;

/** The mean position of some units. */
/** Where Spears stand to siege nest `n` (#468): on the line from (x, y) to it, a little past its ring, well within Spear range of it. */
function standoff(n: Nest, x: number, y: number): [number, number] {
  const d = Math.hypot(n.x - x, n.y - y);
  // A group already on the nest stands off on its own side.
  if (d < n.r + 36) return [n.x - n.r - 36, n.y];
  const k = (n.r + 36) / d;
  return [n.x + (x - n.x) * k, n.y + (y - n.y) * k];
}

function centre(w: World, units: number[]): [number, number] {
  let x = 0, y = 0;
  for (const s of units) (x += w.x[s]), (y += w.y[s]);
  return [x / units.length, y / units.length];
}

type Mode = 'expand' | 'hold' | 'punish' | 'counter';

/** What the main blob's target pick needs to know, worked out once per decision. */
interface Scene {
  mine: Nest[];
  weight: Float64Array;
  mySize: number;
  bled: boolean;
  held: Map<number, number>;
  leaders: Set<number>;
  racing: boolean;
  keyed: boolean;
  most: number;
  rivals: number;
  /** capture squads (#457) still have a neutral nest they could go for */
  squadsBusy: boolean;
}

/** A group with its own goal (#457): the second group, or the raiders. */
interface Group {
  goal: number;
  lastOrder: number;
}

/** A capture squad (#457): dots sent together to take one neutral nest. */
interface Squad {
  goal: number;
  uids: Set<number>;
  since: number;
}
/** a squad that hasn't taken its nest after this long gives up */
const SQUAD_GIVE_UP = 40;
/** ...or once its nest's defense outweighs it this many times over */
const SQUAD_BEATEN = 1.5;
/** for this long after a squad fails at a nest, the next one there is twice the size */
const SQUAD_BURNED = 30;
/** squads only go for nests this close to one of ours: the recorded human expands to the next nest over */
const SQUAD_REACH = 600;
/** dots this close to their order point are idle, free to join a squad */
const IDLE_R = 60;
/** our nests this close to an order's dots are where they set off from, for `rallyMove` */
const RALLY_FROM = 200;

const scratch: number[] = [];

export class Proxy {
  readonly k: ProxyKnobs;
  mode: Mode = 'expand';
  private goal = -1;
  private lastOrder = -1e9;
  /** where we last sent a detachment for each nest's wave */
  private answered = new Map<number, { x: number; y: number; tick: number }>();
  private lastUpgrade = -1e9;
  private lastPower: Record<string, number> = {};
  private alertSince = new Map<number, number>();
  /** army weight when the current push started */
  private pushFrom = 0;
  private readonly novaLocked: boolean;
  private readonly citadelBlob: number;
  private readonly wardBlob: number;
  /** the second group's and the raiders' goals (#457) */
  private readonly wing: Group = { goal: -1, lastOrder: -1e9 };
  private readonly raid: Group = { goal: -1, lastOrder: -1e9 };
  /** uids of the raiding detachment (#457): members stay in it while it raids, so it doesn't reshuffle every decision */
  private raiders = new Set<number>();
  /** capture squads under way (`squad` knob) */
  private squads: Squad[] = [];
  /** when a squad last failed at each nest */
  private burned = new Map<number, number>();
  /**
   * The tick think() last saw. Its periodic decisions fire when a multiple
   * of their period has passed since then, so a caller that steps several
   * ticks between calls (a net client catching up) doesn't skip them, and
   * one that calls twice on a tick doesn't decide twice. Called once per
   * tick, that is exactly `tick % period === 0`.
   */
  private seen: number | null = null;
  /** its start pick (#514) went out */
  private startSent = false;

  /** Hostile units within r of (x, y); neutral garrisons (which never move) don't count. */
  private near(w: World, x: number, y: number, r: number): number {
    queryRadius(w, x, y, r, scratch);
    let n = 0;
    for (const s of scratch) if (w.hostile(w.owner[s], this.f) && (w.owner[s] !== NEUTRAL || w.wild[s] !== 0)) n++;
    return n;
  }

  /**
   * Can a blob of `size` take a nest defended by `def`? Once it's committed
   * to the nest, it stays while it still outweighs the defense, so a few
   * losses in the fight don't pull it off half-taken ground (#252).
   */
  private canTake(def: number, size: number, committed = false): boolean {
    return committed ? def <= size : def * this.k.margin + 3 <= size;
  }

  /**
   * The heart's Bloom nest still standing (#252) nearest on foot that a blob
   * of `size` can take, or null. Ties go to the earlier ward in `heart.nests`.
   * A ward too well held is skipped, like any other nest, so the blob grows
   * on easier ground instead of throwing itself at it again and again.
   * `committed`: the nest it counts as already fighting for. Public with
   * that argument so a test can ask without reaching into `goal` (#356).
   */
  nearestWard(w: World, x: number, y: number, size: number, committed = this.goal): Nest | null {
    let best: Nest | null = null, bestD = Infinity;
    for (const id of w.heart?.nests ?? []) {
      const n = w.nests[id];
      if (n.owner !== NEUTRAL || !this.canTake(this.defense(w, n), size, n.id === committed)) continue;
      const d = w.terrain.pathDist(x, y, n.x, n.y, w.tick);
      if (d < bestD) (best = n), (bestD = d);
    }
    return best;
  }

  /**
   * Send the blob at a goal (`key`: a nest id, or HEART_GOAL), and rally our
   * nests there when the goal changes. Re-sent every `refresh` seconds.
   */
  private march(w: World, blob: number[], bx: number, by: number, mine: Nest[], x: number, y: number, key: number, out: Command[]): void {
    if (this.goal === key && w.tick - this.lastOrder < this.k.refresh * TICK_HZ) return;
    const me = this.f;
    const units = this.straggle(w, blob, bx, by);
    out.push({ t: 'move', p: me, units: units.map((s) => w.uid[s]), x, y, nest: key >= 0 ? key : -1 });
    if (mine.length && this.goal !== key) out.push({ t: 'rally', p: me, nests: mine.map((n) => n.id), x, y });
    this.goal = key;
    this.lastOrder = w.tick;
  }

  constructor(
    readonly f: number,
    opts: ProxyOptions = {},
  ) {
    this.k = { ...knobsFor(opts.skill ?? 1), ...opts.knobs };
    this.novaLocked = !!opts.novaLocked;
    this.citadelBlob = opts.citadelBlob ?? CITADEL_BLOB;
    this.wardBlob = opts.wardBlob ?? WARD_BLOB;
  }

  private hostile(w: World, o: number): boolean {
    return o !== NEUTRAL && o >= 0 && w.teamOf[o] !== w.teamOf[this.f];
  }

  /** Enemy weight standing on or around a nest (theirs), plus its turrets. */
  private defense(w: World, n: Nest, scout = this.k.scout): number {
    let h = 0;
    queryRadius(w, n.x, n.y, n.r + 70, scratch);
    for (const s of scratch) if (w.teamOf[w.owner[s]] !== w.teamOf[this.f]) h += UNIT_STATS[w.kind[s]].weight;
    if (this.hostile(w, n.owner)) {
      if (scout > 0) {
        const r2 = (n.r + 70) ** 2;
        queryRadius(w, n.x, n.y, 380, scratch);
        for (const s of scratch) {
          if (!this.hostile(w, w.owner[s])) continue;
          if ((w.x[s] - n.x) ** 2 + (w.y[s] - n.y) ** 2 > r2) h += UNIT_STATS[w.kind[s]].weight * scout;
        }
      }
      if (n.type === NestType.Bastion && n.control > 0.5) {
        const t = bastionTurret(n.owner, n.level);
        h += t.dps * t.targets * 0.5;
      } else if (n.level >= 2) h += LEVEL.turret.dps * LEVEL.turret.targets * 0.5;
      if (n.capital) h += 10;
    }
    return h;
  }

  /**
   * The wave at a nest we hold: hostile weight around it, and where it stands.
   * Units on their own nests nearby are a garrison, not a wave, so they don't count.
   */
  private threat(w: World, n: Nest): { h: number; x: number; y: number } {
    let h = 0, x = 0, y = 0;
    queryRadius(w, n.x, n.y, n.r + 140, scratch);
    for (const s of scratch) {
      const o = w.owner[s];
      if (!this.hostile(w, o)) continue;
      if (w.nests.some((m) => m.owner === o && (m.x - w.x[s]) ** 2 + (m.y - w.y[s]) ** 2 < (m.r + 40) ** 2)) continue;
      const wt = UNIT_STATS[w.kind[s]].weight;
      h += wt;
      x += w.x[s] * wt;
      y += w.y[s] * wt;
    }
    return h > 0 ? { h, x: x / h, y: y / h } : { h, x: n.x, y: n.y };
  }

  think(w: World): Command[] {
    const out: Command[] = [];
    const t = w.tick;
    const prev = this.seen !== null && this.seen <= t ? this.seen : t - 1;
    this.seen = t;
    const due = (period: number) => Math.floor(t / period) > Math.floor(prev / period);
    const me = this.f;
    // Choose your start (#514), in probes: START_PICK.proxy, once, as soon as picks are open.
    if (START_PICK.proxy >= 0 && !this.startSent && canPickStart(w, me)) {
      this.startSent = true;
      out.push({ t: 'start', p: me, type: START_PICK.proxy });
    }
    if (w.factions[me].eliminated) return out;

    // Our blob, and every faction's army weight.
    const army: number[] = [];
    const weight = new Float64Array(w.factions.length);
    let cx = 0, cy = 0;
    for (let i = 0; i < w.n; i++) {
      if (!inArmy(w, i)) continue;
      const o = w.owner[i];
      weight[o] += UNIT_STATS[w.kind[i]].weight;
      if (o !== me) continue;
      army.push(i);
      cx += w.x[i];
      cy += w.y[i];
    }
    if (!army.length) return out;
    cx /= army.length;
    cy /= army.length;

    // Drawn walls (#534): Shields on our walls are not army for orders.
    if (this.k.walls > 0 && w.rules.walls) {
      const held = this.walls(w, army, weight, due(Math.max(1, Math.round(this.k.every * TICK_HZ))), out);
      if (held.size) {
        const keep = army.filter((s) => !held.has(w.uid[s]));
        army.length = 0;
        army.push(...keep);
        if (!army.length) return out;
      }
    }
    if (due(TICK_HZ)) this.powers(w, army, out);
    if (!due(Math.max(1, Math.round(this.k.every * TICK_HZ)))) return out;

    if (this.k.convert && w.rules.convert) this.converting(w, army, out);
    const mine = w.nests.filter((n) => n.owner === me);
    const enemyNests = w.nests.filter((n) => this.hostile(w, n.owner));
    const mySize = weight[me];

    // Punish: each wave that has been in our territory longer than our reaction
    // time gets a detachment sized to beat it (biggest first), sent at the wave.
    // A wave bigger than the army takes the whole army.
    const waves: { n: Nest; h: number; x: number; y: number }[] = [];
    for (const n of mine) {
      const t = this.threat(w, n);
      if (t.h < this.k.wave) {
        this.alertSince.delete(n.id);
        continue;
      }
      const since = this.alertSince.get(n.id) ?? w.tick;
      this.alertSince.set(n.id, since);
      if (w.tick - since >= this.k.react * TICK_HZ) waves.push({ n, ...t });
    }
    waves.sort((a, b) => b.h + (b.n.capital ? 5 : 0) - (a.h + (a.n.capital ? 5 : 0)) || a.n.id - b.n.id);
    // Capture squads (#457): a wave is answered from the rest of the army
    // first, and takes squad dots only when the rest isn't enough.
    const squadded = new Set<number>(this.k.squad > 0 ? this.keepSquads(w, army) : NO_SKIP);
    const busy = new Set<number>();
    const answering = new Set<number>();
    for (const wave of waves) {
      const free = army.filter((s) => !busy.has(s));
      if (!free.length) break;
      const d2 = (s: number) => (w.x[s] - wave.x) ** 2 + (w.y[s] - wave.y) ** 2;
      free.sort((a, b) => Number(squadded.has(a)) - Number(squadded.has(b)) || d2(a) - d2(b) || a - b);
      const team = free.slice(0, Math.ceil(wave.h * this.k.defend + 4));
      for (const s of team) busy.add(s);
      answering.add(wave.n.id);
      const last = this.answered.get(wave.n.id);
      const moved = !last || (wave.x - last.x) ** 2 + (wave.y - last.y) ** 2 > 120 ** 2;
      if (moved || w.tick - last.tick >= this.k.refresh * TICK_HZ) {
        out.push({ t: 'move', p: me, units: team.map((s) => w.uid[s]), x: wave.x, y: wave.y, nest: -1 });
        if (this.k.surgeMove && !last) this.surgeInto(w, team, out);
        this.answered.set(wave.n.id, { x: wave.x, y: wave.y, tick: w.tick });
      }
    }
    for (const id of [...this.answered.keys()]) if (!answering.has(id)) this.answered.delete(id);
    if (squadded.size) this.leaveSquads(w, busy, squadded);
    let blob = army.filter((s) => !busy.has(s) && !squadded.has(s));

    // The main blob: take what it can. Neutrals always; enemy nests when we clearly
    // outweigh their owner, when they sit on our border (taking back what we lost),
    // or when their owner is about to win by domination.
    let goal: Nest | null = null;
    let mode: Mode = waves.length ? 'punish' : 'hold';
    if (blob.length) {
      let bx = 0, by = 0;
      for (const s of blob) (bx += w.x[s]), (by += w.y[s]);
      bx /= blob.length;
      by /= blob.length;
      // Hold the line (#67): the capital is everything. While anything hostile
      // is near it, or once it has fallen, the whole blob goes home for it.
      // In co-op (#228), each defender minds its own capital.
      const defender = w.siege?.defenders.find((d) => d.f === me);
      if (defender) {
        const cap = w.nests[defender.capital];
        if (cap.owner !== me || this.near(w, cap.x, cap.y, SIEGE_ALARM) > 0) {
          if (this.goal !== cap.id || w.tick - this.lastOrder >= this.k.refresh * TICK_HZ) {
            out.push({ t: 'move', p: me, units: blob.map((s) => w.uid[s]), x: cap.x, y: cap.y, nest: cap.id });
            this.goal = cap.id;
            this.lastOrder = w.tick;
          }
          this.mode = 'hold';
          this.upgrade(w, mine, army, out);
          return out;
        }
      }
      // The Bloom's heart (campaign finale). It can't be hurt while a Bloom nest
      // stands (#252), so like a player, the blob takes the nearest ward first.
      const heart = heartSlot(w);
      const ward = heart >= 0 && blob.length >= this.wardBlob ? this.nearestWard(w, bx, by, blob.length) : null;
      if (ward) {
        this.march(w, blob, bx, by, mine, ward.x, ward.y, ward.id, out);
        this.mode = 'counter';
        this.upgrade(w, mine, army, out);
        return out;
      }
      if (heart >= 0 && blob.length >= this.wardBlob && standingNests(w) === 0) {
        this.march(w, blob, bx, by, mine, w.x[heart], w.y[heart], HEART_GOAL, out);
        this.mode = 'counter';
        this.upgrade(w, mine, army, out);
        return out;
      }
      // A stronghold (#100): taking the citadel wins, so once the blob is big
      // enough it marches through the gates for it, like a human would.
      // Only with the upper hand there, though: like a human, it expands until then.
      const cit = w.citadel >= 0 ? w.nests[w.citadel] : null;
      if (cit && cit.owner !== me && blob.length >= this.citadelBlob && blob.length >= CITADEL_EDGE * this.near(w, cit.x, cit.y, CITADEL_R)) {
        this.march(w, blob, bx, by, mine, cit.x, cit.y, cit.id, out);
        this.mode = 'counter';
        this.upgrade(w, mine, army, out);
        return out;
      }
      // Capture squads (#457): one more each decision, from the dots nearest its
      // nest. What's left of the blob pushes enemy nests or holds.
      if (this.k.squad > 0) {
        blob = this.formSquad(w, blob, army.length, mine, out);
        if (!blob.length) {
          this.mode = 'expand';
          this.upgrade(w, mine, army, out);
          return out;
        }
        [bx, by] = centre(w, blob);
      }
      const pushing = this.mode === 'counter' && this.pushFrom > 0;
      const bled = pushing && mySize < this.pushFrom * this.k.bleed;
      if (bled) this.pushFrom = 0;
      const held = new Map<number, number>();
      for (const n of w.nests) if (n.owner >= 0) held.set(w.teamOf[n.owner], (held.get(w.teamOf[n.owner]) ?? 0) + 1);
      // A rival nearing the domination share is everyone's problem: like the
      // recorded human, raid its nests to keep it under the line.
      const leaders = new Set<number>();
      let racing = false;
      // Key nests (#87): the team past half the winning score is the one to stop.
      const keyed = w.keys.length > 0;
      for (const [team, k] of held) {
        if (team === w.teamOf[me]) continue;
        if (keyed) {
          if (w.domTicks[team] > 0) leaders.add(team), (racing = true);
          continue;
        }
        const need = w.domNeed(team);
        if (k < need - this.k.domWatch) continue;
        leaders.add(team);
        if (k >= need) racing = true;
      }
      // In an FFA, weak rivals are buffers that soak up the strong one: lean on the strongest.
      let most = 0, rivals = 0;
      for (const [team, k] of held) {
        if (team === w.teamOf[me] || team === w.teamOf[NEUTRAL]) continue;
        rivals++;
        most = Math.max(most, k);
      }
      const squadsBusy = this.k.squad > 0 && w.nests.some((n) => (n.owner < 0 || n.owner === NEUTRAL) && this.squadable(w, n, mine));
      const sc: Scene = { mine, weight, mySize, bled, held, leaders, racing, keyed, most, rivals, squadsBusy };
      // Other plans (#457), off by default: a raiding detachment and a second
      // group leave the blob, each with its own goal.
      let main = blob, mx = bx, my = by;
      const before = this.raiders;
      let raiders = this.k.raid > 0 || this.k.raidKind ? this.raiding(w, army, blob) : [];
      let wing = this.k.split > 0 ? blob.filter((s) => !this.raiders.has(w.uid[s]) && inWing(w.uid[s], this.k.split)) : [];
      if (raiders.length || wing.length) {
        const gone = new Set([...raiders, ...wing]);
        const rest = blob.filter((s) => !gone.has(s));
        if (rest.length) {
          main = rest;
          [mx, my] = centre(w, main);
        } else {
          // Too few to split: everyone stays in the blob.
          (raiders = []), (wing = []);
          this.endRaid();
        }
      }
      goal = this.choose(w, sc, main, mx, my, this.goal, NO_SKIP);
      // The blob picked the raid's nest for itself: the raid joins it.
      if (raiders.length && goal && goal.id === this.raid.goal) {
        raiders = [];
        this.endRaid();
      }
      let moved: number[] = [];
      if (goal && this.hostile(w, goal.owner)) {
        mode = 'counter';
        if (this.mode !== 'counter' || this.pushFrom === 0) this.pushFrom = mySize;
      } else if (goal) {
        mode = 'expand';
      } else {
        // Hold at the front: our nest nearest the enemy, where turrets help.
        // With capture squads (#457) the rest stay where they are, the next
        // squad's pool, as the recorded human leaves them.
        goal = this.k.squad > 0 ? null : this.front(w, mine, enemyNests);
        if (!goal && this.k.squad > 0) this.goal = -1;
        if (!waves.length) mode = 'hold';
        this.pushFrom = 0;
      }
      if (goal && (goal.id !== this.goal || w.tick - this.lastOrder >= this.k.refresh * TICK_HZ)) {
        // Like a player, select only the dots not already headed there (rallies send new ones).
        const g = goal;
        // The siege plan (#468): on an enemy-held nest, Spears stand off at its ring and break it while the rest go on.
        const siege = this.k.siege && this.hostile(w, g.owner);
        const [sx, sy] = siege ? standoff(g, mx, my) : [g.x, g.y];
        const off = (s: number) => siege && w.kind[s] === Kind.Lancer;
        const headed = (s: number, x: number, y: number) => (orderX(w, s) - x) ** 2 + (orderY(w, s) - y) ** 2 <= 40 ** 2;
        let units = this.straggle(w, main, mx, my).filter((s) => g.id !== this.goal || (off(s) ? !headed(s, sx, sy) : !headed(s, g.x, g.y)));
        if (this.k.cap > 0) units = this.nearest(w, units, g.x, g.y, this.k.cap);
        const onto = siege ? units.filter((s) => !off(s)) : units, back = siege ? units.filter(off) : [];
        if (onto.length) out.push({ t: 'move', p: me, units: onto.map((s) => w.uid[s]), x: g.x, y: g.y, nest: g.id });
        if (back.length) out.push({ t: 'move', p: me, units: back.map((s) => w.uid[s]), x: sx, y: sy, nest: -1 });
        moved = units;
        if (this.k.rallyMove) {
          if (units.length) this.rallyFrom(w, mine, units, g, out);
        } else if (mine.length && goal.id !== this.goal) out.push({ t: 'rally', p: me, nests: mine.map((n) => n.id), x: goal.x, y: goal.y });
        if (this.k.surgeMove && units.length && goal.id !== this.goal && g.owner !== me && this.defense(w, g) > 0) this.surgeInto(w, units, out);
        this.goal = goal.id;
        this.lastOrder = w.tick;
      }
      // A raid that just ended rejoins the blob now, not at the blob's next refresh.
      if (before.size && !raiders.length && goal) {
        const sent = new Set(moved);
        const back = blob.filter((s) => before.has(w.uid[s]) && !sent.has(s));
        if (back.length) out.push({ t: 'move', p: me, units: back.map((s) => w.uid[s]), x: goal.x, y: goal.y, nest: goal.id });
      }
      if (main !== blob) {
        if (raiders.length) this.send(w, raiders, w.nests[this.raid.goal], this.raid, out);
        if (wing.length) {
          // The second group takes what it can elsewhere, or joins the blob's goal.
          const [wx, wy] = centre(w, wing);
          const own = this.choose(w, sc, wing, wx, wy, this.wing.goal, goal ? [goal.id, this.raid.goal] : [this.raid.goal]) ?? goal;
          if (own) this.send(w, wing, own, this.wing, out);
        }
      }
    }
    this.mode = mode;

    this.upgrade(w, mine, army, out);
    return out;
  }

  /**
   * The nest a group of `units` centred at (x, y) should go for, or null.
   * Neutrals always; enemy nests when we clearly outweigh their owner, when
   * they sit on our border, or when their owner is about to win by domination.
   * `sticky`: the group's current goal, which it prefers; `skip`: nests it
   * leaves to the other groups (#457).
   */
  private choose(w: World, sc: Scene, units: number[], x: number, y: number, sticky: number, skip: readonly number[]): Nest | null {
    const me = this.f;
    const { mine, weight, mySize, bled, held, leaders, racing, keyed, most, rivals } = sc;
    let goal: Nest | null = null, best = -Infinity;
    for (const n of w.nests) {
      if (skip.includes(n.id) || n.owner === me || (n.owner >= 0 && w.teamOf[n.owner] === w.teamOf[me])) continue;
      const enemy = this.hostile(w, n.owner);
      // With capture squads (#457), neutral nests are theirs, not the blob's.
      // Once no neutral is left that a squad could go for, the blob takes the
      // rest: those out of a squad's reach or past the cap.
      if (!enemy && this.k.squad > 0 && (sc.squadsBusy || this.squadable(w, n, mine))) continue;
      const key = keyed && w.keys.includes(n.id);
      // With key nests, only a key nest slows the leader.
      const leader = enemy && leaders.has(w.teamOf[n.owner]) && (!keyed || key);
      // Without the upper hand overall, a push must beat the enemy army nearby too.
      let scout = this.k.scout;
      if (enemy) {
        if (bled && !leader) continue;
        const ahead = mySize >= weight[n.owner] * this.k.counter;
        if (!ahead) {
          const border = mine.some((m) => (m.x - n.x) ** 2 + (m.y - n.y) ** 2 < this.k.border ** 2);
          if (!leader && !border) continue;
          scout = this.k.scoutBehind;
        }
        // In an FFA, leave nests a third party is already fighting over (not the leader's).
        if (n.contested && !leader && !this.closeTo(w, n, units)) continue;
      }
      const def = this.defense(w, n, scout);
      if (!this.canTake(def, units.length)) continue;
      // Once it has set off for a nest, a few losses don't turn it back.
      if (!enemy && this.k.hesitate > 0 && n.id !== sticky && !this.canTake(def, units.length - this.k.hesitate)) continue;
      const dist = Math.sqrt((n.x - x) ** 2 + (n.y - y) ** 2);
      let score = (enemy ? 1.15 : 1) / (1 + dist / 350) / (def + 4);
      if (leader) score *= racing ? 8 : 3;
      else if (racing) score *= 0.3;
      if (enemy && rivals > 1) score *= ((held.get(w.teamOf[n.owner]) ?? 0) / Math.max(1, most)) ** this.k.buffer;
      if (key) score *= w.keySealUntil > w.tick ? KEY_SEALED : KEY_VALUE;
      if (n.id === sticky) score *= 1.4;
      if (score > best) {
        best = score;
        goal = n;
      }
    }
    return goal;
  }

  /**
   * The raiding detachment (#457), topped up to its share of the army with
   * Raiders first, if it has an enemy nest weak enough to take; else none.
   */
  /** Convert: see the `convert` knob. The sim turns down what a nest can't take. The dots sent leave `army`, as they leave a player's selection. */
  private converting(w: World, army: number[], out: Command[]): void {
    if (army.length < this.k.convertFrom || (this.k.convertFill > 0 && w.unitCount[this.f] < this.k.convertFill * supplyCap(w, this.f))) return;
    let busy = (w.converts ?? []).filter((c) => c.p === this.f).length;
    let mix = this.k.convertMix;
    const have = [0, 0, 0, 0];
    for (const s of army) have[w.kind[s]]++;
    let kinds = this.k.convertKinds;
    if (this.k.convertCounter) {
      const foe = [0, 0, 0, 0];
      let all = 1;
      for (let i = 0; i < w.n; i++) if (inArmy(w, i) && w.owner[i] !== NEUTRAL && this.hostile(w, w.owner[i])) (foe[w.kind[i]] += UNIT_STATS[w.kind[i]].interval), (all += UNIT_STATS[w.kind[i]].interval);
      const shields = foe[Kind.Tank] / all > 0.4, spears = foe[Kind.Lancer] / all > 0.4;
      kinds = shields ? [Kind.Dot, Kind.Swift] : spears ? [Kind.Tank, Kind.Swift] : [Kind.Swift];
      mix = shields ? [0.4, 0.2, 0.4, 0] : spears ? [0.7, 0.1, 0.2, 0] : [0, 0.5, 0.5, 0];
    }
    for (const n of w.nests) {
      const to = NEST_KIND[n.type];
      if (busy >= this.k.convertMost) return;
      if (n.owner !== this.f || to < 0 || have[to] >= army.length * mix[to] || w.converts?.some((c) => c.nest === n.id)) continue;
      const over = (k: number) => have[k] - army.length * mix[k];
      const from = kinds.filter((k) => k !== to).sort((a, b) => over(b) - over(a) || a - b)[0];
      if (from === undefined) continue;
      // no batch bigger than what there is too much of
      const spare = Math.floor(over(from));
      if (spare < 8) continue;
      const pick = convertSim().pick(w, this.f, n, army.filter((s) => w.kind[s] === from))?.slots.slice(0, spare);
      if (!pick?.length) continue;
      out.push({ t: 'convert', p: this.f, nest: n.id, units: pick.map((s) => w.uid[s]) });
      busy++;
      const gone = new Set(pick);
      const keep = army.filter((s) => !gone.has(s));
      army.length = 0;
      army.push(...keep);
      have[from] -= pick.length;
    }
  }

  /**
   * Drawn walls (#534): keep up to `walls` rings. Returns the uids on (or
   * walking to) our walls. A wall down to fewer than WALLS.min holders is
   * given up: they rejoin the army.
   */
  private walls(w: World, army: number[], _weight: Float64Array | number[], decide: boolean, out: Command[]): Set<number> {
    const me = this.f;
    const held = new Set<number>();
    let mine = 0;
    const centres: [number, number][] = [];
    for (const L of w.walls ?? []) {
      if (L.p !== me) continue;
      const live = L.uid.filter((u) => u);
      if (live.length < WALLS.min) continue;
      mine++;
      let x = 0, y = 0;
      for (const q of L.posts) (x += q.x), (y += q.y);
      centres.push([x / L.posts.length, y / L.posts.length]);
      for (const u of live) held.add(u);
    }
    if (!decide || mine >= this.k.walls || w.tick < this.k.wallFrom * TICK_HZ) return held;
    const pool = army.filter((s) => w.kind[s] === Kind.Tank && !held.has(w.uid[s]));
    if (pool.length < this.k.wallSize) return held;
    const own = w.nests.filter((n) => n.owner === me);
    const foes = w.nests.filter((n) => n.owner >= 0 && n.owner !== NEUTRAL && w.hostile(n.owner, me));
    let best: Nest | null = null, bestS = -Infinity;
    for (const n of own) {
      if (centres.some(([x, y]) => (x - n.x) ** 2 + (y - n.y) ** 2 < 150 * 150)) continue;
      let s: number;
      if (this.k.wallAt === 'front') {
        let d = Infinity;
        for (const f of foes) d = Math.min(d, (f.x - n.x) ** 2 + (f.y - n.y) ** 2);
        s = -d;
      } else if (this.k.wallAt === 'threat') {
        let near = 0;
        queryRadius(w, n.x, n.y, n.r + 150, scratch);
        for (const j of scratch) if (w.hostile(w.owner[j], me) && w.owner[j] !== NEUTRAL) near++;
        if (near < 4) continue;
        s = near;
      } else {
        let cluster = 0;
        for (const m of own) if ((m.x - n.x) ** 2 + (m.y - n.y) ** 2 < 300 * 300) cluster++;
        s = cluster * 1e6 + (n.level - 1) * 3e5 - n.id;
      }
      if (s > bestS) (bestS = s), (best = n);
    }
    if (!best) return held;
    const take = this.nearest(w, pool, best.x, best.y, this.k.wallSize);
    const r = Math.max(best.r + 26 * sizeOf(w, 'clear'), Math.min(130, (take.length * WALLS.space * sizeOf(w, 'wall')) / TAU));
    const pts: number[] = [];
    for (let k = 0; k <= 16; k++) pts.push(best.x + dcos((k / 16) * TAU) * r, best.y + dsin((k / 16) * TAU) * r);
    out.push({ t: 'wall', p: me, units: take.map((s) => w.uid[s]), pts });
    for (const s of take) held.add(w.uid[s]);
    return held;
  }

  private raiding(w: World, army: number[], blob: number[]): number[] {
    const members = new Set<number>();
    for (const s of army) {
      if (this.k.raidKind ? w.kind[s] === Kind.Swift : this.raiders.has(w.uid[s])) members.add(w.uid[s]);
    }
    const want = this.k.raidKind ? 0 : Math.round(army.length * this.k.raid);
    const free = blob.filter((s) => !members.has(w.uid[s]));
    free.sort((a, b) => Number(w.kind[b] === Kind.Swift) - Number(w.kind[a] === Kind.Swift) || a - b);
    for (const s of free) {
      if (members.size >= want) break;
      members.add(w.uid[s]);
    }
    const group = blob.filter((s) => members.has(w.uid[s]));
    // Raids go for the weakest enemy nest, counting the enemy army nearby in
    // full, so they find nests the enemy blob has left, not the blob itself.
    let pick: Nest | null = null, best = -Infinity;
    if (group.length) {
      const [x, y] = centre(w, group);
      for (const n of w.nests) {
        // A raid stays on its nest until the nest is ours, through neutral.
        const target = this.hostile(w, n.owner) || (n.id === this.raid.goal && n.owner !== this.f);
        if (!target || n.id === this.goal) continue;
        const def = this.defense(w, n, 1);
        if (!this.canTake(def, group.length, n.id === this.raid.goal)) continue;
        const score = 1 / (1 + Math.sqrt((n.x - x) ** 2 + (n.y - y) ** 2) / 700) / (def + 4);
        if (score > best) (best = score), (pick = n);
      }
    }
    if (!pick) {
      this.endRaid();
      return [];
    }
    this.raiders = members;
    if (pick.id !== this.raid.goal) this.raid.lastOrder = -1e9;
    this.raid.goal = pick.id;
    return group;
  }

  /** The raid is over: its members go back to being the blob. */
  private endRaid(): void {
    this.raid.goal = -1;
    if (this.raiders.size) this.raiders = new Set();
  }

  /**
   * Order a group (#457) to a nest: all of it when the goal changes or the
   * order is due again, else only the members not yet headed there (new
   * spawns rallied to the blob).
   */
  private send(w: World, units: number[], n: Nest, g: Group, out: Command[]): void {
    const fresh = g.goal !== n.id || w.tick - g.lastOrder >= this.k.refresh * TICK_HZ;
    const sel = fresh ? units : units.filter((s) => (orderX(w, s) - n.x) ** 2 + (orderY(w, s) - n.y) ** 2 > 40 ** 2);
    if (!sel.length || (!fresh && sel.length < 3)) return;
    out.push({ t: 'move', p: this.f, units: sel.map((s) => w.uid[s]), x: n.x, y: n.y, nest: n.id });
    g.goal = n.id;
    g.lastOrder = w.tick;
  }

  /** At most `n` dots, or `cap` if that's less. */
  private capped(n: number): number {
    return this.k.cap > 0 ? Math.min(n, this.k.cap) : n;
  }

  /** The `n` units nearest (x, y), ties to the lower index. */
  private nearest(w: World, units: number[], x: number, y: number, n: number): number[] {
    if (units.length <= n) return units;
    const d2 = (s: number) => (w.x[s] - x) ** 2 + (w.y[s] - y) ** 2;
    return [...units].sort((a, b) => d2(a) - d2(b) || a - b).slice(0, n);
  }

  /**
   * The squads still under way (#457), and the army indices in them. A squad
   * ends when its nest is taken (by anyone), when it can no longer win the
   * nest, or after SQUAD_GIVE_UP seconds; its dots go back to the blob.
   */
  private keepSquads(w: World, army: number[]): number[] {
    if (!this.squads.length) return NO_SKIP;
    const at = new Map<number, number>();
    for (const s of army) at.set(w.uid[s], s);
    const out: number[] = [];
    this.squads = this.squads.filter((q) => {
      const n = w.nests[q.goal];
      const members: number[] = [];
      for (const u of q.uids) {
        const s = at.get(u);
        if (s !== undefined) members.push(s);
      }
      if (n.owner === this.f || (n.owner >= 0 && n.owner !== NEUTRAL)) return false;
      // Surged and fed by the rally stream, a squad wins at even odds, so it
      // only gives up once clearly beaten.
      if (!members.length || w.tick - q.since >= SQUAD_GIVE_UP * TICK_HZ || this.defense(w, n) > members.length * SQUAD_BEATEN) {
        this.burned.set(n.id, w.tick);
        return false;
      }
      q.uids = new Set(members.map((s) => w.uid[s]));
      out.push(...members);
      return true;
    });
    return out;
  }

  /** Squad dots answering a wave leave their squads (#457); `squadded` keeps those still in one. */
  private leaveSquads(w: World, defenders: Set<number>, squadded: Set<number>): void {
    for (const s of defenders) {
      if (!squadded.delete(s)) continue;
      for (const q of this.squads) q.uids.delete(w.uid[s]);
    }
  }

  /** Could a capture squad (#457) go for neutral nest n: within reach of one of ours, and needing no more than the cap? */
  private squadable(w: World, n: Nest, mine: Nest[]): boolean {
    if (mine.length && !mine.some((m) => (m.x - n.x) ** 2 + (m.y - n.y) ** 2 < SQUAD_REACH ** 2)) return false;
    return this.k.cap <= 0 || Math.ceil(this.defense(w, n) * this.k.margin + 3) <= this.k.cap;
  }

  /**
   * Send one new capture squad (#457) from `pool` at the best neutral nest no
   * squad is after: the nearest dots, at least `squad` and `squadShare` of the
   * army, and enough to win the nest. Returns the dots left in the pool.
   */
  private formSquad(w: World, pool: number[], armySize: number, mine: Nest[], out: Command[]): number[] {
    const me = this.f;
    // Orders in the opening do nothing (#235), and before the first step the
    // spatial grid is empty, so every nest would look undefended.
    if (w.tick === 0 || w.tick < w.opening) return pool;
    // Like a player box-selecting dots that wait at a nest, squads form from
    // idle dots, not ones still walking, so they arrive together.
    const idle = pool.filter((s) => w.settled[s] || (w.x[s] - w.ox[s]) ** 2 + (w.y[s] - w.oy[s]) ** 2 < IDLE_R ** 2);
    let pick: Nest | null = null, team: number[] = [], best = -Infinity;
    const keyed = w.keys.length > 0;
    for (const n of w.nests) {
      if (n.owner >= 0 && n.owner !== NEUTRAL) continue;
      if (n.id === this.raid.goal || this.squads.some((q) => q.goal === n.id)) continue;
      if (mine.length && !mine.some((m) => (m.x - n.x) ** 2 + (m.y - n.y) ** 2 < SQUAD_REACH ** 2)) continue;
      const def = this.defense(w, n);
      const burned = w.tick - (this.burned.get(n.id) ?? -1e9) < SQUAD_BURNED * TICK_HZ ? 2 : 1;
      const size = Math.min(idle.length, this.capped(burned * Math.max(this.k.squad, Math.ceil(def * this.k.margin + 3), Math.round(this.k.squadShare * armySize))));
      if (!size || !this.canTake(def * burned, size)) continue;
      const units = this.nearest(w, idle, n.x, n.y, size);
      let d = 0;
      for (const s of units) d += Math.sqrt((w.x[s] - n.x) ** 2 + (w.y[s] - n.y) ** 2);
      // The squad is sized to its nest, so the nearest nest wins unless it's far better held.
      let score = 1 / (1 + d / units.length / 350) / (def + 20);
      if (keyed && w.keys.includes(n.id)) score *= w.keySealUntil > w.tick ? KEY_SEALED : KEY_VALUE;
      if (score > best) (best = score), (pick = n), (team = units);
    }
    if (!pick) return pool;
    out.push({ t: 'move', p: me, units: team.map((s) => w.uid[s]), x: pick.x, y: pick.y, nest: pick.id });
    if (this.k.rallyMove) this.rallyFrom(w, mine, team, pick, out);
    if (this.k.surgeMove && this.defense(w, pick) > 0) this.surgeInto(w, team, out);
    this.squads.push({ goal: pick.id, uids: new Set(team.map((s) => w.uid[s])), since: w.tick });
    const gone = new Set(team);
    return pool.filter((s) => !gone.has(s));
  }

  /** Rally the nests `units` set off from (ours within RALLY_FROM of them, else the nearest) to `to` (#457). */
  private rallyFrom(w: World, mine: Nest[], units: number[], to: Nest, out: Command[]): void {
    if (!mine.length) return;
    const [cx, cy] = centre(w, units);
    const d2 = (n: Nest) => (n.x - cx) ** 2 + (n.y - cy) ** 2;
    let from = mine.filter((n) => n.id !== to.id && d2(n) < RALLY_FROM ** 2);
    if (!from.length) {
      let near: Nest | null = null;
      for (const n of mine) if (n.id !== to.id && (!near || d2(n) < d2(near))) near = n;
      if (!near) return;
      from = [near];
    }
    out.push({ t: 'rally', p: this.f, nests: from.map((n) => n.id), x: to.x, y: to.y });
  }

  /** Surge an order's dots on their way into a fight (#457), if the energy not yet spent this tick allows. */
  private surgeInto(w: World, units: number[], out: Command[]): void {
    const f = w.factions[this.f];
    let spent = 0;
    for (const c of out) {
      if (c.t === 'surge') spent += surgeOrderCost(w, this.f, c.units);
      else if (c.t === 'nova') spent += POWER.novaCost;
      else if (c.t === 'barrage') spent += POWER.barrageCost;
      else if (c.t === 'fortify') spent += orderCost(w, this.f, 'fortify', c.units);
    }
    if (f.mods.noPowers || f.mods.lockedPowers & POWER_LOCK.surge) return;
    // What the energy left pays for, nearest the group's centre (#469: a big group costs more).
    const [cx, cy] = centre(w, units);
    const g = surgePick(w, this.f, (cost) => f.energy - spent >= cost, units, cx, cy);
    if (!g.length) return;
    out.push({ t: 'surge', p: this.f, units: g.map((s) => w.uid[s]) });
    this.lastPower.surge = w.tick;
  }

  private closeTo(w: World, n: Nest, army: number[]): boolean {
    for (let k = 0; k < army.length; k += 3) if ((w.x[army[k]] - n.x) ** 2 + (w.y[army[k]] - n.y) ** 2 < (n.r + 120) ** 2) return true;
    return false;
  }

  /** The nest to hold: ours nearest an enemy nest, or the capital. */
  private front(w: World, mine: Nest[], enemy: Nest[]): Nest | null {
    if (!mine.length) return null;
    if (!enemy.length) return mine.find((n) => n.capital) ?? mine[0];
    let best = mine[0], bestD = Infinity;
    for (const n of mine) {
      for (const e of enemy) {
        const d = (n.x - e.x) ** 2 + (n.y - e.y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = n;
        }
      }
    }
    return best;
  }

  /** The units an order includes: all but the stragglers furthest from the blob. */
  private straggle(w: World, army: number[], cx: number, cy: number): number[] {
    if (this.k.straggle <= 0) return army;
    const d2 = (s: number) => (w.x[s] - cx) ** 2 + (w.y[s] - cy) ** 2;
    const sorted = [...army].sort((a, b) => d2(a) - d2(b) || a - b);
    return sorted.slice(0, Math.max(1, Math.ceil(sorted.length * (1 - this.k.straggle))));
  }

  /** Level a safe nest the blob is standing on. */
  private upgrade(w: World, mine: Nest[], army: number[], out: Command[]): void {
    if (w.tick - this.lastUpgrade < this.k.upgradeEvery * TICK_HZ || w.tick < this.k.upgradeFrom * TICK_HZ) return;
    for (const n of mine) {
      if (n.level >= MAX_LEVEL || n.contested || n.control < 1) continue;
      let near = 0;
      for (const s of army) if ((w.x[s] - n.x) ** 2 + (w.y[s] - n.y) ** 2 <= UPGRADE_PICK_RADIUS ** 2) near++;
      if (near >= Math.max(feedNeed(n), UPGRADE_COST[n.level]) * 1.5) {
        out.push({ t: 'upgrade', p: this.f, nest: n.id });
        this.lastUpgrade = w.tick;
        return;
      }
    }
  }

  private ready(w: World, power: string): boolean {
    return w.tick - (this.lastPower[power] ?? -1e9) >= this.k.powerEvery * TICK_HZ;
  }

  /** Would a smaller Nova (#456) still hit a crowd from the middle of these dots? */
  private novaReaches(w: World, own: number[]): boolean {
    let x = 0, y = 0;
    for (const s of own) (x += w.x[s]), (y += w.y[s]);
    return novaHits(w, this.f, x / own.length, y / own.length, own.length) >= 12;
  }

  /** Surge into real fights, Fortify a defense, Barrage clumps, Nova big brawls. Protected, so a test can count the calls (#356). */
  protected powers(w: World, army: number[], out: Command[]): void {
    const me = this.f;
    const e = w.factions[me].energy;
    let center = -1, most = 0;
    for (let k = 0; k < army.length; k += 4) {
      const i = army[k];
      if (!w.engaged[i]) continue;
      queryRadius(w, w.x[i], w.y[i], 90, scratch);
      let h = 0;
      for (const s of scratch) if (w.hostile(w.owner[s], me)) h++;
      if (h > most) {
        most = h;
        center = i;
      }
    }
    // Near full energy, any fight is worth a power: income is wasted at the cap.
    const flush = e >= this.k.dumpAt;
    if (center < 0 || most < (flush ? 3 : 6)) return;
    queryRadius(w, w.x[center], w.y[center], 90, scratch);
    const mine = scratch.filter((s) => w.owner[s] === me && inArmy(w, s));
    const own = mine.map((s) => w.uid[s]);
    // A shielded heart takes no damage (#252): it's no target for a Barrage.
    const shielded = shieldedHeart(w);
    let ex = 0, ey = 0, ne = 0;
    for (const s of scratch) {
      if (!w.hostile(w.owner[s], me) || s === shielded) continue;
      ex += w.x[s];
      ey += w.y[s];
      ne++;
    }
    const cast = (c: Command) => {
      out.push(c);
      this.lastPower[c.t] = w.tick;
    };
    const novaLocked = this.novaLocked || (w.factions[me].mods.lockedPowers & POWER_LOCK.nova) !== 0;
    if (!novaLocked && most >= 20 && own.length >= 15 && e >= POWER.novaCost && this.ready(w, 'nova') && (sizeOf(w, 'nova') === 1 || this.novaReaches(w, mine))) cast({ t: 'nova', p: me, units: own });
    else if (ne >= 12 && e >= POWER.barrageCost && this.ready(w, 'barrage') && hasPower(w, me, 'barrage') && barrageLaunch(w, me, ex / ne, ey / ne)) cast({ t: 'barrage', p: me, x: ex / ne, y: ey / ne });
    else if (this.mode === 'punish' && own.length >= 10 && e >= orderCost(w, me, 'fortify', own) && this.ready(w, 'fortify') && hasPower(w, me, 'fortify')) cast({ t: 'fortify', p: me, units: own });
    else if (own.length >= (flush ? 3 : 6) && (flush || this.ready(w, 'surge'))) {
      // What the energy pays for, nearest the fight first (#469: a big group costs more).
      const g = surgePick(w, me, (cost) => e >= cost, mine, w.x[center], w.y[center]);
      if (g.length >= (flush ? 3 : 6)) cast({ t: 'surge', p: me, units: g === mine ? own : g.map((s) => w.uid[s]) });
    }
  }
}
