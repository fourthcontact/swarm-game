// Convert on screen (the `convert` rule): its button, the
// badges to tap, and what a nest at work looks like. Loaded only in matches
// with it on (hud/index.ts). Show, don't tell:
// - J or the button arms it. Each Hive, Forge, Spire and Den of yours that can
//   take some of the selected dots wears a badge: what goes in and what comes out,
//   shapes at their true relative size. One that can't shows how far it
//   reaches, as a ring: bring dots inside it.
// - One kind goes in, lit among the type buttons. It starts as the commonest,
//   and stays until another is picked there or with 1-4, so it never changes
//   by itself between two taps.
// - A tap or right click on such a nest or its badge sends them. It stays
//   armed while another nest can take some. A tap elsewhere, Esc or the
//   button again lets go; a right click elsewhere lets go and gives its order.
// - A machine builds itself beside a nest at work: dots go in, and come out
//   changed (render/machine.ts). The dots to come stand in a row below: solid
//   once paid for by dots inside, faint for dots still walking there. All of it
//   dims while the nest is fought over, and bursts if it falls. Everyone sees
//   it: it is a nest worth raiding.
import { DRAW } from '../../render/drawSize';
import type { GameView } from '../../game/view';
import { WHITE } from '../../content/factions';
import { Machines } from '../../render/machine';
import { MATCH_RGB } from '../../render/palette';
import { upX, upY, uprightFor } from '../../render/upright';
import { Kind, NEST_KIND, UNIT_STATS } from '../../sim/constants';
import { CONVERT, machineR, convertAt, convertBlock, convertHalted, converter, convertPick, convertWorth, type ConvertPick } from '../../sim/convert';
import type { Nest } from '../../sim/world';
import { setHtml, setStyle } from '../common/patch';
import { KIND_ICON } from './cards';
import './convert.css';

