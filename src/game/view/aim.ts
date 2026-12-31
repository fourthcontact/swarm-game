/**
 * The aim of a targeted power: Blink's reach and where the dots will land,
 * Barrage's blast and its launch range, Lockdown's target; and the flash
 * after a Blink cast past its reach (#97). Split out of gameView.ts in #338.
 */
import { WHITE, type RGB } from '../../content/factions';
import { MATCH_RGB } from '../../render/palette';
import type { Renderer } from '../../render/renderer';
import { NEUTRAL, POWER } from '../../sim/index';
import { barrageLaunch, powerBoost } from '../../sim/commands';
import { sizeOf } from '../../sim/rules';
import type { GameView } from './index';

/** Barrage aim outside every nest's range */
const OUT_OF_RANGE: RGB = [150, 155, 175];

export class AimMarks {
  /** a clamped Blink's reach, flashed after the cast so the limit is learned (#97) */
  private blinkFlash: { x: number; y: number; r: number; tx: number; ty: number; at: number } | null = null;

  constructor(private readonly r: Renderer) {}

  /** Flash a Blink's reach from (x, y) and where the dots landed, (tx, ty). */
  flashBlink(x: number, y: number, r: number, tx: number, ty: number, at: number): void {
    this.blinkFlash = { x, y, r, tx, ty, at };
  }

  /** A ring of short dashes, turning slowly: the edge of a power's reach. */
  private dashedRing(x: number, y: number, R: number, c: readonly number[], a: number, time: number): void {
    const r = this.r;
    const n = 40, spin = time * 0.25;
    for (let k = 0; k < n; k++) {
      const a0 = spin + (k / n) * Math.PI * 2, a1 = a0 + (Math.PI * 2) / n / 2;
      r.beam(x + Math.cos(a0) * R, y + Math.sin(a0) * R, x + Math.cos(a1) * R, y + Math.sin(a1) * R, c[0], c[1], c[2], a, 1.6);
    }
  }

  /** The armed power's aim at the cursor. */
  draw(v: GameView, time: number): void {
    const power = v.aim;
    const cur = v.cursor;
    const r = this.r;
    const c = MATCH_RGB[v.human];
    if (power === 'blink') {
      // Blink's reach shows as soon as it's armed, cursor or not (#97): touch has no hover.
      const from = v.selectionCenter();
      if (!from) return;
      const range = v.blinkRange();
      r.shape(true, from[0], from[1], range, 7, 1, 0, 0, c, 28);
      r.shape(true, from[0], from[1], range, 0, 1, 0, 0.012, c, 170);
      this.dashedRing(from[0], from[1], range * 1.03, c, 120, time);
      if (!cur) return;
      let dx = cur[0] - from[0], dy = cur[1] - from[1];
      const d = Math.hypot(dx, dy);
      if (d > range) {
        dx *= range / d;
        dy *= range / d;
        // The part you won't reach, dimmed.
        r.beam(from[0] + dx, from[1] + dy, cur[0], cur[1], c[0], c[1], c[2], 45, 1.2);
        r.shape(true, cur[0], cur[1], 10, 0, 1, 0, 0.12, OUT_OF_RANGE, 120);
      }
      r.beam(from[0], from[1], from[0] + dx, from[1] + dy, c[0], c[1], c[2], 200, 1.8);
      r.shape(true, from[0] + dx, from[1] + dy, 16, 0, 1, 0, 0.14, WHITE, 240);
      return;
    }
    if (!power || !cur) return;
    const boost = powerBoost(v.world, v.human, power);
    if (power === 'barrage') {
      const R = POWER.barrageRadius * boost * sizeOf(v.world, 'barrage');
      // Where it can reach: a ring around every nest we own.
      for (const n of v.world.nests) {
        if (n.owner === v.human) r.shape(true, n.x, n.y, POWER.barrageRange * sizeOf(v.world, 'launch'), 0, 1, 0, 0.006, c, 55);
      }
      const from = barrageLaunch(v.world, v.human, cur[0], cur[1]);
      if (!from) {
        r.shape(true, cur[0], cur[1], R, 0, 1, 0, 0.03, OUT_OF_RANGE, 160);
        return;
      }
      r.beam(from.x, from.y, cur[0], cur[1], c[0], c[1], c[2], 60, 1.2);
      r.shape(true, cur[0], cur[1], R, 0, 1, 0, 0.03, c, 200);
      r.shape(true, cur[0], cur[1], R, 7, 1, 0, 0, c, 40);
    } else if (power === 'lockdown') {
      const n = v.nestAt(cur[0], cur[1], 1.6);
      const ok = n && n.owner >= 0 && n.owner !== NEUTRAL && v.world.hostile(n.owner, v.human);
      if (n) r.shape(true, n.x, n.y, n.r * 1.6, 0, 1, 0, 0.06, ok ? WHITE : [255, 93, 115], 220);
      else r.shape(true, cur[0], cur[1], 14, 0, 1, 0, 0.1, [255, 93, 115], 160);
    }
  }

  /** After a clamped Blink: its reach and where the dots landed, fading over 0.7 s. */
  drawBlinkFlash(time: number): void {
    const f = this.blinkFlash;
    if (!f) return;
    const t = (time - f.at) / 0.7;
    if (t >= 1 || t < 0) {
      this.blinkFlash = null;
      return;
    }
    const a = 1 - t;
    const r = this.r;
    r.shape(true, f.x, f.y, f.r, 0, 1, 0, 0.018, WHITE, Math.round(220 * a));
    r.shape(true, f.tx, f.ty, 16 + 10 * t, 0, 1, 0, 0.14, WHITE, Math.round(240 * a));
  }
}
