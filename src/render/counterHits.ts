/**
 * Counter hits on the units themselves (#470): players can't see the
 * rock-paper-scissors (#456), so a unit shows how the hits it takes land.
 * Countered: it flinches back from its attacker, flashes white, and chips
 * flake off it. Resisted: it holds still and a pale plate glints on the side
 * facing the attacker. Only faction colours and the unit's own shape, no
 * overlays or text (#295). Read from the sim's beam list: presentation only.
 */
import { WHITE, mixRgb, type RGB } from '../content/factions';
import { DAMAGE_VS, MAX_UNITS } from '../sim/index';
import type { World } from '../sim/world';
import { stillMotion } from '../ui/common/motion';
import type { Renderer } from './renderer';

/** a hit at or above this multiplier is a counter: Spear on Shield is 1.2 */
export const STRONG = 1.2;
/** at or below this, the target resists it: Shield on Spear is 0.8 */
export const WEAK = 0.8;

/** hits per second in a reaction's rhythm: damage is continuous, the look comes in beats */
const BEAT_HZ = 4;
/** how far a countered unit flinches, in units of its size */
export const FLINCH = 0.6;
/** the most a unit flinches, and the biggest chip, in world units: a Colossus shrugs, it doesn't lurch */
export const FLINCH_MAX = 3.5;
const CHIP_MAX = 3;
/**
 * Seconds without a new tick before reactions stop: the beam list keeps the
 * last tick's shots while paused, held or over, and a frozen board shouldn't twitch.
 */
export const STALE_SECS = 0.25;

/**
 * Per unit slot, this frame: who counters it and who it resists, as the
 * attacker's slot + 1 (0: none). The strongest and the weakest hit win.
 */
export class CounterHits {
  readonly strong = new Int32Array(MAX_UNITS);
  readonly weak = new Int32Array(MAX_UNITS);
  private strongEff = new Float32Array(MAX_UNITS);
  private weakEff = new Float32Array(MAX_UNITS);
  private lastTick = -1;
  private tickAt = 0;
  /** prefers-reduced-motion: flash and glint only, nothing moves (#470) */
  still = false;

  /** `time`: the render clock in seconds, to tell a paused sim from a running one */
  scan(w: World, time: number, still = stillMotion()): void {
    this.still = still;
    this.strong.fill(0, 0, w.n);
    this.weak.fill(0, 0, w.n);
    if (w.tick !== this.lastTick) {
      this.lastTick = w.tick;
      this.tickAt = time;
    } else if (time - this.tickAt > STALE_SECS) return;
    for (let k = 0; k < w.beamCount; k++) {
      const s = w.beams[k * 2];
      const t = w.beams[k * 2 + 1];
      // Nest shots and the Bloom's heart have no matchup to show.
      if (s < 0 || !w.alive[t] || !w.alive[s]) continue;
      const eff = DAMAGE_VS[w.kind[s]][w.kind[t]];
      if (eff >= STRONG && (!this.strong[t] || eff > this.strongEff[t])) {
        this.strong[t] = s + 1;
        this.strongEff[t] = eff;
      } else if (eff <= WEAK && (!this.weak[t] || eff < this.weakEff[t])) {
        this.weak[t] = s + 1;
        this.weakEff[t] = eff;
      }
    }
  }
}

/** A countered unit's look this frame, filled by `flinch`. */
export interface Flinch {
  dx: number;
  dy: number;
  c: RGB;
}

/**
 * 0..1 through this unit's current beat, offset per unit so a crowd doesn't
 * pulse in step.
 */
export function beatPhase(i: number, time: number): number {
  const p = beatClock(i, time);
  return p - Math.floor(p);
}

/** which beat this unit is on, to vary each one */
const beatCount = (i: number, time: number): number => Math.floor(beatClock(i, time));
const beatClock = (i: number, time: number): number => time * BEAT_HZ + ((i * 0.618034) % 1);

/**
 * Where a countered unit is drawn and in what colour: knocked back from the
 * attacker at the start of each beat, settling before the next, and flashed
 * white as it's struck. Returns false when nothing counters it.
 */
export function flinch(h: CounterHits, w: World, i: number, x: number, y: number, size: number, c: RGB, time: number, out: Flinch): boolean {
  const s = h.strong[i] - 1;
  if (s < 0) return false;
  const ax = x - w.x[s], ay = y - w.y[s];
  const d = Math.hypot(ax, ay) || 1;
  const k = 1 - beatPhase(i, time);
  const push = h.still ? 0 : Math.min(size * FLINCH, FLINCH_MAX) * k * k;
  out.dx = (ax / d) * push;
  out.dy = (ay / d) * push;
  out.c = mixRgb(c, WHITE, 0.8 * k * k);
  return true;
}

/**
 * What a hit leaves around the unit, drawn after it: a chip flaking off a
 * countered unit, away from the attacker; or the plate a resisted hit glances
 * off, across the side facing the attacker.
 */
export function drawHitMarks(r: Renderer, h: CounterHits, w: World, i: number, x: number, y: number, size: number, c: RGB, alpha: number, shape: number, angle: number, time: number): void {
  const s = h.strong[i] - 1;
  if (s >= 0) {
    const ax = x - w.x[s], ay = y - w.y[s];
    const d = Math.hypot(ax, ay) || 1;
    const p = beatPhase(i, time);
    // Flake off a little to one side of straight back, alternating by beat.
    const side = (Math.floor(time * BEAT_HZ + ((i * 0.618034) % 1)) & 1) ? 0.6 : -0.6;
    const ux = ax / d - (ay / d) * side, uy = ay / d + (ax / d) * side;
    const far = size * (0.8 + 2.6 * p);
    r.unit(x + ux * far, y + uy * far, size * (0.55 - 0.25 * p), c[0], c[1], c[2], Math.round(alpha * (1 - p)), shape, angle + p * 5);
    return;
  }
  const g = h.weak[i] - 1;
  if (g < 0) return;
  const tx = w.x[g] - x, ty = w.y[g] - y;
  const d = Math.hypot(tx, ty) || 1;
  const ux = tx / d, uy = ty / d;
  const k = 1 - beatPhase(i, time);
  const cx = x + ux * size * 1.35, cy = y + uy * size * 1.35;
  const half = Math.min(size * 1.05, 8);
  const pc = mixRgb(c, WHITE, 0.7);
  r.beam(cx - uy * half, cy + ux * half, cx + uy * half, cy - ux * half, pc[0], pc[1], pc[2], Math.round(alpha * (0.35 + 0.55 * k * k)), 1.5 + 1.1 * k);
}
