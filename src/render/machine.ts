/**
 * Convert's machine (#456): it stands beside a nest for as long as a batch
 * lasts, joined to it by a feed line. It bolts itself together when the batch
 * is ordered. Dots walk into its rim and circle inside; one at a time is drawn
 * into the core, where the new dot grows until it is let out. Then the
 * machine folds back into the nest, or breaks up if the nest falls.
 * Everything here is read off the batch each frame, so it only shows what the
 * sim does (sim/convert.ts). Client only.
 */
import { WHITE, type RGB } from '../content/factions';
import { MATCH_RGB } from './palette';
import type { Particles } from './particles';
import { DRAW, dotScale, unitShape } from './drawSize';
import type { Renderer } from './renderer';
import { UNIT_STATS } from '../sim/constants';
import { convertWorth, MACHINE, outlet } from '../sim/convert';
import type { Convert, Nest } from '../sim/world';

const TAU = Math.PI * 2;
/** seconds to bolt together, and to fold away */
const BUILD = 0.9, FOLD = 0.7;
/** panels the housing is built of, and the most waiting dots drawn inside it */
const PANELS = 4, WAITING = 12;
/** how long the housing glows for a dot going in or out (s) */
const FLASH = 0.35;

interface Machine {
  c: Convert;
  born: number;
  /** when its batch ended, or -1 */
  gone: number;
  /** how far its wheels have turned: they stop with the work */
  spin: number;
  last: number;
  bank: number;
  inAt: number;
  outAt: number;
}

const ease = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : 1 - (1 - u) ** 3);
/** `u` of the whole, as the part from `a` to `b` of it */
const part = (u: number, a: number, b: number): number => ease((u - a) / (b - a));

type Line = (x0: number, y0: number, x1: number, y1: number, k: RGB, al: number, w: number) => void;

/** An arc from angle `t`, `span` long, as `n` straight pieces: rings can't be turned (SHAPE_VS keeps them upright). */
function chords(line: Line, x: number, y: number, R: number, t: number, span: number, n: number, c: RGB, al: number, w: number): void {
  for (let i = 0; i < n; i++) {
    const a = t + (span * i) / n, b = t + (span * (i + 1)) / n;
    line(x + Math.cos(a) * R, y + Math.sin(a) * R, x + Math.cos(b) * R, y + Math.sin(b) * R, c, al, w);
  }
}

export class Machines {
  private all = new Map<number, Machine>();

  clear(): void {
    this.all.clear();
  }

  /** Every frame: the machines of `list`, `R` in radius, and the ones folding away. */
  draw(r: Renderer, fx: Particles, nests: readonly Nest[], list: readonly Convert[], R: number, stopped: (n: Nest) => boolean, time: number): void {
    for (const c of list) {
      const m = this.all.get(c.nest);
      if (m && m.gone < 0 && m.c.x === c.x && m.c.y === c.y) m.c = c;
      else this.all.set(c.nest, { c, born: time, gone: -1, spin: 0, last: time, bank: c.bank, inAt: -1, outAt: -1 });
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
      else this.one(r, n, m, R, stopped(n), time);
    }
  }

