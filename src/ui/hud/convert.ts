// Convert on screen (the `convert` rule, a playtest key): its button, the
// badges to tap, and what a nest at work looks like. Loaded only in matches
// with it on (hud/index.ts). Show, don't tell:
// - J or the button arms it. Each Forge, Spire and Den of yours that can take
//   some of the selected dots wears a badge: what goes in and what comes out,
//   shapes at their true relative size. One that can't shows how far it
//   reaches, as a ring: bring dots inside it.
// - A tap on such a nest or its badge sends them. It stays armed while another
//   nest can take some. A tap elsewhere, Esc or the button again lets go; a
//   right click lets go and gives its order.
// - A nest at work wears the dots to come in a row above it: solid once paid
//   for by dots inside, faint for dots still walking there. An arc fills
//   until the next one is out. Everyone sees it: it is a nest worth raiding.
import type { GameView } from '../../game/view';
import { WHITE } from '../../content/factions';
import { MATCH_RGB } from '../../render/palette';
import { upX, upY, uprightFor } from '../../render/upright';
import { Kind, NEST_KIND, UNIT_STATS } from '../../sim/constants';
import { CONVERT, convertAt, convertBlock, converter, convertPick, convertWorth, type ConvertPick } from '../../sim/convert';
import type { Nest } from '../../sim/world';
import { isMobile } from '../common/mobile';
import { setHtml, setStyle } from '../common/patch';
import { KIND_ICON } from './cards';
import './convert.css';

/** Dots walking into a nest's ring: an arrow into a circle. */
const ICON = '<svg viewBox="0 0 26 14" aria-hidden="true"><circle cx="18" cy="7" r="5.5"/><path d="M1 7 H16 M12 3.6 L16 7 L12 10.4"/></svg>';
/** below this many CSS px to a world px, or with two badges closer than this (CSS px), badges show only what comes out */
const SMALL = 0.5, CROWD_X = 130, CROWD_Y = 60;
/** shapes a row above a nest at work holds */
const ROW = 12;

interface Badge {
  nest: Nest;
  pick: ConvertPick;
  el: HTMLButtonElement;
}

export class ConvertUi {
  armed = false;
  private readonly btn: HTMLButtonElement;
  private readonly layer: HTMLElement;
  private game: GameView | null = null;
  /** the nests that can take some of the selection now, by nest id */
  private readonly badges = new Map<number, Badge>();
  /** a batch went since it was armed: the next tap elsewhere is an ordinary one */
  private sent = false;
  private readonly pt = new Float64Array(2);

