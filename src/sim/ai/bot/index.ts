// Bot players (#344): the Bot class and the order of a think's steps. The
// steps live beside it (assess, staging, targeting, objectives, feeding,
// powers, gentle); the tables and knobs are in config.ts.
import { POWER } from '../../constants';
import { applyCommand, type Command } from '../../commands';
import { Rng } from '../../rng';
import type { World } from '../../world';
import { assess, defend } from './assess';
import { contestKeys, holdKeys } from './domination';
import { blobScene, checkPush, holdFront, newBlobMemo, punish, type BlobMemo } from './blob';
import { BLOB_BOT, BLOB_MASS, BLOB_PERSONALITY, DIFFICULTY, PERSONALITY, tame, type BotConfig, type DifficultyKnobs, type PersonalityKnobs } from './config';
import { facesPlayer, playerMask } from './gentle';
import { feed } from './feeding';
import { answerFlags, copyFlagMemo, newFlagMemo, sendFlags, type FlagMemo } from './flags';
import { guardCitadel, keepHolders, takeObjective } from './objectives';
import { dodge, usePowers } from './powers';
import { advanceStaged, type Staged } from './staging';
import { attack } from './targeting';
import { guardGates, warpDefend } from './warp';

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
  /** only for a bot that plays the blob plan (#487), so other bots' snapshots stay as they were */
  blob?: BlobMemo;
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
  /** Flags answered and sent (#403). */
  flags: FlagMemo = newFlagMemo();
  /** The blob plan's mass (#487): 0 plays without it. */
  readonly mass: number;
  /** The blob plan's push, for a bot that plays it (#487). */
  blob: BlobMemo | null;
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
    // Beginner and gentle bots (#117) and passive tutorial bots never blob.
    this.mass = this.d.gentle || cfg.passive ? 0 : Math.min(1, cfg.blob ?? (BLOB_MASS[cfg.difficulty] ?? 0) * BLOB_PERSONALITY[cfg.personality]);
    this.blob = this.mass > 0 ? newBlobMemo() : null;
  }

  /** Everything that changes as the bot plays, for World snapshots (#155). */
  exportState(): BotState {
    return {
      rng: this.rng.s,
      focus: this.focus,
      staged: this.staged.map((s) => ({ ...s, uids: s.uids.slice() })),
      seen: [...this.seen],
      flags: copyFlagMemo(this.flags),
      ...(this.blob ? { blob: { ...this.blob } } : {}),
    };
  }

  /** Restore what `exportState` saved (the bot must have been built with the same faction and cfg). */
  importState(s: BotState): void {
    this.rng.s = s.rng;
    this.focus = s.focus;
    this.staged = s.staged.map((st) => ({ ...st, uids: st.uids.slice() }));
    this.seen = new Set(s.seen);
    this.flags = s.flags ? copyFlagMemo(s.flags) : newFlagMemo();
    if (this.blob) this.blob = s.blob ? { ...s.blob } : newBlobMemo();
  }

  /** Roll for choke play. Certain odds draw nothing, so bots that never roll keep their rng stream. */
  chokeRoll(): boolean {
    return this.choke >= 1 || (this.choke > 0 && this.rng.next() < this.choke);
  }

  update(w: World): void {
    const fa = w.factions[this.faction];
    if (fa.eliminated) return;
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
    const t = assess(this, w);
    // The blob plan (#487): only for a bot that plays it, and in Domination only if switched on.
    if (this.blob && (BLOB_BOT.domination || !w.keys.length)) blobScene(this, w, t);
    // Warp (#407), only where it's on: an enemy gate's exit counts as a threat, and a far nest may get a gate.
    if (w.warpOn) guardGates(this, w, t);
    defend(this, w, t);
    // A blob bot tops up the answer to each wave from its whole army.
    if (t.blob) punish(this, w, t);
    if (w.warpOn) warpDefend(this, w, t);
    // Staged attacks: push once gathered; until then their dots stay out of other plans.
    if (this.staged.length) advanceStaged(this, w, t.used);
    if (t.blob?.live) checkPush(this, w, t);
    keepHolders(w, t);
    // Domination (#401): garrison our key nests, then break an enemy's key-nest score.
    holdKeys(this, w, t);
    contestKeys(this, w, t);
    answerFlags(this, w, t);
    const before = t.used.size;
    attack(this, w, t);
    sendFlags(this, w, t, before);
    takeObjective(this, w, t);
    guardCitadel(w, t);
    // No front rally: new spawns gather at home and join the next attack as a
    // group. Streaming them to the front fed fights one dot at a time (#28).
    feed(this, w, t);
    if (t.blob?.live) holdFront(this, w, t);
    // 4) Powers at the biggest fight.
    if (this.d.powers && w.factions[this.faction].energy >= POWER.surgeCost) usePowers(this, w);
  }
}
