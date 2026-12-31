// Core tuning constants for the deterministic simulation.

export const TICK_HZ = 30;
export const DT = 1 / TICK_HZ;
/**
 * A skirmish or room match's opening (#235): this many ticks where the world
 * waits (no orders, no bots, no spawning) while everyone sees the map and
 * their home, then GO. Part of the setup, so every peer starts together.
 */
export const OPENING_TICKS = 3 * TICK_HZ;
export const MAX_UNITS = 8192;
/**
 * 12 playable colors + 1 neutral faction. Faction id == color index. Colors
 * 6..11 seat the 7th to 12th player, on Giant maps only (#389).
 */
export const NUM_FACTIONS = 13;
export const NEUTRAL = 12;
export const NEUTRAL_TEAM = 100;
export const FACTION_UNIT_CAP = 1000;
export const CELL = 32;

/**
 * Unit kinds. Players see them by their metaphor names (UNIT_STATS.name):
 * Dot = Swarmer, Tank = Shield, Lancer = Spear, Swift = Raider.
 * "Spears pierce Shields, Shields stop Swarmers, Swarmers overrun Spears."
 */
export const Kind = { Dot: 0, Tank: 1, Lancer: 2, Swift: 3, Colossus: 4 } as const;
/** kinds a player can field (the Colossus is a neutral event unit) */
export const PLAYER_KINDS = 4;

export interface UnitStats {
  name: string;
  hp: number;
  dps: number;
  range: number;
  speed: number;
  size: number;
  /** seconds between spawns at nest level 1 */
  interval: number;
  /** separation radius */
  sep: number;
  /** bot strength weight */
  weight: number;
}

export const UNIT_STATS: readonly UnitStats[] = [
  { name: 'Swarmer', hp: 10, dps: 4, range: 22, speed: 40, size: 4.4, interval: 1.4, sep: 6.5, weight: 1 },
  { name: 'Shield', hp: 34, dps: 4.5, range: 20, speed: 28, size: 6.6, interval: 3.4, sep: 9, weight: 3 },
  { name: 'Spear', hp: 8, dps: 4.4, range: 52, speed: 32, size: 4.2, interval: 2.2, sep: 6.5, weight: 1.4 },
  { name: 'Raider', hp: 6, dps: 3.2, range: 18, speed: 72, size: 3.6, interval: 0.9, sep: 5.5, weight: 0.65 },
  { name: 'Colossus', hp: 1100, dps: 26, range: 34, speed: 13, size: 18, interval: 0, sep: 20, weight: 40 },
];
/**
 * Rock-paper-scissors damage multipliers: DAMAGE_VS[attacker][target].
 * Lancers beat Tanks, Tanks beat Dots, Dots beat Lancers; Swifts are raiders.
 */
export const DAMAGE_VS: readonly (readonly number[])[] = [
  //  Dot  Tank Lancer Swift Colossus
  [1.0, 0.6, 1.7, 1.0, 0.8], // Dot
  [1.4, 1.0, 0.8, 1.2, 1.0], // Tank
  [0.75, 1.2, 1.0, 0.8, 1.5], // Lancer: Spears pierce giants too
  [1.0, 0.5, 1.0, 1.0, 0.6], // Swift
  [1.0, 1.0, 1.0, 1.0, 1.0], // Colossus
];

/** Signature traits, one per unit kind. */
export const TRAITS = {
  /** Dots: +perAlly damage per nearby friendly Dot, up to max */
  pack: { radius: 22, perAlly: 0.07, max: 0.7 },
  /** Tanks: enemies treat a Tank as this fraction of its real distance when picking targets */
  taunt: 0.45,
  /** Lancers: each shot also hits up to `extra` enemies within `radius` of the target (more in a denser blob, up to the cap: #459) */
  pierce: { radius: 14, extra: 2, damage: 0.3 },
  /** Swifts: count this many times when capturing or draining a nest */
  raidCapture: 3,
  /** Colossus: area stomp around itself every `every` ticks */
  stomp: { radius: 46, damage: 14, every: 2 * 30 },
};

/**
 * Positioning (#467): rules that make placing a type group pay. The counter
 * lean and Spear close damage are on, as approved in the #467 PR; local taunt
 * stays off (it measured worse). `?positioning=off` and POS=0 in `mix-probe`
 * turn them all off to compare. Mutable so probes and tests can switch them.
 */
export const POSITIONING = {
  /** Shields taunt only shooters within this distance of them (0 = anywhere in notice range) */
  tauntRange: 0,
  /** Counter preference: 0..1, how far the distance score leans on DAMAGE_VS[attacker][target] (0 = nearest only) */
  counter: 0.5,
  /** Spears deal `closeDmg` of their damage to targets inside `close` px (1 = off) */
  spearClose: 30,
  spearCloseDmg: 0.7,
};