  constructor(actions: HTMLElement, hud: HTMLElement) {
    const b = (this.btn = document.createElement('button'));
    b.className = 'power convbtn';
    b.title = 'Convert (J): then click a Forge, Spire or Den of yours. Selected dots near it walk in and come out as its kind.';
    b.innerHTML = `${ICON}<kbd>J</kbd>`;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggle();
      b.blur();
    });
    actions.append(b);
    this.layer = document.createElement('div');
    this.layer.className = 'conv-badges';
    hud.prepend(this.layer);
    setStyle(b, 'display', 'none');
  }

  /** The slots of the selected dots. */
  private slots(g: GameView): number[] {
    const out: number[] = [];
    for (const u of g.selection.units) {
      const s = g.world.uidToSlot.get(u);
      if (s !== undefined) out.push(s);
    }
    return out;
  }

  /** Ten times a second, from the HUD. */
  update(g: GameView): void {
    if (this.game !== g) {
      this.game = g;
      this.cancel();
    }
    const w = g.world, on = !!w.rules.convert && !g.spectating && !g.result;
    g.convert = w.rules.convert ? this : null;
    const mine = on && g.selection.units.size ? w.nests.filter((n) => converter(w, g.human, n)) : [];
    // Any dot some nest of yours would change, however far: the rings then show how near it has to be.
    const slots = mine.length ? this.slots(g) : [];
    const show = slots.some((s) => mine.some((n) => NEST_KIND[n.type] !== w.kind[s]));
    setStyle(this.btn, 'display', show ? '' : 'none');
    if (!show) this.cancel();
    this.btn.classList.toggle('aiming', this.armed);
    if (this.armed) this.look(g, mine, slots);
  }

  toggle(): void {
    const g = this.game;
    if (this.armed) return this.cancel();
    if (!g || !g.canOrder || this.btn.style.display === 'none') return;
    g.aim = null;
    g.warp.cancel();
    g.walls.cancel();
    this.armed = true;
    this.sent = false;
    this.update(g);
  }

  cancel(): void {
    this.armed = false;
    this.btn.classList.remove('aiming');
    this.clear();
  }

  private clear(): void {
    for (const b of this.badges.values()) b.el.remove();
    this.badges.clear();
  }

  /** Which nests can take some of the selection, and their badges. */
  private look(g: GameView, mine: readonly Nest[], slots: readonly number[]): void {
    const w = g.world;
    for (const n of mine) {
      const pick = convertBlock(w, g.human, n) ? null : convertPick(w, g.human, n, slots);
      const b = this.badges.get(n.id);
      if (!pick) {
        b?.el.remove();
        this.badges.delete(n.id);
      } else if (b) b.pick = pick;
      else {
        const el = document.createElement('button');
        el.className = 'conv-badge';
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          this.send(n.id);
        });
        this.layer.append(el);
        this.badges.set(n.id, { nest: n, pick, el });
      }
    }
    for (const [id, b] of this.badges) {
      if (!mine.some((n) => n.id === id)) {
        b.el.remove();
        this.badges.delete(id);
        continue;
      }
      const icon = (k: number) => `<i style="--s:${(UNIT_STATS[k].size / UNIT_STATS[Kind.Dot].size).toFixed(2)}">${KIND_ICON[k]}</i>`;
      setHtml(b.el, `<span class="in">${b.pick.slots.length}${icon(b.pick.kind)}<u>→</u></span><b>${b.pick.count}</b>${icon(b.pick.out)}`);
    }
  }

  /** Send the batch at nest `id`. The dots leave the selection: they're spoken for. */
  private send(id: number): void {
    const g = this.game, b = this.badges.get(id);
    if (!g || !b) return;
    const w = g.world, n = w.nests[id];
    // The badge is up to a tenth of a second old: pick again from the world as it is.
    const pick = convertBlock(w, g.human, n) ? null : convertPick(w, g.human, n, this.slots(g));
    const units = pick?.slots.map((s) => w.uid[s]);
    if (!units || !g.convertAt(id, units)) return void g.s.sfx.fail();
    for (const u of units) g.selection.units.delete(u);
    const c = MATCH_RGB[g.human] ?? WHITE;
    g.s.rings.add({ x: n.x, y: n.y, r0: n.r * 2.4, r1: n.r * 0.6, dur: 0.45, c, thick: 2 });
    g.s.sfx.order();
    this.sent = true;
    b.el.remove();
    this.badges.delete(id);
    // Others may have wanted the same dots.
    this.look(g, [...this.badges.values()].map((x) => x.nest), this.slots(g));
    if (!this.badges.size) this.cancel();
  }

  /** A click or tap while armed. True if it took it. */
  tap(wx: number, wy: number): boolean {
    const g = this.game;
    if (!this.armed || !g) return false;
    const n = g.nestAt(wx, wy);
    if (n && this.badges.has(n.id)) return this.send(n.id), true;
    // One that can't take any now: out of reach, busy, or under attack.
    if (n && converter(g.world, g.human, n)) return g.s.sfx.fail(), true;
    const pass = this.sent;
    this.cancel();
    return !pass;
  }

  /** Every frame, from the match view. */
  draw(time: number): void {
    const g = this.game;
    if (!g) return;
    if (this.armed && (g.aim || g.warp.active || g.walls.armed)) this.cancel();
    const { renderer: r, camera } = g.s, w = g.world;
    const css = camera.zoom / r.dpr;
    const up = uprightFor(camera.turn);
    if (this.armed) {
      const c = MATCH_RGB[g.human] ?? WHITE;
      const mine = w.nests.filter((n) => converter(w, g.human, n));
      for (const n of mine) {
        // (a nest at work isn't out of reach: its row says why it takes none)
        if (convertAt(w, n.id)) continue;
        if (!this.badges.has(n.id)) r.shape(true, n.x, n.y, CONVERT.reach, 0, 1, 0, 1.2 / css / CONVERT.reach, c, 70);
        else r.shape(true, n.x, n.y, n.r * (1.5 + 0.12 * Math.sin(time * 5)), 0, 1, 0, 0.08, WHITE, 200);
      }
      const [cx, cy] = camera.turn & 1 ? [CROWD_Y, CROWD_X] : [CROWD_X, CROWD_Y];
      const small = css < SMALL || mine.some((a, i) => mine.some((b, j) => j > i && Math.abs(a.x - b.x) * css < cx && Math.abs(a.y - b.y) * css < cy));
      for (const { nest: n, el } of this.badges.values()) {
        const p = camera.toScreenInto(n.x, n.y, this.pt);
        el.classList.toggle('small', small);
        el.style.transform = `translate(${p[0] / r.dpr}px, ${p[1] / r.dpr - n.r * 1.6 * css}px) translate(-50%, -100%)`;
      }
    }
    const px = 1 / css, k = isMobile() ? 5.5 : 6.5;
    for (const c of w.converts ?? []) {
      const n = w.nests[c.nest], out = Math.max(0, NEST_KIND[n.type]), col = MATCH_RGB[c.p] ?? WHITE;
      const each = UNIT_STATS[out].interval;
      const paid = Math.floor(c.bank / each + 1e-6), all = Math.max(paid, Math.floor((c.bank + c.coming * convertWorth(c.kind)) / each + 1e-6));
      // Fixed size on screen, but no wider than reads as this nest's.
      const size = Math.min(k * px, n.r * 0.32) * Math.sqrt(UNIT_STATS[out].size / UNIT_STATS[Kind.Dot].size), gap = size * 1.5;
      for (let i = 0; i < all; i++) {
        const row = Math.floor(i / ROW), inRow = Math.min(ROW, all - row * ROW);
        const dx = ((i % ROW) - (inRow - 1) / 2) * gap, dy = -n.r * 1.5 - 8 * px - row * gap;
        r.unit(upX(up, n.x, dx, dy), upY(up, n.y, dx, dy), size, col[0], col[1], col[2], i < paid ? 255 : 90, out, -Math.PI / 2);
      }
      if (paid) r.shape(true, n.x, n.y, n.r * 1.3, 0, Math.min(1, c.work / each), -Math.PI / 2, 0.1, WHITE, 200);
    }
  }
}
