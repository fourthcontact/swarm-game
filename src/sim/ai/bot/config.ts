// A bot's configuration (#344): names, the difficulty and personality tables,
// and the knobs the think steps read. No sim imports, so net, UI and the codec
// can load these without loading Bot. scripts/env.ts patches DIFFICULTY,
// PERSONALITY, CROWD and CHOKE_BOT in place, so they stay the same objects.

export type Personality = 'rusher' | 'turtler' | 'expander' | 'opportunist';
export const PERSONALITIES: readonly Personality[] = ['rusher', 'turtler', 'expander', 'opportunist'];
/**
 * Names by difficulty index. Beginner (#117) came last, so it's index 4: the
 * indices stored in settings, recordings, campaign nodes and the wire keep
 * their meaning. Pickers list them easiest first, in `DIFFICULTY_ORDER`.
 */
export const DIFFICULTY_NAMES = ['Easy', 'Normal', 'Hard', 'Brutal', 'Beginner'] as const;
/** The Beginner bot's index (#117). */
export const BEGINNER = 4;
/** Difficulty indices easiest first, for pickers. */
export const DIFFICULTY_ORDER: readonly number[] = [BEGINNER, 0, 1, 2, 3];
/** One line on who each difficulty is for, by index. */
export const DIFFICULTY_BLURBS: readonly string[] = [
  'For players who know the basics.',
  'A fair fight once you\'re comfortable.',
  'Fast, grouped attacks and well-timed powers.',
  'Hard, with 1.5× production. Expect to lose.',
  'For your first matches: slow, gentle attacks you can recover from.',
];
/** Is `d` a known difficulty index? Bound by the knobs it indexes into (a test keeps the names, blurbs and knobs the same length). */
export const validDifficulty = (d: unknown): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) < DIFFICULTY.length;

export interface BotConfig {
  difficulty: number; // an index into DIFFICULTY (BEGINNER is 4)
  personality: Personality;
  /** tutorial opponent: defends and expands on its own half, never attacks players */
  passive?: boolean;
  /** override the difficulty's choke odds (A/B probes) */
  choke?: number;
  /** false: never casts powers, whatever the difficulty (campaign Swarmlord) */
  powers?: false;
  /** a warlord holding the match's citadel (#100): it keeps it garrisoned and defends it first */
  citadel?: boolean;
  /** false: plays Domination without the key-nest plan (#401), as bots did before it (A/B probes) */
  keyPlan?: false;
  /** probes only (#403): stands in for a human ally. It sends flags as a player would and never answers them */
  standIn?: boolean;
  /** probes only (#403): false, it neither answers nor sends flags */
  flags?: false;
}

export interface DifficultyKnobs {
  /** ticks between decisions */
  think: number;
  /** extra force a bot wants over the defenders before attacking */
  margin: number;
  powers: boolean;
  upgradeSkill: number;
  /** randomness in target scoring */
  noise: number;
  /** production multiplier (only Brutal cheats) */
  prod: number;
  /** share of the home reserve kept during the opening (humans keep none) */
  openReserve: number;
  /** fight size (own and hostile units) worth a Surge */
  surgeAt: number;
  /** energy at which a bot stops saving and spends on any real fight (income is wasted at the max) */
  dumpAt: number;
  /** odds of moving dots out from under an incoming Barrage */
  dodge: number;
  /** odds a decision plays the map's chokepoints: stage outside a mouth before pushing in, meet attackers at it (#25) */
  choke: number;
  /** energy kept back on top of a Surge's cost before surging */
  surgeSave: number;
  /** attack group size, as a multiple of what the target needs */
  push: number;
  /** a gentle bot (#117): players' nests are worth `players` as much, never before `grace` ticks, only in turns, and personalities are toned down */
  gentle?: Gentle;
}

/** How a gentle bot (Beginner, #117) treats players (human seats). */
export interface Gentle {
  /** ticks before it first attacks a player's nest */
  grace: number;
  /** after the grace: ticks in each turn of attacking players. Gentle bots take turns, so only one at a time goes after players */
  turn: number;
  /** ticks of rest after each turn */
  rest: number;
  /** value of a player's nest, relative to a bot's */
  players: number;
}