/**
 * Elbow room (#511): a unit can be hit by at most `cap[kind]` short-range
 * attackers at once (every kind but the Spear, whose trait is range). Extra
 * attackers pick another target or press on. It stops a big Swarmer blob
 * crowding every Shield, which is why counters fade as armies grow (#511).
 * On, as approved in the #511 PR. ELBOW='{"on":false}' turns it off in probes.
 */
export const ELBOW = {
  on: true,
  /** by target kind: Swarmer, Shield, Spear, Raider, Colossus (0 = no cap) */
  cap: [4, 6, 4, 4, 0],
};

/**
 * Outriders (#513, #511): when a mixed group fights, its Raiders leave the
 * line for the nearest undefended enemy or neutral nest within `reach` and
 * drain it, instead of rushing in and dying first. They go back to their
 * order once the nest is their side's or a defender comes. A Raider-only
 * order fights as usual. On, as approved in the #515 PR. OUTRIDERS='{"on":false}' turns it off in probes.
 */
export const OUTRIDERS = {
  on: true,
  /** how far from the Raider a nest may be (px) */
  reach: 400,
  /** groupmates within this of the Raider count: one of another kind makes the group mixed, one fighting makes it engaged */
  group: 160,
  /** a nest is defended while an enemy unit stands within its ring plus this (px) */
  guard: 40,
  /** ticks between a Raider's checks */
  every: 10,
};

/**
 * Choose your start (#514): with MatchSetup.startPick on, each player may
 * retype their start nest during the opening and the first `secs` seconds
 * after GO, by the `start` command. Bots pick one of `types` at random at GO.
 * Spire is left out: a Spire start won 46% of four-way bot matches, because of
 * Spear siege (#468); see docs/reviews/2026-12-unit-hierarchy.md section 11.
 * Siege is off in both rulesets now; Spire stays out until it's measured again.
 */
export const START_PICK = {
  /** the types a start may become, in the picker's order */
  types: [0, 1, 3] as readonly number[],
  /** seconds after GO a pick is still taken */
  secs: 10,
  /** probes only: picks on in every match on a generated map, as if each setup had startPick (env START_PICK='{"all":true}') */
  all: false,
  /** probes only: the human proxy's pick (src/proxy/proxy.ts); -1 keeps its Hive */
  proxy: -1,
};

/**
 * Spear siege (#468): a Spear with no enemy unit to shoot fires on an
 * enemy-held nest whose ring is in its range and drains its control, even
 * while the nest is contested, and its hits on a unit standing on one drain
 * that nest too. Drain only: Spears never capture. 0.04: 10 Spears standing
 * off break a level-1 nest in about 11 s. Mutable so probes and tests can set it.
 * Both rulesets have it off for now (Rules.siege).
 */
export const SPEAR_SIEGE = {
  /** control one Spear drains a second from a level-1 nest; higher levels hold out longer, as in captureRate */
  drain: 0.04,
  /** a capital takes this share of it */
  capital: 0.5,
};

/**
 * Formation moves (#505): a move order to a group of more than one type puts
 * each type in its own row along the facing (group centre to order point),
 * and the group travels at its slowest member's pace. An order onto a nest
 * marches to a staging point, then settles on it. A group sent where another
 * marches in formation paces itself to arrive with it. With the quickMarch rule
 * (#526), the group marches at its members' mean pace instead (slower ones are
 * carried) and units ahead don't wait (quickFloor). On (`?formation=off` in
 * the dev server, `FORMATION='{"on":false}'` for probes, turn it off).
 */
export const FORMATION = {
  on: true,
  /** the Shield row's centre this far ahead of the middle row's, plus half of both rows' spread */
  shieldAhead: 10,
  /** the Spear row's centre this far behind the middle row's, plus half of both rows' spread */
  spearBehind: 10,
  /** the formation's half-width, in multiples of the whole group's arrival radius */
  width: 0.5,
  /** Raider wings this far outside the half-width */
  wing: 12,
  /** a row splits into lanes across the width, one per this many units, up to 3 */
  perLane: 10,
  /** a group whose centre is closer than this to the order point keeps the plain packing */
  minTravel: 30,
  /** a lane centre needs this much of its spread clear of walls, else the plain packing */
  clear: 0.6,
  /** an order onto a nest stages this far outside its ring before the final settle */
  stage: 20,
  /** timed flanks: an order within this of where other dots of the same player march arrives with them (0 = off) */
  sync: 200,
  /** the march schedule starts from this share of the group, by way to go (1 = the farthest; lower, a turn gets going sooner but the rows form later) */
  from: 0.9,
  /** a unit ahead of the march schedule slows to no less than this share of the pace, so the group keeps moving while its rows sort out */
  floor: 0.5,
  /** a unit ahead of the march schedule falls back onto it over this many seconds (0: over the whole way): longer, the rows sort out later but the front doesn't crawl */
  form: 3,
  /** timed flanks: a group paced to a formation arrives this many seconds after it (before it, if negative) */
  lag: 0,
  /** units within this many px of one another (in chains) march as one block on one schedule; blocks farther apart don't wait for each other. 0: the whole order is one block */
  near: 100,
  /**
   * Quick march (#526), with the quickMarch rule: a unit ahead of the march schedule keeps this share
   * of the pace (in place of `floor`). 1: it never slows to wait for the rest.
   */
  quickFloor: 1,
};

