// A side of bots with no way back asks to resign (the slower pace,
// sim/ai/bot/resign.ts): a small card with yes and no, while the match goes on.
// A bar runs down to when they stop waiting. Loaded only in matches with the pace on.
import type { GameView } from '../../game/view';
import { MATCH_HEX, nameOf } from '../../render/palette';
import { TICK_HZ } from '../../sim/constants';
import { PACE } from '../../sim/pace';
import { paceOf } from '../../sim/playtest';
import { setStyle, setText } from '../common/patch';
import './concede.css';

/** How long an answer hides the card while its order is on the way (ms). */
const PENDING_MS = 1500;

export class ConcedeCard {
  private readonly el: HTMLDivElement;
  private readonly text: HTMLElement;
  private readonly bar: HTMLElement;
  private team = -1;
  private pendingAt = -PENDING_MS;

  constructor(parent: HTMLElement, private readonly game: () => GameView | null, private readonly name: (f: number) => string = nameOf) {
    this.el = document.createElement('div');
    this.el.className = 'concede';
    this.el.hidden = true;
    this.el.setAttribute('role', 'status');
    this.el.innerHTML = '<span></span><div class="concede-row"><button class="small primary">Accept</button><button class="small">Play on</button></div><i></i>';
    this.text = this.el.querySelector('span')!;
    this.bar = this.el.querySelector('i')!;
    this.el.querySelectorAll('button').forEach((b, k) => {
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        b.blur();
        this.answer(k === 0);
      });
    });
    parent.append(this.el);
  }

  private answer(ok: boolean): void {
    const g = this.game();
    if (!g || this.team < 0) return;
    g.session.issue({ t: 'concede', p: g.human, team: this.team, ok });
    this.pendingAt = performance.now();
    this.el.hidden = true;
  }

  update(g: GameView): void {
    const w = g.world;
    const c = g.human >= 0 && !g.spectating && !w.over ? (paceOf(w)?.askedOf(w, g.human) ?? null) : null;
    const show = !!c && !(c.team === this.team && performance.now() - this.pendingAt < PENDING_MS);
    this.el.hidden = !show;
    if (!c || !show) return;
    this.team = c.team;
    const who = w.factions.filter((f) => f.active && !f.eliminated && f.team === c.team).map((f) => f.id);
    setText(this.text, `${who.map(this.name).join(' + ')} ${who.length > 1 ? 'want' : 'wants'} to resign`);
    setStyle(this.el, '--c', MATCH_HEX[who[0]]);
    setStyle(this.bar, 'transform', `scaleX(${Math.max(0, (c.until - w.tick) / (PACE.bot.resign.ask * TICK_HZ))})`);
  }
}