export const DIFFICULTY: readonly DifficultyKnobs[] = [
  { think: 80, margin: 1.9, powers: false, upgradeSkill: 0.35, noise: 0.6, prod: 1, openReserve: 1, surgeAt: 10, dumpAt: 101, dodge: 0, choke: 0, surgeSave: 0, push: 1.6 },
  { think: 45, margin: 1.45, powers: true, upgradeSkill: 0.7, noise: 0.3, prod: 1, openReserve: 0.5, surgeAt: 8, dumpAt: 95, dodge: 0.5, choke: 0.35, surgeSave: 0, push: 1.6 },
  { think: 24, margin: 1.25, powers: true, upgradeSkill: 1, noise: 0.12, prod: 1, openReserve: 0, surgeAt: 6, dumpAt: 85, dodge: 0.85, choke: 1, surgeSave: 25, push: 1.6 },
  { think: 14, margin: 1.15, powers: true, upgradeSkill: 1, noise: 0.06, prod: 1.5, openReserve: 0, surgeAt: 6, dumpAt: 85, dodge: 1, choke: 1, surgeSave: 25, push: 1.6 },
  // Beginner (#117): slow, wary, no powers, a little less production, and gentle with players.
  {
    think: 110, margin: 2.6, powers: false, upgradeSkill: 0.1, noise: 0.7, prod: 0.85, openReserve: 1, surgeAt: 10, dumpAt: 101, dodge: 0, choke: 0, surgeSave: 0, push: 1.15,
    gentle: { grace: 90 * 30, turn: 20 * 30, rest: 40 * 30, players: 0.6 },
  },
];

/** Distance from a player's nest within which a gentle bot's dots count as arrived, not marching (#117). */
export const RECALL_NEAR = 90;

/** A gentle bot's personality: aggression toned down, the rest kept for variety. */
export const tame = (p: PersonalityKnobs): PersonalityKnobs => ({ ...p, enemy: Math.min(p.enemy, 1), reach: Math.min(p.reach, 1), reserve: Math.max(p.reserve, 0.25), eagerSurge: false });

export interface PersonalityKnobs {
  neutral: number;
  enemy: number;
  margin: number;
  upgrade: number;
  /** fraction of the army kept home */
  reserve: number;
  /** bonus for hitting the weakest rival */
  weakest: number;
  bastion: number;
  /** bonus for enemy nests someone else is already fighting over */
  vulture: number;
  /** surge in any real fight instead of saving energy for Nova */
  eagerSurge: boolean;
  /** distance penalty multiplier: higher keeps fights closer to home */
  reach: number;
  /** appetite for holding energy crystals */
  crystal: number;
  /** appetite for finishing a Colossus */
  colossus: number;
}

export const PERSONALITY: Record<Personality, PersonalityKnobs> = {
  rusher: { neutral: 1.3, enemy: 1.5, margin: 1.0, upgrade: 0.9, reserve: 0.15, weakest: 1, bastion: 0.6, vulture: 1, eagerSurge: true, reach: 1.3, crystal: 0.6, colossus: 1.2 },
  turtler: { neutral: 1.0, enemy: 0.8, margin: 1.3, upgrade: 1.3, reserve: 0.28, weakest: 1, bastion: 1.8, vulture: 1, eagerSurge: false, reach: 1, crystal: 1.2, colossus: 0.7 },
  expander: { neutral: 1.5, enemy: 0.9, margin: 1.0, upgrade: 0.9, reserve: 0.18, weakest: 1, bastion: 0.9, vulture: 1, eagerSurge: false, reach: 1, crystal: 1, colossus: 0.9 },
  opportunist: { neutral: 1.0, enemy: 1.2, margin: 1.0, upgrade: 1.0, reserve: 0.2, weakest: 1.8, bastion: 1, vulture: 2.2, eagerSurge: false, reach: 1, crystal: 0.8, colossus: 1.6 },
};

/** ticks before a bot reacts to an announced Barrage */
export const DODGE_REACT = 8;

/**
 * Opening phase: all bots favor neutral nests and mostly leave players alone,
 * so aggressive personalities don't bleed out before they have an economy.
 */
export const OPENING = { ticks: 90 * 30, neutral: 1.6, enemy: 0.35,
  /** nests held before crystals are worth a squad during the opening */
  crystalNests: 3 };

/** Energy bots keep banked for a Nova once their army is this big. */
export const NOVA_RESERVE = { minArmy: 30, energy: 25 };