/**
 * Behaviour strains (#60): campaign rewards that add a rule, not just a
 * number. Each is off unless the faction's KindMods turn it on. PROVISIONAL
 * numbers (#68).
 */
export const STRAINS = {
  /** Swarm-call: a dying Swarmer rouses Swarmers this close for `ticks` (damage +call, speed ×speed) */
  call: { radius: 70, ticks: 2 * 30, speed: 1.2 },
  /** Phalanx: Shields count other Shields this close, up to `max` */
  phalanx: { radius: 26, max: 3 },
  /** Piercing: Spear shots carry this far past the target, hitting up to `extra` within `width` of the line */
  line: { reach: 90, width: 10, extra: 3, damage: 0.45 },
  /** Skirmish: Raiders below `flee` of their HP fall back to a nest, heal there at `heal` hp/s and return at `back` */
  skirmish: { flee: 0.35, back: 0.9, heal: 6 },
};

/** Pacts with a rule of their own (#60). PROVISIONAL numbers (#68). */
export const PACTS = {
  /** Blood price: a power costs one unit per this much energy it would have cost */
  bloodPerUnit: 6,
};

/** Power variants with a rule of their own (#60). Cluster's budget raised from 0.75 on measured impact (#68), its shells aimed at knots of enemies (#125); the rest PROVISIONAL. */
export const VARIANTS = {
  /** Cluster: three shells on the knots of enemies within `reach` of the aim point, each this much of the radius and budget, landing `stagger` ticks apart */
  cluster: { reach: 90, r: 0.6, budget: 0.9, stagger: 5 },
  /** Scorch: the impact's budget share, and a burn of `dps` that lasts `ticks` */
  scorch: { budget: 0.6, dps: 5, ticks: 6 * 30 },
  /** Implode: damage share (the knockback pulls in instead) */
  implode: { damage: 0.75 },
  /** Mend: share of full HP healed over the Surge */
  mend: { heal: 0.35 },
  /** Echo: ghosts per unit blinked (at most `max`), their HP and how long they last */
  echo: { per: 0.25, max: 6, hp: 20, ticks: 4 * 30 },
  /** Siphon: how long Lockdown rests after a siphoning lock ends, so it can't be chained */
  siphon: { rest: 5 * 30 },
};

/** units notice enemies this far beyond their attack range */
export const AGGRO_EXTRA = 26;
/** a unit shot from beyond its notice range turns on its attacker if it's within this much extra */
export const RETALIATE_EXTRA = 60;
/** when hit, a unit alerts idle allies this close, at most once per ALERT_EVERY ticks */
export const ALERT_RADIUS = 60;
export const ALERT_EVERY = 20;
/** how far an idle unit will chase from its order point */
export const LEASH = 90;
/** units holding a nest only chase enemies this far past its ring (or their own spread) */
export const HOLD_EXTRA = 18;
/** each unit re-searches for the nearest enemy every RETARGET ticks (staggered) */
export const RETARGET = 6;

export const NestType = { Hive: 0, Forge: 1, Spire: 2, Swift: 3, Bastion: 4 } as const;
export const NEST_NAMES = ['Hive', 'Forge', 'Spire', 'Den', 'Bastion'] as const;
/** every nest type unlocked (Faction.nestTypes default) */
export const ALL_NEST_TYPES = 0b11111;
/** unit kind spawned by each nest type; -1 = spawns nothing */
export const NEST_KIND: readonly number[] = [Kind.Dot, Kind.Tank, Kind.Lancer, Kind.Swift, Kind.Dot];
/** per-type spawn speed multiplier (Bastion trades production for defense) */
export const NEST_SPAWN_MULT: readonly number[] = [1, 1, 1, 1, 0.5];
export const NEST_RADIUS: readonly number[] = [26, 28, 26, 24, 25];
export const NEST_BLURB: readonly string[] = [
  'Spawns Swarmers: stronger in packs. They overrun Spears, but Shields stop them.',
  'Spawns Shields: draw enemy fire and stop Swarmers, but Spears pierce them. Unlocks Fortify (R).',
  'Spawns Spears: long range, splash. They pierce Shields, but Swarmers overrun them. Unlocks Barrage (F).',
  'Spawns Raiders: fast, fragile, capture nests 3× faster. Unlocks Blink (G).',
  'Spawns Swarmers slowly. Beam turret, shields nearby allies. Unlocks Lockdown (T).',
];
export const MAX_LEVEL = 3;
/** spawn speed multiplier by level (index = level) */
export const LEVEL_SPAWN_MULT: readonly number[] = [0, 1, 1.5, 2];
/** dots consumed to go from level L to L+1 (index = L) */
export const UPGRADE_COST: readonly number[] = [0, 12, 24, 0];

