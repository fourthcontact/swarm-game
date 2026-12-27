/**
 * Convert's machine (#456): it stands beside a nest for as long as a batch
 * lasts, joined to it by a feed line. It bolts itself together when the batch
 * is ordered. Dots walk into its rim and circle inside; one at a time is drawn
 * into the core, where the new dot grows until it is let out of the spout. Then
 * the machine folds back into the nest, or breaks up if the nest falls.
 * Everything here is read off the batch each frame, so it only shows what the
 * sim does (sim/convert.ts). Client only.
 */
import { mixRgb, WHITE, type RGB } from '../content/factions';
import { MATCH_RGB } from './palette';
import type { Particles } from './particles';
import type { Renderer } from './renderer';
import { UNIT_STATS } from '../sim/constants';
import { convertWorth, MACHINE, outlet } from '../sim/convert';
import type { Convert, Nest } from '../sim/world';

const TAU = Math.PI * 2;
/** seconds to bolt together, and to fold away */
const BUILD = 0.9, FOLD = 0.7;
/** teeth round the rim, and the most waiting dots drawn inside it */
const TEETH = 10, WAITING = 12;
/** how long a dot going in or out flashes (s) */
const FLASH = 0.35;

interface Machine {
  c: Convert;
  born: number;
  /** when its batch ended, or -1 */
  gone: number;
  /** how far its wheels have turned: they stop with the work */
  spin: number;
  last: number;
  inside: number;
  bank: number;
  inAt: number;
  outAt: number;
}

const ease = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : 1 - (1 - u) ** 3);
/** `u` of the whole, as the part from `a` to `b` of it */
const part = (u: number, a: number, b: number): number => ease((u - a) / (b - a));

export class Machines {
  private all = new Map<number, Machine>();

  clear(): void {
    this.all.clear();
  }

  /** Every frame: the machines of `list`, and the ones folding away. */
  draw(r: Renderer, fx: Particles, nests: readonly Nest[], list: readonly Convert[], stopped: (n: Nest) => boolean, time: number): void {
    for (const c of list) {
      const m = this.all.get(c.nest);
      if (m && m.gone < 0 && m.c.x === c.x && m.c.y === c.y) m.c = c;
      else this.all.set(c.nest, { c, born: time, gone: -1, spin: 0, last: time, inside: c.inside, bank: c.bank, inAt: -1, outAt: -1 });
    }
    for (const [id, m] of this.all) {
      const n = nests[id];
      if (m.gone < 0 && !list.includes(m.c)) {
        m.gone = time;
        if (n?.owner !== m.c.p) {
          // The nest fell: it breaks up.
          const col = MATCH_RGB[m.c.p] ?? WHITE;
          fx.burst(m.c.x, m.c.y, col, 26, 130, 3, 0.8);
          fx.burst(m.c.x, m.c.y, WHITE, 10, 80, 2, 0.5);
        }
      }
      if (!n || (m.gone >= 0 && (n.owner !== m.c.p || time - m.gone > FOLD))) this.all.delete(id);
      else this.one(r, fx, n, m, stopped(n), time);
    }
  }