/** Breaking a rival's domination. */
export const DOM_BOT = { value: 3, margin: 1.05 };
/** Key nests (#87): worth this much more once open; while sealed, only worth staging near. */
export const KEY_BOT = { value: 2.5, sealed: 0.6 };
/** A warlord's citadel (#100): the share of its army kept there, how close counts as there, how hard and from how far it's defended. */
export const CITADEL_BOT = {
  reserve: 0.15,
  near: 150,
  defend: 1.2,
  reach: 700,
  /** it turtles: nests further than `home` from the citadel are worth this share */
  home: 520,
  far: 0.35,
};

/** A bot that can't afford its best target yet takes a lesser one only up to `detour` times as far away, and saves up otherwise (#456). */
export const SAVE_UP = { detour: 1.5 };

/** At (near) the supply cap: reserve share, attack margin and nest value multipliers. */
export const SUPPLY_BOT = { near: 0.92, reserve: 0.4, margin: 0.85, value: 1.3 };

/** Feeding nests. */
/**
 * Attuning nests (#461), only while ATTUNE is on. A bot retypes a safe nest
 * toward the counter of what its rivals field, or to complete a doctrine.
 */
export const ATTUNE_BOT = {
  /**
   * chance per think, times upgradeSkill, so easy bots attune less. 0 (#461):
   * every attune policy probed left bots weaker, since the counter wheel
   * doesn't hold in fights yet; probes set it (ATTUNE_BOT) to measure again.
   */
  chance: 0,
  /** energy kept over the cost, for powers */
  spare: 15,
  /** least gain in counter value worth an attune (counterBonus units) */
  gain: 0.35,
  /** a level-2 nest needs this much more gain per level an attune costs (ATTUNE.levels) */
  level2: 0.2,
  /** value of a type that completes a doctrine, or adds to the one held */
  pair: 0.3,
  held: 0.15,
  /** 1: counter only the rival whose nests are nearest home, not every rival's army together */
  nearest: 0,
  /** 1: never retype a Hive, nor make one: attunes only move between Forge, Spire and Den */
  keepHive: 0,
};

/**
 * Drawn walls and retype (#534), only with those rules on. Proposals: they
 * need the owner's OK, like any bot knob.
 */
export const WALL_BOT = {
  /** chance per think, times upgradeSkill, to ring a threatened nest with idle Shields nearby */
  chance: 0.5,
  /** chance per think, times upgradeSkill, to ring a quiet level-2+ nest for shelter */
  calm: 0.08,
  /** fewest idle Shields within `reach` of the nest to try */
  min: 6,
  /** most Shields a bot puts in one ring (players have no cap) */
  max: 16,
  /** a line across a nest's mouth: how far past the rock each end is drawn, spare Shields sent with it, and how far it counts enemies */
  mouthPad: 24,
  mouthSpare: 1,
  mouthWatch: 160,
  reach: 360,
  /** energy kept for the wall to build */
  energy: 30,
  /**
   * a wall counts as this much defence per hp of its weakest standing segment, the one an attack
   * opens (a full one: 24, about 8 Shields' weight; less with Spears). It counts for the owner's
   * nests beside it, and for any target it stands in the way of.
   */
  perHp: 0.04,
  /** share of wall defence Spears discount, at an all-Spear army */
  spearCut: 0.7,
  /** Spears taken first into an attack on a walled nest, as a share of the group */
  spears: 0.4,
  /**
   * Guards: with enemies within `guardWatch` px of one of its walls, or the wall struck in the last
   * `guardHit` seconds, a bot posts idle units near it behind it with the `guard` order: chance `guard`
   * per think, times upgradeSkill; one for each enemy there, at most `guardPer` a segment; Spears first.
   * They stay while the threat does, then are free for other orders. An enemy holding or guarding a
   * wall of its own isn't a threat, and all a bot's guards together are at most `guardShare` of its
   * army (`guardFloor` in a small one), the most threatened walls first. Without that, two walls in
   * sight of each other pinned both garrisons for good, and no bot had dots left to attack with.
   */
  guard: 0.6,
  guardWatch: 160,
  guardHit: 5,
  guardPer: 2,
  guardShare: 0.15,
  guardFloor: 8,
  /** retype under Rules.retype: chance per think, times upgradeSkill (ATTUNE_BOT's policy otherwise) */
  retype: 0.15,
};