/**
 * Attune (#461): a player spends energy to retype one of their nests. It
 * loses a level (as a capture does, #460) and keeps spawning: no pause, as
 * decided, since a pause made attuning too costly. Below 1, `control` would
 * stop its spawns until it recovers. Not a capital, and never to or from a
 * Bastion. Off until the unit hierarchy is settled (#511). Mutable so probes
 * and tests can set it.
 */
export const ATTUNE = {
  on: false,
  /** energy: 15, down from 25, after the first walls playtest (#534) */
  cost: 15,
  /** control the nest drops to: 1 keeps it spawning; 0.25 would pause it about 9 s unattended */
  control: 1,
  /** levels the nest loses (never below 1) */
  levels: 1,
};
/**
 * Drawn walls (#534), with Rules.walls on (Tactical skirmishes and
 * rooms, and probes with RULES='{"base":"tactical","walls":true}'). A stroke
 * is cut into segments and one Shield stands in the middle of each. While it
 * is in place its segment stands, and it builds it up for energy. A standing
 * segment stops enemies (allies walk through) until its hit points run out,
 * and its Shield dies with it. A segment whose Shield leaves falls at once.
 * Every number is a proposal (#534).
 * Mutable so probes and tests can set it.
 */
export const WALLS = {
  /** px between posts: a Shield stands on each one that isn't joined to rock or another wall */
  space: 30,
  /** fewest Shields one stroke takes; it takes as many as its length needs, up to those selected (no cap, #534) */
  min: 2,
  /**
   * a segment's hit points. 600, up from 100 after playtests (#534): a party of 20 deals 80 or
   * more a second, and a segment that falls in a second is no wall.
   */
  hp: 600,
  /** hp a second its Shield builds or repairs: 10 s from the free start to full */
  build: 30,
  /** seconds after a segment was last struck before its Shield builds it up again: no repair under fire */
  calm: 4,
  /**
   * energy per hp built past the free start (WALLS.raise): finishing a segment costs 3,
   * a ring of 12 Shields 36, a wall of 50 about 150. The Shields standing in it are most of the price.
   */
  energy: 0.01,
  /**
   * a segment stands at this share of its hp, free, as soon as its Shield is in place.
   * When it breaks, its Shield dies with it.
   */
  raise: 0.5,
  /** an empty segment takes a Shield within this many px: a spare of the same order first, then any idle Shield of the owner's */
  refill: 260,
  /** half thickness of the barrier, past a unit's radius */
  thick: 3,
  /** damage to a segment, times the attacker's dps, by kind: Swarmer, Shield, Spear, Raider, Colossus. Spears break walls. */
  vs: [1, 0.5, 2, 0.4, 4] as readonly number[],
  /** a stroke's end this close to your own wall, rock or the map's edge joins it */
  snap: 24,
  /**
   * a wall keeps this far outside every nest's edge: a stroke drawn closer is pushed out to it, so
   * a ring takes a dozen Shields or more and can't be a tiny loop on the nest itself
   */
  clear: 30,
  /**
   * and this far outside an enemy's nest: past its turret's reach (96 at most), and a ring that
   * wide takes 28 Shields or more, so a nest can't be jailed cheaply (20 Shields at 30 px jailed a Hive)
   */
  clearFoe: 110,
  /**
   * powers hit segments too: Nova, Barrage and Scorch do this many times their damage to a unit,
   * to each enemy segment in their radius. At 10 a Nova takes 110 to 220 off a segment, a Barrage 120 to 200.
   */
  power: 10,
  /**
   * Guards: units posted behind a wall with the `guard` order stand `back` px behind it, `gap` apart,
   * in rows `row` apart. In place they hold their post instead of chasing, and any kind reaches `reach` px
   * (farther if its own range is). 80 covers a Spear striking the wall from its full range (about 59 px out)
   * from the first two rows. It was 1.5 times the unit's range: in a recorded game the guards were Raiders
   * and Shields, reached 27 to 30 px, and under one in ten was firing (#534).
   */
  guard: { back: 10, gap: 9, row: 8, reach: 80 },
  /**
   * what crossing a hostile standing segment costs a route, in px of walking: a unit goes round
   * a wall when that is shorter than this, and through it (breaking it) when it is not
   */
  route: 320,
  /** an enemy stopped at a wall walks round when an open end is this close along it; farther, it breaks through */
  detour: 90,
  /** Blink: 'stop' lands short of an enemy wall; 'free' jumps it */
  blink: 'stop' as 'stop' | 'free',
  /** how far short of the wall a stopped Blink lands, and how near a wall's end a jump may pass */
  blinkBack: 30,
  /**
   * Shelter, the entrenched economy (#534): a nest of yours enclosed by your
   * own standing walls spawns up to `gain` faster, building up over `ramp`
   * seconds; a breach starts it over. Joined walls, rock and the map's edge
   * all count toward one enclosure, of at most `area` px² (so a wall across a
   * map doesn't shelter half of it). `energy` adds that much energy a second
   * per sheltered nest at full ramp.
   */
  shelter: { gain: 0.25, ramp: 30, energy: 0, area: 500000 },
};

