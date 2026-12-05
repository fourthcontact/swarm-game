/**
 * Holding the line (#67) in the HUD: the wave timeline, its clock, the fallen
 * capital's countdown and the boon offer. Split out of hud.ts in #336.
 */
import type { GameView } from '../../game/gameView';
import { TICK_HZ, NEUTRAL } from '../../sim/index';
import { BOONS, SIEGE, WAVE_KINDS, waveSize } from '../../sim/modes/siege';
import type { WaveKind } from '../../sim/world';
import { formatSecs, formatTime } from '../common/format';
import { setStyle, setText } from '../common/patch';

/** Seconds of upcoming waves the siege timeline shows (#67). */
const SIEGE_SPAN = 90;
/** Wave icons on the timeline, by kind. */
const svg = (body: string) => `<svg viewBox="0 0 16 16" aria-hidden="true">${body}</svg>`;
const WAVE_ICON: Record<WaveKind, string> = {
  swarm: svg('<circle cx="5" cy="6" r="2.2"/><circle cx="11" cy="6" r="2.2"/><circle cx="8" cy="11" r="2.2"/>'),
  brutes: svg('<path d="M8 1.5 14 4v4.2c0 3.3-2.6 5.4-6 6.3-3.4-.9-6-3-6-6.3V4z"/>'),
  spears: svg('<path d="M2 14 11 5" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M9.5 2.5H14V7z"/>'),
  raiders: svg('<path d="M2 3l5 5-5 5zM8 3l5 5-5 5z"/>'),
  pincer: svg('<path d="M1 8l4-4v3h6V4l4 4-4 4V9H5v3z"/>'),
  colossus: svg('<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="8" cy="8" r="2"/>'),
};

/** The siege panel and the boon panel, inside the HUD's root. */
export class SiegePanel {
  private readonly siege: HTMLElement;
  private readonly siegeTrack: HTMLElement;
  private readonly boon: HTMLElement;
  private readonly boonHead: HTMLElement;
  /** the offer the boon panel shows (its closing tick), to rebuild it once per offer */
  private boonShown = -1;
  /** one icon per scheduled wave (#67), made when the siege is first seen */
  private waveIcons: HTMLElement[] = [];

  constructor(
    private readonly root: HTMLElement,
    private readonly pick: (k: number) => void,
  ) {
    this.siege = root.querySelector<HTMLElement>('.siege')!;
    this.siegeTrack = root.querySelector<HTMLElement>('.siege-track')!;
    this.boon = root.querySelector<HTMLElement>('.boon')!;
    this.boonHead = root.querySelector<HTMLElement>('.boon-head span')!;
  }

  /**
   * The waves walk along a timeline toward its left edge, arriving when they
   * reach it; the clock, and a countdown if the capital has fallen. Every
   * frame, so the icons glide.
   */
  update(g: GameView): void {
    const w = g.world;
    const sg = w.siege;
    setStyle(this.siege, 'display', sg ? 'block' : 'none');
    this.root.classList.toggle('has-siege', !!sg);
    if (!sg) return;
    if (!this.waveIcons.length) {
      this.waveIcons = sg.waves.map((wave, k) => {
        const i = document.createElement('span');
        i.className = `wave wave-${wave.kind}${k >= sg.waves.length / 2 ? ' late' : ''}`;
        i.innerHTML = `${WAVE_ICON[wave.kind]}${wave.from.length > 1 ? '<b>×2</b>' : ''}`;
        i.style.setProperty('--s', `${0.8 + Math.min(0.7, wave.size / 60)}`);
        this.siegeTrack.appendChild(i);
        return i;
      });
    }
    const span = SIEGE_SPAN * TICK_HZ;
    sg.waves.forEach((wave, k) => {
      const el = this.waveIcons[k];
      const dt = wave.at - (w.tick + g.session.alpha);
      const show = dt >= -0.6 * TICK_HZ && dt <= span;
      setStyle(el, 'display', show ? '' : 'none');
      if (!show) return;
      // To a tenth of a percent (#312): under half a pixel on the widest track, so it still glides,
      // but a write every few frames instead of every frame.
      setStyle(el, 'left', `${Math.max(0, (100 * dt) / span).toFixed(1)}%`);
      el.classList.toggle('arrived', dt <= 0);
      // The tooltip counts whole seconds: rebuilt once a second, not every frame.
      const secs = Math.floor(Math.max(0, Math.round(dt)) / TICK_HZ);
      if (el.dataset.secs !== String(secs)) {
        el.dataset.secs = String(secs);
        el.title = `${WAVE_KINDS[wave.kind].name} · ${waveSize(w, wave)}${wave.from.length > 1 ? ' (two sides)' : ''} · in ${formatSecs(secs)}`;
      }
    });
    const left = Math.max(0, sg.until - w.tick);
    const clock = this.siege.children[1] as HTMLElement;
    const text = `Hold ${formatTime(left)}`;
    if (clock.textContent !== text) clock.textContent = text;
    const lost = this.siege.children[2] as HTMLElement;
    // The fallen capital to retake first: yours, else the one closest to gone (co-op, #228).
    let fallen: (typeof sg.defenders)[number] | undefined;
    for (const d of sg.defenders) if (d.lostAt >= 0 && (!fallen || (d.f === g.human) > (fallen.f === g.human) || ((d.f === g.human) === (fallen.f === g.human) && d.lostAt < fallen.lostAt))) fallen = d;
    setStyle(lost, 'display', fallen ? 'block' : 'none');
    if (fallen) {
      const left = SIEGE.retake - (w.tick - fallen.lostAt);
      const whose = fallen.f === g.human ? 'your capital' : "an ally's capital";
      setText(lost, left > 0 ? `Retake ${whose}: ${formatTime(left)}` : `Retake ${whose} before the clock runs out`);
    }
    // The Bloom's nests in the field: what taking them would save you.
    const held = sg.bloomNests.filter((id) => w.nests[id].owner === NEUTRAL).length;
    const bloom = this.siege.children[3] as HTMLElement;
    const btext = held ? `${held} Bloom nest${held > 1 ? 's' : ''} feed the waves (+${Math.round(100 * SIEGE.perNest * held)}%): take them to thin them` : 'The Bloom holds no nests: its waves are at their weakest';
    if (bloom.textContent !== btext) bloom.textContent = btext;

    // A boon on offer: three choices and the time left to pick.
    const offer = sg.offer;
    setStyle(this.boon, 'display', offer ? 'block' : 'none');
    if (!offer) {
      this.boonShown = -1;
      return;
    }
    if (this.boonShown !== offer.until) {
      this.boonShown = offer.until;
      const list = this.boon.querySelector('.boon-list')!;
      list.innerHTML = offer.ids.map((id, k) => `<button data-k="${k}"><b>${BOONS[id].name}</b><small>${BOONS[id].text}</small></button>`).join('');
      list.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.addEventListener('click', () => this.pick(Number(b.dataset.k))));
    }
    setText(this.boonHead, `${Math.ceil((offer.until - w.tick) / TICK_HZ)}s, then the first is yours`);
  }
}