/** The all-in (allIn.ts, #534), only with Rules.walls on. Times in seconds. `every: 0` turns it off. */
export const ALL_IN = {
  /** none before this, nor before escalation is complete */
  from: 1020,
  /** each stretch of this long is one side's turn, picked by the match's seed */
  every: 60,
  /** ...and it goes in the first `start` of its turn or not at all */
  start: 3,
  /** a bot with fewer dots than this doesn't */
  min: 40,
  /** gathering: at most this long, or until `ready` of them are within `gather` px */
  muster: 25,
  gather: 190,
  ready: 0.75,
  /** a nest not taken in this long is left for another */
  leg: 45,
  /** picking a nest: its defence plus `base`, times 1 + the way there over `reach` px */
  base: 15,
  reach: 250,
  /** over once this few are left, or this share of those that set out */
  spent: 10,
  quit: 0.12,
};

export const UPGRADE_BOT = {
  /** repair an owned nest below this control once nobody threatens it */
  repairBelow: 0.75,
  /** idle dots nearby, as a multiple of the cost, before levelling up */
  slack: 1.3,
  /** stop levelling up this far into escalation: it won't pay back */
  lateRamp: 0.5,
};

/**
 * Weigh a player's nest at the level a capture leaves it (#460). Off: with
 * the level drop on, it made bots attack upgraded nests less, and matches
 * stalled more often (takeoff-probe timeouts 25 -> 42 of 400).
 */
export const LEVEL_BOT = { expectDrop: false };

/** Supply drops and the Colossus. */
export const EVENT_BOT = {
  /** start walking this many ticks before a drop lands */
  dropLead: 10 * 30,
  dropValue: 2.5,
  dropTrip: 900,
  leaderDropValue: 0.6,
  leaderDropTrip: 450,
  dropSquad: 8,
  /** go for a Colossus below this hp fraction (times personality appetite) */
  colossusFinish: 0.35,
  colossusValue: 3,
  colossusTrip: 700,
};

/** Crystal squads: how many units hold one, and how far bots will walk for it. */
export const CRYSTAL = { guard: 5, maxTrip: 650 };

/** Playing chokepoints (#25). The switches are for A/B probes. */
export const CHOKE_BOT = {
  /** meet attackers of a threatened nest at its mouth */
  defend: true,
  stage: true,
  flank: true,
  /** an attack pushes in once this share of the group is at the staging point */
  gather: 0.75,
  gatherRadius: 70,
  /** ...or after this long */
  stageTicks: 12 * 30,
  /** give up on a staged attack below this share of the group */
  minLeft: 0.4,
  /** extra walking px a defended mouth is worth avoiding, per defender */
  flankCost: 35,
};

/**
 * FFA pile-ons: a rival other players are already attacking is worth less to
 * us. Without this every bot sees the same undefended nests and jumps the same
 * player at once, which reads as scripted (#28).
 */
export const CROWD = {
  /** value falls to 1 / (1 + k * others' attackers / our army) */
  k: 1,
  /** px around a nest where an order point counts as attacking it */
  near: 40,
  /** our army never counts as smaller than this */
  minArmy: 20,
  /** before the runaway rule can kick in, rivals farther than the nearest one are worth up to this much less */
  neighbor: 0.5,
};

/** When bots start ganging up on the leader. */
export const RUNAWAY = {
  afterTicks: 100 * 30,
  minUnits: 70,
  /** leader's share of all units where the bonus starts */
  share: 0.4,
  /** leader size relative to this bot where the bonus starts */
  vsMe: 1.4,
};

/** How well a bot plays Domination's key nests (#401), per difficulty. */
export interface KeyPlanKnobs {
  /** dots kept on each key nest it holds while nobody is near */
  hold: number;
  /** extra dots on a held key nest per unit of hostile weight within KEY_PLAN.near */
  threat: number;
  /** most of the army kept on key nests in all */
  holdMax: number;
  /** share of the army sent straight at an enemy's scoring key nest, at full urgency */
  contest: number;
  /** urgency from which that share goes straight there, even too few to retake it */
  sendAt: number;
  /** the attack values the key nest to contest this much more at full urgency */
  push: number;
  /** ...and attacks it on this margin over its defenders */
  margin: number;
  /** urgency while an enemy scores on key nests at all, before its score adds to it */
  floor: number;
  /** urgency while an enemy holds key nests but nobody scores (a tie at the top) */
  take: number;
}