  private one(r: Renderer, fx: Particles, n: Nest, m: Machine, stopped: boolean, time: number): void {
    const c = m.c, R = MACHINE.r, col: RGB = MATCH_RGB[c.p] ?? WHITE, bright = mixRgb(col, WHITE, 0.5);
    const u = m.gone >= 0 ? 1 - (time - m.gone) / FOLD : Math.min(1, (time - m.born) / BUILD);
    const each = UNIT_STATS[c.out].interval, out = outlet(c, n);
    const working = m.gone < 0 && !stopped && c.bank + 1e-6 >= each;
    m.spin += Math.min(0.1, time - m.last) * (working ? 1.6 : u < 1 ? 3 : stopped ? 0 : 0.35);
    m.last = time;
    if (m.gone < 0) {
      if (c.bank > m.bank + 1e-6) m.inAt = time;
      if (c.bank < m.bank - each * 0.5) {
        m.outAt = time;
        fx.burst(out.x, out.y, bright, 7, 70, 2, 0.4);
      }
      m.bank = c.bank;
    }
    const a = stopped ? 0.4 : 1;
    const line = (x0: number, y0: number, x1: number, y1: number, k: RGB, al: number, w: number) => r.beam(x0, y0, x1, y1, k[0], k[1], k[2], Math.round(al * a), w);

    // The feed line: two rails out from the nest, and pulses along it while it works.
    const dx = c.x - n.x, dy = c.y - n.y, d = Math.sqrt(dx * dx + dy * dy);
    const span = d - n.r - R;
    if (span > 1) {
      const ux = dx / d, uy = dy / d, reach = span * part(u, 0, 0.35);
      const x0 = n.x + ux * n.r, y0 = n.y + uy * n.r;
      for (const s of [-4, 4]) line(x0 - uy * s, y0 + ux * s, x0 - uy * s + ux * reach, y0 + ux * s + uy * reach, col, 230, 1.8);
      if (working) for (let k = 0; k < 2; k++) {
        const f = (time * 1.4 + k / 2) % 1;
        r.unit(x0 + ux * span * f, y0 + uy * span * f, 2.4, 255, 255, 255, 220);
      }
    }

    // The housing closes round, and the teeth fly in one after another and lock on.
    const shell = part(u, 0.25, 0.75);
    if (shell > 0) {
      r.shape(true, c.x, c.y, R * 1.1, 7, 1, 0, 0, col, Math.round((working ? 60 : 35) * shell * a));
      r.shape(true, c.x, c.y, R, 0, shell, 0, 0.13, col, Math.round(235 * a));
      r.shape(true, c.x, c.y, R * 0.5, 0, shell, 0, 0.08, col, Math.round(130 * a));
    }
    for (let k = 0; k < TEETH; k++) {
      const on = part(u, 0.25 + (0.45 * k) / TEETH, 0.55 + (0.45 * k) / TEETH);
      if (on <= 0) continue;
      const t = m.spin + (k / TEETH) * TAU, at = R * (1 + (1 - on) * 1.4), cx = Math.cos(t), cy = Math.sin(t);
      line(c.x + cx * at, c.y + cy * at, c.x + cx * (at + R * 0.26), c.y + cy * (at + R * 0.26), bright, 255 * on, 3);
    }
    if (u < 1) return;

    // A dot just in: the rim lights up.
    const inK = m.inAt < 0 ? 1 : (time - m.inAt) / FLASH;
    if (inK < 1) r.shape(true, c.x, c.y, R * (1.35 - 0.35 * inK), 0, 1, 0, 0.06, WHITE, Math.round(110 * (1 - inK)));

    // Dots waiting inside, as they came, turning against the teeth.
    const worth = convertWorth(c.kind), left = c.bank / worth, grown = working ? Math.min(1, c.work / each) : 0;
    const wait = Math.min(WAITING, Math.ceil(Math.max(0, c.bank - (working ? each : 0)) / worth - 1e-6));
    for (let k = 0; k < wait; k++) {
      const t = -m.spin * 0.9 + (k / Math.max(6, wait)) * TAU;
      r.unit(c.x + Math.cos(t) * R * 0.74, c.y + Math.sin(t) * R * 0.74, Math.min(3.4, UNIT_STATS[c.kind].size * 0.6), 255, 255, 255, Math.round(215 * a), c.kind, t);
    }

    // In the core the old ones spiral in and shrink as the new dot grows.
    if (working && left > 0) {
      const eat = Math.max(1, Math.min(4, Math.round(each / worth)));
      for (let k = 0; k < eat; k++) {
        const f = grown * eat - k;
        if (f <= 0 || f >= 1) continue;
        const t = -m.spin * 0.9 + (k / eat) * TAU + f * 5, q = R * 0.74 * (1 - f);
        r.unit(c.x + Math.cos(t) * q, c.y + Math.sin(t) * q, 3.4 * (1 - f * 0.6), 255, 255, 255, 255, c.kind, t);
      }
      const size = UNIT_STATS[c.out].size * (0.5 + 1.1 * grown);
      r.unit(c.x, c.y, size, col[0], col[1], col[2], 255, c.out, Math.atan2(out.dy, out.dx));
      r.shape(true, c.x, c.y, R * 1.45, 0, grown, 0, 0.07, WHITE, 190);
    }

    // The spout, and the flash as a new dot leaves it.
    const sx = -out.dy, sy = out.dx;
    if (out.dx || out.dy) for (const s of [-5, 5]) line(out.x + sx * s, out.y + sy * s, out.x + sx * s * 1.5 + out.dx * 7, out.y + sy * s * 1.5 + out.dy * 7, bright, 230, 2);
    const outK = m.outAt < 0 ? 1 : (time - m.outAt) / FLASH;
    if (outK < 1) r.shape(true, out.x, out.y, 6 + 14 * outK, 0, 1, 0, 0.16, bright, Math.round(240 * (1 - outK)));
  }
}
