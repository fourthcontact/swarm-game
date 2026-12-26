// Bot players (#344): the Bot class and the order of a think's steps. The
// steps live beside it (assess, staging, targeting, objectives, feeding,
// powers, gentle); the tables and knobs are in config.ts.
import { applyCommand, surgeCost, type Command } from '../../commands';
import { Rng } from '../../rng';
import { botStartPick, canPickStart } from '../../starts';
import type { World } from '../../world';
import { assess, defend } from './assess';
import { contestKeys, holdKeys } from './domination';
import { DIFFICULTY, PERSONALITY, tame, type BotConfig, type DifficultyKnobs, type PersonalityKnobs } from './config';
import { facesPlayer, playerMask } from './gentle';
import { attune } from './attune';
import { feed } from './feeding';
import { answerFlags, copyFlagMemo, heedDanger, newFlagMemo, sendFlags, type FlagMemo } from './flags';
import { guardCitadel, keepHolders, takeObjective } from './objectives';
import type { AllIn } from './allIn';
import { dodge, usePowers } from './powers';
import { advanceStaged, type Staged } from './staging';
import { attack } from './targeting';
import { guardGates, warpDefend } from './warp';
import { paceOf, wallsBot } from '../../playtest';

export {
  BEGINNER,
  CHOKE_BOT,
  CROWD,
  DIFFICULTY,
  DIFFICULTY_BLURBS,
  DIFFICULTY_NAMES,
  DIFFICULTY_ORDER,
  PERSONALITIES,
  PERSONALITY,
  validDifficulty,
  type BotConfig,
  type Personality,
} from './config';
export { turnOwner } from './gentle';
export { crowdPressure } from './targeting';

/** A bot's mutable state (see `Bot.exportState`). */
export interface BotState {
  rng: number;
  focus: number;
  staged: Staged[];
  seen: number[];
  flags?: FlagMemo;
  /** the slower pace: no new attack on a player before this tick (absent while 0) */
  rest?: number;
  /** its all-in, while one is under way (#534) */
  allIn?: AllIn;
}

/**
 * A bot player. Runs inside the sim step (deterministic, own seeded RNG)
 * and acts only by issuing the same Commands a human would.
 *
 * The fields past `cfg` are for the think steps in this folder; nothing
 * outside it should read or change them.
 */
export class Bot {
  readonly faction: number;
  readonly cfg: BotConfig;
  readonly rng: Rng;
  readonly d: DifficultyKnobs;
  readonly p: PersonalityKnobs;
  /** nest id currently being pushed */
  focus = -1;
  /** odds a decision plays chokepoints */
  readonly choke: number;
  /** attacks gathering outside a mouth */
  staged: Staged[] = [];
  /** Barrages already reacted to (by landing tick and spot). */
  seen = new Set<number>();
  /** The slower pace: no new attack on a player before this tick. */
  restUntil = 0;
  /** Its all-in, while one is under way (#534). */
  allIn: AllIn | null = null;
  /** Flags answered and sent (#403). */
  flags: FlagMemo = newFlagMemo();
  /** Gates opened by reason (WARP_WHY), for probes (#407): never read by the bot, so not part of its state. */
  readonly warps = [0, 0, 0];

  constructor(faction: number, cfg: BotConfig, seed: number) {
    this.faction = faction;
    this.cfg = cfg;
    this.rng = new Rng((seed ^ Math.imul(faction + 1, 0x9e3779b1)) >>> 0);
    const d = DIFFICULTY[cfg.difficulty] ?? DIFFICULTY[1];
    this.d = cfg.powers === false ? { ...d, powers: false } : d;
    this.p = this.d.gentle ? tame(PERSONALITY[cfg.personality]) : PERSONALITY[cfg.personality];
    this.choke = cfg.choke ?? this.d.choke;
  }