/**
 * The key-nest plan's knobs (#401) by difficulty index; null plays without it.
 * Beginner has none: a new player's key nests are left to the general targeting.
 */
export const KEY_PLANS: readonly (KeyPlanKnobs | null)[] = [
  { hold: 3, threat: 0.5, holdMax: 0.15, contest: 0.3, sendAt: 1.1, push: 1, margin: 1.5, floor: 0, take: 0 },
  { hold: 5, threat: 0.8, holdMax: 0.25, contest: 0.5, sendAt: 0.9, push: 2, margin: 1.2, floor: 0.2, take: 0.1 },
  { hold: 6, threat: 1, holdMax: 0.3, contest: 0.7, sendAt: 0.8, push: 3, margin: 1.05, floor: 0.3, take: 0.2 },
  { hold: 8, threat: 1.1, holdMax: 0.35, contest: 0.85, sendAt: 0.7, push: 4, margin: 1, floor: 0.4, take: 0.3 },
  null,
];

/**
 * The key-nest plan (#401): how far around a key nest counts as a threat, and
 * how far a garrison is pulled from. `split`: allied bots contest different
 * key nests; `teamHold`: bots with allies on the plan garrison too. Both are
 * off: in 2v2 probes a team that struck together and kept no garrison did best.
 */
export const KEY_PLAN = { near: 260, pull: 600, split: false, teamHold: false,
  /** a key nest of the side owning the most is worth this many times another when picking one to contest */
  leader: 3 };

/** Personality scales the key-nest plan (#401): turtlers garrison more, rushers contest more. */
export const KEY_PLAN_PERSONALITY: Record<Personality, { hold: number; contest: number }> = {
  rusher: { hold: 0.7, contest: 1.2 },
  turtler: { hold: 1.4, contest: 0.8 },
  expander: { hold: 1, contest: 1 },
  opportunist: { hold: 0.9, contest: 1.1 },
};

/**
 * Flags (#403): bots answer their allies' flags and flag for help themselves.
 * Separate tables, not new columns in DIFFICULTY and PERSONALITY, so the
 * shipped knobs stay as they were. `read` and `send` are switches for A/B probes.
 */
export const FLAG_BOT = {
  read: true,
  send: true,
  /** farthest walk (px, from home) a bot goes to answer a flag */
  reach: 1300,
  /** px around a flag whose dots count as its fight */
  near: 160,
  /** a nest counts toward stress once enemies there are at least this strong */
  riskMin: 4,
  /** how much dots on the move elsewhere (not idle, not fighting) add to stress */
  committed: 0.6,
  /** share of its home reserve a bot keeps back when it answers a flag */
  keep: 0.5,
  /** one teammate answers a flag; the next in line steps in after this many seconds each with no yes */
  handoff: 3,
  /** once a teammate said yes, others still come when the enemies at the flag are at least this strong */
  more: 30,
  /** fewest dots worth sending: a bot that can't spare this many says no */
  minSend: 6,
  /** the fewest for an Attack (#446): joining with a few dots helps when the ally's army does the bulk */
  minJoin: 4,
  /** Attack (#446): the most of its dots on the move a bot turns to the flag, and the px within which they're near enough to turn */
  peel: 0.5,
  turn: 500,
  /** dots this close (px) to their order point are about to land, and aren't turned away */
  landing: 120,
  /** seconds a bot short of dots waits for those coming home before it says no (#446) */
  defer: 5,
  /** a Help or Defend with no enemies there yet still gets this many */
  guard: 8,
  /** Going: a nest an ally is heading to is worth this share to us, within `goingNear` px of the flag */
  going: 0.3,
  goingNear: 120,
  /** Attack (#446): a rival nest an ally flagged Attack or Going on is worth this much more to us, so our next attack goes there too */
  aligned: 1.6,
  /** a nest a bot can't hold alone: enemies at least this strong, and stronger than all its dots within `holdReach` */
  helpMin: 8,
  holdReach: 480,
  /** an ally is in range to help with at least `allyMin` dots within `allyReach` px of the nest */
  allyMin: 5,
  allyReach: 1100,
  /** an attack worth an Attack flag: at least this many dots, on a rival's nest */
  attackMin: 12,
  /** spam limits: seconds between one bot's flags, and before it flags the same nest again */
  cooldown: 20,
  repeat: 60,
  /** live flags from bots, per team */
  teamCap: 2,
  /** Danger (#451): bots heed allies' Danger flags (a switch for A/B probes) */
  danger: true,
  /** a target within `dangerNear` px of an ally's Danger flag, or whose straight line from home passes that close, is worth this share */
  avoid: 0.35,
  dangerNear: 260,
  /** ...unless the dots it could send are `outnumber` times the enemies at the flag, counted as at least `dangerMin` (a flag on empty ground warns of an army on its way) */
  outnumber: 2,
  dangerMin: 12,
  /** a nest of its own within `dangerHome` px of a Danger flag (past the nest's edge) gets this many home reserves' worth of dots, at least `guard` */
  dangerHome: 300,
  dangerKeep: 1,
};