/**
 * Retype (#534), with Rules.retype on: attune (#461) for players in a normal
 * match, with a changeover. The nest drops to `control`, so it stops spawning
 * until it recovers (about 6 s at level 1, 3 s at level 2+); the energy and
 * the level it costs are ATTUNE's. A proposal.
 */
export const RETYPE = {
  control: 0.5,
};

/** The types a nest can be attuned to, in the card's order (#461). */
export const ATTUNE_TYPES: readonly number[] = [NestType.Hive, NestType.Forge, NestType.Spire, NestType.Swift];

/**
 * Doctrine (#461): the nest type a player holds most of, among Forge, Spire
 * and Den, once they hold `need` of it at full control, gives that type's
 * kind a strain: Phalanx Shields, Piercing Spears or Arsonist Raiders. One
 * doctrine at a time; a tie keeps the one held. Campaign strains of the same
 * name merge with it (the larger value), never add. `need` 0 is off.
 */
export const DOCTRINE = {
  need: 0,
  /** Phalanx for a Forge doctrine: damage taken off per Shield beside (as the campaign strain) */
  phalanx: 0.08,
  /** Arsonist for a Den doctrine: drain on enemy nests with your Raiders on them (as the campaign strain) */
  arson: 1.6,
};

/**
 * What nest levels add beyond spawn rate, so upgrading is a real choice
 * against expanding. `handover` says whether a level survives a capture.
 */
export const LEVEL = {
  /** level 2+: a light turret (Bastions and capitals already have one) */
  turret: { range: 70, dps: 5, targets: 1 },
  /** level 2+: control recovers this many times faster */
  recovery: 2,
  /** level 3: units spawn as veterans with this much HP */
  veteranHp: 1.35,
  /** level 3: the nest's power is this much stronger (duration, radius or range) */
  powerBoost: 1.35,
  /** each dot fed to a damaged nest restores this much control before counting toward a level */
  repair: 0.1,
  /**
   * A nest loses a level when it changes hands (#460), so a tall player isn't
   * building prizes for a wide one. 'capture' (the rule): a full capture
   * damages the nest, so it drops a level when a team captures a nest another
   * team's player held. That includes the old owner retaking a nest an enemy
   * captured from it. Knocking a nest to unowned costs nothing, so the owner or
   * an ally taking it back before anyone else captures it keeps the level.
   * 'neutralize': as a player's nest is knocked to unowned. Never for a nest
   * no player has held. 'off' keeps the level.
   */
  handover: 'capture' as 'off' | 'capture' | 'neutralize',
};
export const UPGRADE_PICK_RADIUS = 240;

export const BASTION = {
  range: 96,
  rangePerLevel: 16,
  /** player-owned turret damage per target */
  dps: 19,
  /** neutral Bastions hit softer so they aren't a trap to capture */
  neutralDps: 10,
  minControl: 0.5,
  aura: 0.65,
};

/** Turret damage per second and target count for a Bastion. */
export function bastionTurret(owner: number, level: number): { dps: number; targets: number } {
  return owner === NEUTRAL ? { dps: BASTION.neutralDps, targets: 1 } : { dps: BASTION.dps, targets: level };
}

/** Each player's starting nest: a built-in turret and stronger home armor, so a fast rush can't knock a player out early. */
export const CAPITAL = { range: 88, dps: 11, targets: 2, armor: 0.6 };