  private one(r: Renderer, n: Nest, m: Machine, R: number, stopped: boolean, time: number): void {
    const c = m.c, k1 = R / MACHINE.r, col: RGB = MATCH_RGB[c.p] ?? WHITE;
    const u = m.gone >= 0 ? 1 - (time - m.gone) / FOLD : Math.min(1, (time - m.born) / BUILD);
    const each = UNIT_STATS[c.out].interval, out = outlet(c, n, R);
    const working = m.gone < 0 && !stopped && c.bank + 1e-6 >= each;
    m.spin += Math.min(0.1, time - m.last) * (working ? 1.6 : u < 1 ? 3 : stopped ? 0 : 0.35);
    m.last = time;
    if (m.gone < 0) {
      if (c.bank > m.bank + 1e-6) m.inAt = time;
      if (c.bank < m.bank - each * 0.5) m.outAt = time;
      m.bank = c.bank;
    }
    const a = stopped ? 0.4 : 1;
    const line: Line = (x0, y0, x1, y1, k, al, w) => r.beam(x0, y0, x1, y1, k[0], k[1], k[2], Math.round(al * a), w * k1);

    // The feed line: two rails out from the nest, and pulses along it while it works.
    const dx = c.x - n.x, dy = c.y - n.y, d = Math.sqrt(dx * dx + dy * dy);
    // (from the building's own edge, which may be drawn well inside its circle)
    const edge = n.r * DRAW.nest, span = d - edge - R;
    if (span > 1) {
      const ux = dx / d, uy = dy / d, reach = span * part(u, 0, 0.35);
      const x0 = n.x + ux * edge, y0 = n.y + uy * edge;
      for (const s of [-4 * k1, 4 * k1]) line(x0 - uy * s, y0 + ux * s, x0 - uy * s + ux * reach, y0 + ux * s + uy * reach, col, 230, 1.8);
      if (working) for (let k = 0; k < 2; k++) {
        const f = (time * 1.4 + k / 2) % 1;
        r.unit(x0 + ux * span * f, y0 + uy * span * f, 2.4 * k1, 255, 255, 255, 220);
      }
    }

    // The housing: panels slide in from outside and close into a ring. It strobes softly as each new dot is let out.
    const outK = m.outAt < 0 ? 1 : Math.min(1, (time - m.outAt) / FLASH);
    const inK = m.inAt < 0 ? 1 : Math.min(1, (time - m.inAt) / FLASH);
    if (u < 1) {
      for (let k = 0; k < PANELS; k++) {
        const on = part(u, 0.2 + (0.4 * k) / PANELS, 0.6 + (0.4 * k) / PANELS);
        if (on > 0) chords(line, c.x, c.y, R * (1.9 - 0.9 * on), (k / PANELS) * TAU, TAU / PANELS, 4, col, 255 * on, 2.6);
      }
      return;
    }
    r.shape(true, c.x, c.y, R * 1.1, 7, 1, 0, 0, col, Math.round(((working ? 45 : 30) + 55 * (1 - outK) + 25 * (1 - inK)) * a));
    r.shape(true, c.x, c.y, R, 0, 1, 0, 0.13, col, Math.round(215 * a));
    // The wheel round the core, in three pieces: it turns while there is work.
    for (let k = 0; k < 3; k++) chords(line, c.x, c.y, R * 0.5, m.spin * 1.5 + (k / 3) * TAU, TAU / 4.5, 3, col, 170, 1.8);

    // Dots waiting inside, as they came, turning against the wheel.
    const worth = convertWorth(c.kind), left = c.bank / worth, grown = working ? Math.min(1, c.work / each) : 0;
    const wait = Math.min(WAITING, Math.ceil(Math.max(0, c.bank - (working ? each : 0)) / worth - 1e-6));
    for (let k = 0; k < wait; k++) {
      const t = -m.spin * 0.9 + (k / Math.max(6, wait)) * TAU;
      r.unit(c.x + Math.cos(t) * R * 0.74, c.y + Math.sin(t) * R * 0.74, Math.min(3.4, UNIT_STATS[c.kind].size * 0.6) * dotScale(c.kind), 255, 255, 255, Math.round(215 * a), unitShape(c.kind), t);
    }

    // In the core the old ones spiral in and shrink as the new dot grows.
    if (working && left > 0) {
      const eat = Math.max(1, Math.min(4, Math.round(each / worth)));
      for (let k = 0; k < eat; k++) {
        const f = grown * eat - k;
        if (f <= 0 || f >= 1) continue;
        const t = -m.spin * 0.9 + (k / eat) * TAU + f * 5, q = R * 0.74 * (1 - f);
        r.unit(c.x + Math.cos(t) * q, c.y + Math.sin(t) * q, 3.4 * (1 - f * 0.6) * dotScale(c.kind), 255, 255, 255, 255, unitShape(c.kind), t);
      }
      const size = UNIT_STATS[c.out].size * (0.5 + 1.1 * grown) * dotScale(c.out);
      r.unit(c.x, c.y, size, col[0], col[1], col[2], 255, unitShape(c.out), Math.atan2(out.dy, out.dx));
    }
  }
}