/** Dots walking into a nest's ring: an arrow into a circle. */
const ICON = '<svg viewBox="0 0 26 14" aria-hidden="true"><circle cx="18" cy="7" r="5.5"/><path d="M1 7 H16 M12 3.6 L16 7 L12 10.4"/></svg>';
/** below this many CSS px to a world px, or with two badges closer than this (CSS px), badges show only what comes out */
const SMALL = 0.5, CROWD_X = 130, CROWD_Y = 60;
/** the row below a nest at work: shapes across (half as many again for a big batch), and their size on the map (world px), read by zooming in */
const ROW = 12, SHAPE = 2.8;
/** a tap this soon after a batch went (ms), and this near the one that sent it (CSS px), is the rest of a double tap */
const DOUBLE = 350, NEAR = 40;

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
  /** the kind that goes in while armed, or -1; and the type buttons that show and change it */
  private kind = -1;
  private readonly chips: HTMLElement[];
  /** when the last batch went (ms), and the click that sent it (world) */
  private sentAt = -1e9;
  private sentX = 0;
  private sentY = 0;
  /** the paid-for dots each nest at work showed last frame, by nest id: they burst if it falls */
  private rows = new Map<number, { p: number; at: number[] }>();
  private readonly machines = new Machines();

  constructor(actions: HTMLElement, hud: HTMLElement) {
    const b = (this.btn = document.createElement('button'));
    b.className = 'power convbtn';
    b.title = 'Convert (J): then click a Hive, Forge, Spire or Den of yours. Selected dots near it walk in and come out as its kind.';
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
    this.chips = [...hud.querySelectorAll<HTMLElement>('.kchip')];
  }

  private converters(g: GameView): Nest[] {
    return g.world.nests.filter((n) => converter(g.world, g.human, n));
  }

  /** What nest `n` would take of `slots`, if it can take any of the chosen kind now. */
  private pickFor(g: GameView, n: Nest, slots: readonly number[], kind = this.kind): ConvertPick | null {
    const w = g.world;
    return convertBlock(w, g.human, n) ? null : convertPick(w, g.human, n, slots.filter((s) => w.kind[s] === kind));
  }

  /** The kind to start with: the commonest a nest could take some of now, else the commonest it makes something else of. */
  private first(g: GameView): number {
    const w = g.world, mine = this.converters(g), slots = this.slots(g), count = [0, 0, 0, 0];
    for (const s of slots) count[w.kind[s]]++;
    const order = [0, 1, 2, 3].filter((k) => count[k]).sort((a, b) => count[b] - count[a] || a - b);
    return order.find((k) => mine.some((n) => this.pickFor(g, n, slots, k))) ?? order.find((k) => mine.some((n) => NEST_KIND[n.type] !== k)) ?? -1;
  }

  /** A type button or 1-4 while armed: that kind goes in, and the selection stays as it is. True if it took it. */
  choose(kind: number): boolean {
    const g = this.game;
    if (!this.armed || !g) return false;
    if (!this.slots(g).some((s) => g.world.kind[s] === kind)) return g.s.sfx.fail(), true;
    this.kind = kind;
    g.s.sfx.click();
    this.update(g);
    return true;
  }

  private light(): void {
    for (const c of this.chips) c.classList.toggle('conv-in', this.armed && Number(c.dataset.k) === this.kind);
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
      this.rows.clear();
      this.machines.clear();
      this.cancel();
    }
    const w = g.world, on = !!w.rules.convert && !g.spectating && !g.result;
    g.convert = w.rules.convert ? this : null;
    const mine = on && g.selection.units.size ? this.converters(g) : [];
    // Any dot some nest of yours would change, however far: the rings then show how near it has to be.
    const slots = mine.length ? this.slots(g) : [];
    const show = slots.some((s) => mine.some((n) => NEST_KIND[n.type] !== w.kind[s]));
    setStyle(this.btn, 'display', show ? '' : 'none');
    if (!show) this.cancel();
    this.btn.classList.toggle('aiming', this.armed);
    if (this.armed) this.look(g, mine, slots);
    this.light();
  }

  toggle(): void {
    const g = this.game;
    if (this.armed) return this.cancel();
    // J may come right after a box, before the next refresh.
    if (g) this.update(g);
    if (!g || !g.canOrder || this.btn.style.display === 'none') return;
    g.aim = null;
    g.warp.cancel();
    g.walls.cancel();
    this.armed = true;
    this.sent = false;
    this.kind = this.first(g);
    this.update(g);
  }

  cancel(): void {
    this.armed = false;
    this.kind = -1;
    this.light();
    this.btn.classList.remove('aiming');
    this.clear();
  }

  private clear(): void {
    for (const b of this.badges.values()) b.el.remove();
    this.badges.clear();
  }

  /** Which nests can take some of the selection, and their badges. */
  private look(g: GameView, mine: readonly Nest[], slots: readonly number[]): void {
    for (const n of mine) {
      const pick = this.pickFor(g, n, slots);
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
          this.press(n.id, e);
        });
        // a right click converts too, and opens no browser menu
        el.addEventListener('contextmenu', (e) => e.preventDefault());
        el.addEventListener('pointerdown', (e) => {
          if (e.button === 2) this.press(n.id, e);
        });
        // the wheel zooms the map under it
        el.addEventListener('wheel', (e) => {
          e.preventDefault();
          this.game?.s.renderer.canvas.dispatchEvent(new WheelEvent('wheel', e));
        }, { passive: false });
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
      setHtml(b.el, `<span class="in"><em>${b.pick.slots.length}</em>${icon(b.pick.kind)}<u>→</u></span><b>${b.pick.count}</b>${icon(b.pick.out)}`);
    }
  }

  /** A press on nest `id`'s badge: for the converter whose body it covers there, if that is another. */
  private press(id: number, e: MouseEvent): void {
    const g = this.game;
    if (!g) return;
    const { renderer: r, camera } = g.s, box = r.canvas.getBoundingClientRect();
    const [wx, wy] = camera.toWorld((e.clientX - box.left) * r.dpr, (e.clientY - box.top) * r.dpr);
    if (this.again(wx, wy)) return;
    const under = g.nestAt(wx, wy, 1);
    this.send(under && this.badges.has(under.id) ? under.id : id, wx, wy);
  }

  /** The rest of a double tap that sent a batch. */
  private again(wx: number, wy: number): boolean {
    const { renderer: r, camera } = this.game!.s;
    return performance.now() - this.sentAt < DOUBLE && (Math.hypot(wx - this.sentX, wy - this.sentY) * camera.zoom) / r.dpr < NEAR;
  }

  /** Send the batch at nest `id`. The dots leave the selection: they're spoken for. */
  private send(id: number, wx: number, wy: number): void {
    const g = this.game, b = this.badges.get(id);
    if (!g || !b) return;
    const w = g.world, n = w.nests[id];
    // The badge is up to a tenth of a second old: pick again from the world as it is.
    const pick = this.pickFor(g, n, this.slots(g));
    const units = pick?.slots.map((s) => w.uid[s]);
    if (!units || !g.convertAt(id, units)) return void g.s.sfx.fail();
    for (const u of units) g.selection.units.delete(u);
    const c = MATCH_RGB[g.human] ?? WHITE;
    g.s.rings.add({ x: n.x, y: n.y, r0: n.r * 2.4, r1: n.r * 0.6, dur: 0.45, c, thick: 2 });
    g.s.sfx.order();
    this.sent = true;
    this.sentAt = performance.now();
    this.sentX = wx;
    this.sentY = wy;
    b.el.remove();
    this.badges.delete(id);
    // Others may have wanted the same dots.
    this.look(g, this.converters(g).filter((x) => x.id !== id), this.slots(g));
    if (!this.badges.size) this.cancel();
  }

  /** A click or tap while armed. True if it took it. */
  tap(wx: number, wy: number): boolean {
    const g = this.game;
    if (g && this.again(wx, wy)) return true;
    if (!this.armed || !g) return false;
    const n = g.nestAt(wx, wy);
    if (n && this.badges.has(n.id)) return this.send(n.id, wx, wy), true;
    // One that can't take any now: out of reach, busy, or under attack.
    if (n && converter(g.world, g.human, n)) return g.s.sfx.fail(), true;
    const pass = this.sent;
    this.cancel();
    return !pass;
  }

  /** A right click: on a nest with a badge it converts there (true); elsewhere it lets go, and the click gives its order. */
  rightClick(wx: number, wy: number): boolean {
    if (this.game && this.again(wx, wy)) return true;
    const n = this.armed ? this.game!.nestAt(wx, wy) : null;
    if (n && this.badges.has(n.id)) return this.send(n.id, wx, wy), true;
    if (this.armed) this.cancel();
    return false;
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
      const mine = this.converters(g);
      for (const n of mine) {
        // (a nest at work, or one that makes this kind itself, isn't out of reach)
        if (convertAt(w, n.id)) continue;
        if (NEST_KIND[n.type] === this.kind) continue;
        if (!this.badges.has(n.id)) r.shape(true, n.x, n.y, CONVERT.reach, 0, 1, 0, 1.2 / css / CONVERT.reach, c, 70);
        else r.shape(true, n.x, n.y, n.r * ((DRAW.nest < 1 ? 1.15 : 1.5) + 0.12 * Math.sin(time * 5)), 0, 1, 0, 0.08, WHITE, 200);
      }
      const [cx, cy] = camera.turn & 1 ? [CROWD_Y, CROWD_X] : [CROWD_X, CROWD_Y];
      const small = css < SMALL || mine.some((a, i) => mine.some((b, j) => j > i && Math.abs(a.x - b.x) * css < cx && Math.abs(a.y - b.y) * css < cy));
      for (const { nest: n, el } of this.badges.values()) {
        const p = camera.toScreenInto(n.x, n.y, this.pt);
        el.classList.toggle('small', small);
        el.style.transform = `translate(${p[0] / r.dpr}px, ${p[1] / r.dpr - n.r * (DRAW.nest < 1 ? 1.25 : 1.6) * css}px) translate(-50%, -100%)`;
      }
    }
    const was = this.rows;
    this.rows = new Map();
    // No work while the nest is fought over, locked or not yet whole.
    const idle = (n: Nest) => convertHalted(w, n);
    this.machines.draw(r, g.s.particles, w.nests, w.converts ?? [], machineR(w), idle, time);
    for (const c of w.converts ?? []) {
      const n = w.nests[c.nest], col = MATCH_RGB[c.p] ?? WHITE;
      const each = UNIT_STATS[c.out].interval;
      const paid = Math.floor(c.bank / each + 1e-6), all = Math.max(paid, Math.floor((c.bank + (c.coming + c.back.length) * convertWorth(c.kind)) / each + 1e-6));
      const stopped = idle(n);
      // below the level pips (above is where an alert's shield goes), or below the machine when it stands there
      const below = (c.x - n.x) * up.dx + (c.y - n.y) * up.dy;
      const k = DRAW.nest, top = Math.max((n.r * 1.7 + 8) * k, below + machineR(w) + 6 * k) + 6 * k;
      const wide = all > ROW * 2 ? ROW * 1.5 : ROW;
      const size = SHAPE * Math.sqrt(UNIT_STATS[c.out].size / UNIT_STATS[Kind.Dot].size), gap = size * 1.5;
      const at: number[] = [];
      for (let i = 0; i < all; i++) {
        const row = Math.floor(i / wide), inRow = Math.min(wide, all - row * wide);
        const dx = ((i % wide) - (inRow - 1) / 2) * gap, dy = top + row * gap;
        const x = upX(up, n.x, dx, dy), y = upY(up, n.y, dx, dy);
        r.unit(x, y, size, col[0], col[1], col[2], (i < paid ? 255 : 90) * (stopped ? 0.4 : 1), c.out, -Math.PI / 2);
        if (i < paid) at.push(x, y);
      }
      this.rows.set(n.id, { p: c.p, at });
    }
    for (const [id, { p, at }] of was) {
      if (this.rows.has(id) || w.nests[id]?.owner === p) continue;
      for (let i = 0; i < at.length; i += 2) g.s.particles.burst(at[i], at[i + 1], MATCH_RGB[p] ?? WHITE, 5, 60, 2, 0.6);
    }
  }
}