/**
 * Anti-snowball tuning.
 * - Production slows as an army grows past softCap + capPerNest * nests:
 *   mult = 1 / (1 + over / softScale). Sitting on one nest stalls early.
 * - Units near their own nests take less damage (home turf).
 * - Factions behind the leader charge energy faster.
 * - Each extra nest adds less production than the last.
 */
export const BALANCE = {
  homeRadius: 70,
  homeArmor: 0.75,
  underdogEnergy: 1.5,
  /** total production grows as nests^exp, so wide empires out-produce less */
  nestExponent: 0.9,
};

/**
 * Supply: your army can't grow past base + perNest per nest held (nests past
 * the first `fullNests` count `tail` each) + perLevel per upgrade level above
 * 1. At the cap your nests stop producing (nothing dies), so expanding is the
 * way to grow and hoarding at home stalls. Upkeep slows production as the army
 * nears the cap, which softens runaway leaders; it fades with escalation, and
 * escalation lifts the per-nest part by up to `escalation`x more, so leaders
 * can still close the match out.
 */
export const SUPPLY = {
  base: 20,
  perNest: 16,
  fullNests: 6,
  tail: 0.5,
  /** small: upgraded nests also escape upkeep, so more made Turtlers run away */
  perLevel: 3,
  escalation: 1,
  /** production slows by up to this share as the army nears the cap (quadratic in fill) */
  upkeep: 0.5,
};

/**
 * Late-game escalation. The comeback rules above keep the early game close,
 * but with many players they can hold everyone level forever. From `start`
 * they fade out over `ramp` ticks so every match gets an endgame.
 */
export const ESCALATION = { start: 5 * 60 * TICK_HZ, ramp: 3 * 60 * TICK_HZ };