  /** Everything that changes as the bot plays, for World snapshots (#155). */
  exportState(): BotState {
    return {
      rng: this.rng.s,
      focus: this.focus,
      staged: this.staged.map((s) => ({ ...s, uids: s.uids.slice() })),
      seen: [...this.seen],
      flags: copyFlagMemo(this.flags),
      ...(this.restUntil ? { rest: this.restUntil } : {}),
      ...(this.allIn ? { allIn: { ...this.allIn, uids: this.allIn.uids.slice() } } : {}),
    };
  }

  /** Restore what `exportState` saved (the bot must have been built with the same faction and cfg). */
  importState(s: BotState): void {
    this.rng.s = s.rng;
    this.focus = s.focus;
    this.staged = s.staged.map((st) => ({ ...st, uids: st.uids.slice() }));
    this.seen = new Set(s.seen);
    this.flags = s.flags ? copyFlagMemo(s.flags) : newFlagMemo();
    this.restUntil = s.rest ?? 0;
    this.allIn = s.allIn ? { ...s.allIn, uids: s.allIn.uids.slice() } : null;
  }

  /** Roll for choke play. Certain odds draw nothing, so bots that never roll keep their rng stream. */
  chokeRoll(): boolean {
    return this.choke >= 1 || (this.choke > 0 && this.rng.next() < this.choke);
  }

  update(w: World): void {
    const fa = w.factions[this.faction];
    if (fa.eliminated) return;
    // Choose your start (#514): bots pick at GO, at random among the types on offer.
    if (w.startUntil && w.tick === w.opening + 1 && canPickStart(w, this.faction)) this.issue(w, { t: 'start', p: this.faction, type: botStartPick(w, this.faction) });
    // Incoming Barrages get a look every tick: the warning is shorter than a think.
    if (w.barrages.length) dodge(this, w);
    else this.seen.clear();
    if ((w.tick + this.faction * 7) % this.d.think !== 0) return;
    this.think(w);
  }

  /** Is this a gentle bot with a player to fight (one that takes turns)? */
  gentleFacing(w: World, players = playerMask(w)): boolean {
    return !!this.d.gentle && facesPlayer(this, w, players);
  }

  issue(w: World, c: Command): void {
    applyCommand(w, c);
  }

  /** One decision. The steps run in this order: each draws from the rng and issues commands in turn. */
  private think(w: World): void {
    // The slower pace: a side with no way back gives up.
    if (paceOf(w)?.concede(this, w)) return;
    const t = assess(this, w);
    // Warp (#407), only where it's on: an enemy gate's exit counts as a threat, and a far nest may get a gate.
    if (w.warpOn) guardGates(this, w, t);
    // An all-in under way keeps its dots from every step below.
    if (w.rules.walls) wallsBot().allIn(this, w, t);
    // Drawn walls (#534), only where they're on: ring a threatened nest before defend takes the Shields.
    if (w.rules.walls) wallsBot().wallUp(this, w, t);
    defend(this, w, t);
    if (w.warpOn) warpDefend(this, w, t);
    // Staged attacks: push once gathered; until then their dots stay out of other plans.
    if (this.staged.length) advanceStaged(this, w, t.used);
    keepHolders(w, t);
    // Domination (#401): garrison our key nests, then break an enemy's key-nest score.
    holdKeys(this, w, t);
    contestKeys(this, w, t);
    // An ally's Danger (#451): guard a nest it warns of before dots go to other flags or an attack.
    heedDanger(this, w, t);
    answerFlags(this, w, t);
    const before = t.used.size;
    attack(this, w, t);
    sendFlags(this, w, t, before);
    takeObjective(this, w, t);
    guardCitadel(w, t);
    // No front rally: new spawns gather at home and join the next attack as a
    // group. Streaming them to the front fed fights one dot at a time (#28).
    feed(this, w, t);
    // Attune (#461): only while it's on.
    attune(this, w, t);
    // 4) Powers at the biggest fight.
    if (this.d.powers && w.factions[this.faction].energy >= surgeCost(w, this.faction, 0)) usePowers(this, w);
  }
}
