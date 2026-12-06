/**
 * The tutorial coach in the HUD (#17): the step's text and progress, and the
 * spotlight that lifts an element to the middle of the screen (#115). Split
 * out of hud.ts in #336.
 */
import type { GameView } from '../../game/view';
import { MISSION_LIST } from '../../game/tutorial/catalog';
import type { StepCtx } from '../../game/tutorial/types';
import { setHtml, setStyle } from '../common/patch';

export class Coach {
  /** the coach panel */
  readonly el: HTMLElement;
  private key = '';
  /** the coach's step context, refilled each update rather than built anew (#313) */
  private readonly ctx: StepCtx = { w: null!, human: -1, log: [] };
  /** the coach's parts, found once (#312) */
  private readonly next: HTMLElement;
  private readonly hold: HTMLElement;
  private readonly holdBar: HTMLElement;
  private readonly status: HTMLElement;
  private readonly title: HTMLElement;
  private readonly text: HTMLElement;
  private readonly skip: HTMLElement;
  private readonly pips: HTMLElement;
  /** the element the coach has brought to the middle (#115), and the window and element size it was placed for */
  private spotEl: HTMLElement | null = null;
  private spotView = '';
  /** the spotlit element's own transform at home */
  private spotBase = '';
  /** the spotlit element's size and the window's at the last measure */
  private spotNow = '';

  constructor(
    /** the HUD's root, where steps find what to pulse and spotlight */
    private readonly root: HTMLElement,
    /** the rotating tip, hidden while the coach talks */
    private readonly tip: HTMLElement,
  ) {
    const q = (s: string) => root.querySelector<HTMLElement>(s)!;
    this.el = q('.coach');
    this.next = q('.coach-next');
    this.hold = q('.coach-hold');
    this.holdBar = q('.coach-hold b');
    this.status = q('.coach-status');
    this.title = q('.coach small');
    this.text = q('.coach p');
    this.skip = q('.coach [data-a=skip]');
    this.pips = q('.coach .pips');
  }

  /** the spotlit element, if any */
  get spot(): HTMLElement | null {
    return this.spotEl;
  }

  /** Called from the HUD's measure, in its reads (#312): the spotlit element's size now. */
  measured(): void {
    if (this.spotEl) this.spotNow = this.spotKey();
  }

  private clearSpot(): void {
    if (!this.spotEl) return;
    this.spotEl.classList.remove('coach-spot');
    this.spotEl.style.transform = '';
    this.spotEl = null;
    this.spotBase = '';
    this.spotNow = '';
  }

  /** Move the spotlit element from its home spot to the middle of the screen, enlarged. */
  private placeSpot(remeasure: boolean): void {
    const e = this.spotEl!;
    // Measure its home without the transform (and without a transition, so the reading is real).
    if (remeasure) {
      e.style.transition = 'none';
      e.style.transform = '';
    }
    const r = e.getBoundingClientRect();
    // Its own transform at home (the bottom bar is centred with one): kept, with the move on top.
    if (remeasure || !this.spotBase) this.spotBase = getComputedStyle(e).transform.replace('none', '');
    // Into the space under the coach panel, so it never covers the text or Next: as large as
    // fits (2.4× at most), never smaller than it is.
    const top = this.el.getBoundingClientRect().bottom + 12;
    const room = Math.max(40, innerHeight - top - 12);
    const fit = Math.min(2.4, (0.92 * innerWidth) / Math.max(1, r.width), Math.min(0.85 * room, 0.5 * Math.min(innerWidth, innerHeight)) / Math.max(1, r.height));
    const k = Math.max(1, fit);
    const dx = innerWidth / 2 - (r.left + r.width / 2), dy = top + room / 2 - (r.top + r.height / 2);
    e.style.transform = `translate(${dx}px, ${dy}px) ${this.spotBase} scale(${k})`;
    if (remeasure) {
      void e.offsetWidth;
      e.style.transition = '';
    }
    this.spotView = this.spotNow = this.spotKey();
  }

  private spotKey(): string {
    return `${innerWidth}x${innerHeight}:${this.spotEl?.offsetWidth}x${this.spotEl?.offsetHeight}`;
  }

  /** The current step's instruction and progress. */
  update(g: GameView, mobile: boolean): void {
    const m = g.coached;
    // The live status line changes on its own; everything else only when the step does.
    const ctx = this.ctx;
    ctx.w = g.world;
    ctx.human = g.human;
    ctx.log = g.session.log;
    const status = m?.current?.status?.(m.ctx(ctx)) ?? '';
    // Your part done, the step waits on the world (#115): say so instead of asking again.
    const wait = m ? g.waitHint : null;
    const waiting = !!wait;
    setStyle(this.next, 'display', m?.current?.next ? '' : 'none');
    setStyle(this.hold, 'display', g.readLeft > 0 ? '' : 'none');
    setStyle(this.holdBar, 'width', `${Math.round(g.readLeft * 100)}%`);
    setHtml(this.status, status);
    setStyle(this.status, 'display', status ? '' : 'none');
    const shown = wait ? (mobile ? wait.mobile : wait.desktop) : '';
    const key = m ? `${m.index}:${m.step}:${mobile}:${shown}` : '';
    // A resize, a turned phone, or the element changing size (buttons shown or hidden) moves its
    // home: centre it again. The size is the last measure's (#312), so this reads nothing.
    if (this.spotEl && this.spotNow && this.spotNow !== this.spotView) this.placeSpot(true);
    if (key === this.key) return;
    this.key = key;
    this.el.classList.toggle('on', !!m);
    if (!m) {
      this.root.querySelectorAll('.coach-pulse').forEach((e) => e.classList.remove('coach-pulse'));
      // A mission skipped mid-spotlight sends the element home too.
      this.clearSpot();
      return;
    }
    this.tip.style.display = 'none';
    const step = m.current;
    const guide = m === g.briefing;
    // A battle briefing (#218) names the battle; its Skip just ends the briefing.
    this.title.textContent = guide ? `Battle briefing · ${m.mission.title}` : `Mission ${m.index + 1} of ${MISSION_LIST.length} · ${m.mission.title}`;
    const skip = this.skip;
    skip.textContent = guide ? 'Skip briefing' : 'Skip mission';
    // The graduation match can't be skipped (#147).
    skip.style.display = m.mission.real ? 'none' : '';
    const text = wait ?? step?.text;
    this.text.innerHTML = text ? (mobile ? text.mobile : text.desktop) : 'Mission complete!';
    this.el.classList.toggle('waiting', waiting);
    this.pips.innerHTML = m.mission.steps.map((_, i) => `<i class="${i < m.step ? 'done' : i === m.step ? 'now' : ''}"></i>`).join('');
    this.root.querySelectorAll('.coach-pulse').forEach((e) => e.classList.remove('coach-pulse'));
    if (step?.pulse) this.root.querySelector(step.pulse)?.classList.add('coach-pulse');
    // A spotlit element (#115) glides to the middle, enlarged; clearing it glides it home.
    // Consecutive steps on the same element (a tour of the bottom bar) keep it where it is.
    const next = step?.spotlight ? this.root.querySelector<HTMLElement>(step.spotlight) : null;
    if (next !== this.spotEl) {
      this.clearSpot();
      this.spotEl = next;
      if (next) {
        next.classList.add('coach-spot');
        this.placeSpot(false);
      }
    }
    this.el.classList.remove('pop');
    void this.el.offsetWidth;
    this.el.classList.add('pop');
  }
}