/** 0 before escalation, rising to 1 once it is complete. */
export function escalation(tick: number): number {
  const t = (tick - ESCALATION.start) / ESCALATION.ramp;
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

export const ENERGY = { max: 100, passive: 0.9, kill: 0.2, capture: 15 };

export const POWER = {
  /** Surge's base price; each selected dot adds `surgePerDot` (#469). */
  surgeCost: 15,
  /**
   * Surge priced by its selection (#469), so surging a whole blob costs more
   * than a detachment. Short of energy, a Surge takes the dots it can pay for.
   */
  surgePerDot: 0.75,
  /**
   * Own-kind pricing (#469): a dot of a power's own kind (POWER_OWN) adds this
   * instead of the per-dot price, so selecting that type is the cheap way to
   * cast. Equal to the per-dot price: no difference (off).
   */
  surgePerOwn: 0.4,
  surgeTicks: 6 * TICK_HZ,
  surgeSpeed: 1.7,
  surgeDmg: 1.6,
  /** damage taken multiplier while surged */
  surgeArmor: 0.7,
  novaCost: 60,
  novaDamage: 22,
  novaSacrifice: 0.2,
  novaKnock: 110,
  /**
   * Nova reach from the middle of the casting dots: base + growth * sqrt(dots),
   * up to max. A lower growth or max makes a big blob's Nova less of a sweep (#459).
   */
  novaRadiusBase: 70,
  novaRadiusGrowth: 5,
  novaRadiusMax: 120,

  // Nest-granted powers: available while you hold a nest of that type.
  /** Forge: selected dots take less damage but move slower */
  fortifyCost: 10,
  /** Fortify priced by its selection (#469): each dot adds this, each Shield `fortifyPerOwn`. 0 and 0: a flat price. */
  fortifyPerDot: 0.4,
  fortifyPerOwn: 0.1,
  fortifyTicks: 5 * TICK_HZ,
  fortifyArmor: 0.5,
  fortifySlow: 0.55,
  /**
   * Cover (#469): a fortified Shield takes this share of the damage dealt to
   * its owner's other dots within `fortifyCoverRadius`, so Fortify on the
   * Shields guards the army around them. 0: off.
   */
  fortifyCover: 0.5,
  fortifyCoverRadius: 32,
  /** Spire: telegraphed artillery strike at a point, launched from one of your nests */
  barrageCost: 40,
  /** the shell flies at a fixed speed (px/s) after a short launch, so longer shots give more warning */
  barrageLaunch: 0.6,
  barrageSpeed: 320,
  barrageRadius: 58,
  /** most damage one unit takes (at the center; 60% at the edge) */
  barrageDamage: 20,
  /** the target must be this close to a nest you own (#41) */
  barrageRange: 450,
  /** total damage one strike spreads over everything it hits, so a packed blob isn't wiped */
  barrageBudget: 250,
  /**
   * Extra budget per hostile unit under a player's strike, so a denser blob
   * loses more to one shell (#459). 0: the budget stays fixed.
   */
  barragePerHit: 3,
  /** Swift: teleport the selected group toward a point */
  blinkCost: 12,
  /** Blink priced by its selection (#469): each dot adds this, each Raider `blinkPerOwn`. 0 and 0: a flat price. */
  blinkPerDot: 0.4,
  blinkPerOwn: 0.1,
  blinkRange: 180,
  /** Bastion: stop an enemy nest from spawning or recovering control */
  lockdownCost: 35,
  lockdownTicks: 8 * TICK_HZ,
};

/**
 * Each selection power's own kinds (#469), a bit per Kind: the dots it prices
 * at its `PerOwn` rate. Surge suits the fast attackers, Fortify the Shields,
 * Blink the Raiders.
 */
export const POWER_OWN = {
  surge: (1 << Kind.Dot) | (1 << Kind.Swift),
  fortify: 1 << Kind.Tank,
  blink: 1 << Kind.Swift,
} as const;
export type GroupPower = keyof typeof POWER_OWN;

/**
 * Warp (#407): a gate a player opens between two nests their team holds, on
 * Large and Giant maps. The caster's team's move orders route through it when
 * that's shorter; enemies go through only by ordering onto its entry ring.
 * Numbers from the design note; they still need probe numbers and an OK.
 */
export const WARP = {
  /** flat energy cost (no selection: a gate is for the team) */
  cost: 40,
  /** dots of the caster's team that may pass; enemies ride free */
  capacity: 80,
  /** dots passing per second, as an integer accumulator over TICK_HZ */
  rate: 36,
  /** ticks between the cast and the gate opening */
  windup: 2 * TICK_HZ,
  /** ticks the gate stays open */
  open: 15 * TICK_HZ,
  /** ticks after it closes before its caster can open another */
  cooldown: 20 * TICK_HZ,
  /** each end sits within this of the team nest it anchors to */
  hop: 120,
  /** the ends must be at least this far apart, walking */
  apart: 600,
  /** dots this close to either end pass; an order inside a ring goes through (bigger to hit, #452) */
  ring: 36,
  /** dots come out this far outside the far ring, plus a little per dot */
  spread: 14,
  /** outward speed (px/s) a dot pops out of the exit with */
  pop: 60,
};

/**
 * Map gates (#408): fixed gate pairs placed with Large and Giant maps. Each
 * end stands on its own in open ground and is taken like a weak nest: no
 * garrison, no defence, no production. It stays with whoever took it last.
 * Throughput is WARP.rate.
 */
export const MAP_GATE = {
  /** ring radius: bigger than a cast gate's, so it reads as a place */
  ring: 50,
  /** dots this close to an end count toward taking it */
  zone: 70,
  /** dots go through only this close to an end's centre: into the black hole, not just the ring */
  enter: 22,
  /** an end is taken this many times faster than a level-1 nest */
  capture: 2,
  /** the two ends are at least this share of the map's long side apart, walking */
  apart: 1 / 3,
  /** an end stands at least this far from any nest's centre */
  clear: 150,
  /** ends of different gates stand at least this far apart */
  spacing: 260,
  /** each teammate's arrivals gather at their own spot, fanned by this angle (radians) round the exit */
  fan: 0.75,
  /** at most this many gates on a map: a few to contest, not a rush lane per start */
  most: 4,
  /** this share of Large and Giant maps has none */
  none: 0.15,
};

/** Which nest type grants each power. */
export const POWER_NEST = { fortify: 1, barrage: 2, blink: 3, lockdown: 4 } as const;
export type NestPower = keyof typeof POWER_NEST;

export const DOMINATION = {
  /** share of all nests a team must hold, by map size; large maps need less so endgames don't drag */
  share: { small: 0.7, medium: 0.7, large: 0.6, giant: 0.6 } as Record<string, number>,
  /**
   * Team matches (#213): a team starts with its players' slice of the map, so it
   * must hold that slice plus this share of the rest. 2v2 needs 80%; in a 3v2,
   * the three need 84% and the two 76%. A lone player among teams lands near
   * the FFA share. Above 0.5 so that beating one of two rivals is never enough;
   * the same on every size, since in bot probes (scripts/team-dom-probe.ts) it
   * fires once the losers have lost ~85-90% of their land, on medium and large.
   */
  take: 0.6,
  ticks: 30 * TICK_HZ,
};

/**
 * Key nests (#87): a campaign Domination battle is scored on its key nests,
 * king of the hill. The team holding the most key nests uncontested scores a
 * point a tick for each of them (#255: nobody else scores, and nobody does on a
 * tie at the top), and wins at `points` per key nest (all of them held: `points`
 * ticks; half of them: twice that). Nothing pauses or resets, so a split map
 * still ends. Past `threat` of the target a team is the one everyone stops.
 * Key nests sit away from every start, are sealed for the first `seal` ticks
 * (no one can take them), and start with `garrison` times the guards, so a
 * rusher can't grab them early.
 */
export const KEYS = {
  points: 45 * TICK_HZ,
  threat: 0.5,
  seal: 60 * TICK_HZ,
  garrison: 1.5,
  /** key nests are at least this far apart (px) */
  apart: 220,
  /**
   * The score to win counts at most this many key nests (#232): with more,
   * holding them all wins sooner than `points`, and holding one never takes
   * longer than `points` × this, however many players there are.
   */
  maxScored: 4,
  /** the big countdown banner shows while the side soonest to win is this close and still scoring (#254) */
  banner: 15 * TICK_HZ,
};

/**
 * Conquest's late Bloom surge (#87): past `after` seconds, a warning, then a
 * wave of Bloom swarms every `every` seconds from the map's edges, each `grow`
 * times the last (up to `max` a swarm), so turtles can't stall a Conquest to the end.
 */
export const SURGE = {
  after: 360,
  warn: 20,
  every: 30,
  size: 18,
  grow: 1.25,
  /** swarms per wave, from spawns spread round the edge */
  swarms: 2,
  /** no swarm bigger than this, so a long battle's waves can't fill the unit pool */
  max: 60,
};

/** Terrain: walls block movement and line of fire; fields change movement and fights. */
export const TERRAIN = {
  /** pathing keeps tile centers this far from walls */
  wallMargin: 6,
  /** the same on the finer grid of the `gaps` rule (#456): just over a Shield's radius, so what is open fits every dot */
  fineMargin: 3.4,
  /** largest unit radius, for bucketing walls by cell */
  maxUnitRadius: 4,
  /** shots may graze this far into a wall's edge */
  losGrace: 3,
  /** flow-field cost multipliers: units route around slow or dangerous ground when it pays */
  nebulaCost: 1.6,
  /** low enough that a thin rift line is worth cutting across; long seams and pools still add up */
  riftCost: 1.8,
  /**
   * ...but heat builds with time inside (#58), so the core of a wide rift (a
   * pool or a rift sea, wider than `riftWide`) costs far more, from `riftDeep` in.
   * Rift lines are thinner, so crossing one stays cheap.
   */
  riftWide: 20,
  riftDeep: 8,
  riftDeepCost: 6,
  /**
   * Flow fields (terrain/fields.ts): the pages of 8x8 tiles kept for all targets together, 256 bytes
   * each (at most 65,535), and the most targets kept. Past either, the least recently used quarter goes.
   * A unit needs the one to four pages it stands on each tick, so the pages must outnumber those.
   * None of these change the sim, only its speed and memory.
   */
  flowPages: 32768,
  maxFields: 10000,
  /** how far past the asker's own way a search goes, in tenths of a tile: a unit shoved about stays on known tiles */
  flowSlack: 40,
  /** Nebula: movement speed multiplier */
  nebulaSlow: 0.55,
  /**
   * Rift (#58): heat builds while a unit stands in it (one tick per tick, up to
   * `heatTicks`) and drains `cool` ticks per tick outside. Damage per second
   * climbs from `minDps` to `maxDps` with heat squared: a dash costs a scratch,
   * staying or fighting inside kills.
   */
  rift: { minDps: 1, maxDps: 12, heatTicks: 3 * TICK_HZ, cool: 2 },
  /** Crystal: energy per second for the only team standing on it */
  crystalEnergy: 1.1,
};

/** Living-map events: mechanics shared by every intensity preset (see EVENT_PRESETS in mapgen). */
export const EVENTS = {
  /** wild swarm: how often it picks a new target, and how far it looks */
  swarmRethink: 2 * TICK_HZ,
  swarmSense: 120,
  /** a swarm is skipped while this many wild units are already out, as a multiple of its size */
  swarmMaxOut: 1.5,
  /** Supply drop */
  dropTelegraph: 8 * TICK_HZ,
  dropLifetime: 60 * TICK_HZ,
  dropRadius: 34,
  /** capture progress per second: base + perUnit * min(units, 20) */
  dropBase: 0.05,
  dropPerUnit: 0.006,
  dropEnergy: 40,
  /** chance a drop lands at the spot nearest the weakest player */
  dropNearWeakest: 0.6,
  /** extra energy instead of a free upgrade when no nest can level up */
  dropEnergyNoUpgrade: 30,
  /** Garrison regrowth: an unowned nest nobody visits this long goes wild again */
  revertAfter: 45 * TICK_HZ,
  revertGarrison: 4,
};