/**
 * By difficulty index (as DIFFICULTY): odds a bot answers a flag, the share of
 * its spare dots it sends, and `calm`, the most stress (0..1, see `stressOf`)
 * at which it still looks at a flag.
 */
export const FLAG_DIFFICULTY: readonly { answer: number; give: number; calm: number }[] = [
  { answer: 0.5, give: 0.45, calm: 0.4 }, // Easy
  { answer: 0.75, give: 0.6, calm: 0.5 }, // Normal
  { answer: 0.9, give: 0.7, calm: 0.6 }, // Hard
  { answer: 1, give: 0.75, calm: 0.7 }, // Brutal
  { answer: 0.8, give: 0.5, calm: 0.55 }, // Beginner: a helpful teammate for a new player
];

/**
 * By personality: how much likelier it answers a call to defend (Help, Defend)
 * or to attack (Attack, Going onto a rival), and how much stress it shrugs off
 * (a multiple of `calm`: a turtler minds its own nests sooner).
 */
export const FLAG_PERSONALITY: Record<Personality, { defend: number; attack: number; calm: number }> = {
  rusher: { defend: 0.8, attack: 1.2, calm: 1.15 },
  turtler: { defend: 1.2, attack: 0.7, calm: 0.85 },
  expander: { defend: 1, attack: 0.9, calm: 1 },
  opportunist: { defend: 0.9, attack: 1.1, calm: 1.05 },
};

/**
 * Warp (#407): when bots open a gate. Its own table, as FLAG_BOT, so the
 * shipped knobs stay as they were. Distances are walking px (`pathDist`).
 */
export const WARP_BOT = {
  /** fewest idle dots worth a gate */
  group: 16,
  /** a walk longer than this is worth a gate */
  far: 900,
  /** dots this close to a team nest count as a group at it, for the defend step */
  gather: 260,
  /** a threatened nest is covered when the bot's dots within this many px, and those ordered onto it, meet the need (as `defend`) */
  cover: 480,
  /** attack and ally help: the team nest the exit anchors to stands within this many px of the target */
  near: 350,
  /** the gate must save at least this much walking */
  save: 300,
  /** guard: an enemy gate exit this close to a bot's nest adds `guardShare` of the enemy dots headed into it (up to what it can still carry) to the threat there */
  guardNear: 300,
  guardShare: 0.5,
  /** map gates (#408): an end not the team's is an objective worth this (a crystal is 1), within this walk of home, taken by this many dots */
  gateValue: 0.9,
  gateTrip: 1100,
  gateSquad: 6,
};

/** Blink behind an attack: which dots of the attack group a bot jumps with. */
export const BLINK_BOT = {
  /** only dots within this many px of one of them: Blink moves the whole group by one vector, so strays land off course */
  knot: 100,
  /** dots this close (px) to the target nest walk on: a jump would throw them past it */
  close: 110,
};

/** Why a bot opened a gate, for probes: `Bot.warps` counts casts by this index. */
export const WARP_WHY = ['defend', 'ally', 'attack'] as const;
export type WarpWhy = (typeof WARP_WHY)[number];

/**
 * By difficulty index (as DIFFICULTY): which casts a bot makes. `defend` also
 * turns on the guard step, which casts nothing. Beginner and Easy never cast.
 */
export const WARP_DIFFICULTY: readonly Record<WarpWhy, boolean>[] = [
  { defend: false, ally: false, attack: false }, // Easy
  { defend: true, ally: false, attack: false }, // Normal
  { defend: true, ally: true, attack: true }, // Hard
  { defend: true, ally: true, attack: true }, // Brutal
  { defend: false, ally: false, attack: false }, // Beginner
];
