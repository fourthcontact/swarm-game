import { FACTION_NAMES } from '../../content/factions';
import { hex, type GameView } from '../../game/gameView';

import { esc } from '../common/dom';
import { setHtml, setStyle, setText, setTitle } from '../common/patch';
import { formatSecs, formatTime } from '../common/format';
import { isMobile, LAYOUT_EVENT } from '../common/mobile';
import { MISSIONS, type StepCtx } from '../../game/tutorial';
import { ALLY_MARK, sideOf, teamLayout, teamName, teamsLine, teamsList, verb, type TeamGroup, type TeamLayout } from './teams';
import { heartSlot, standingNests } from '../../sim/modes/heart';
import { BOONS, SIEGE, WAVE_KINDS, waveSize } from '../../sim/modes/siege';
import type { WaveKind } from '../../sim/world';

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
import { type NestPower, dominationBanner, dominationStatus, keyEta, keyHeld, keyRate, keyScoring, keyTarget, keyTeam, soonestKeyWin, UNIT_STATS, KEYS, MAX_LEVEL, NEST_BLURB, NEST_NAMES, NEUTRAL, POWER, TICK_HZ, UPGRADE_COST, bloodCost, siphonWait, surgeCost } from '../../sim/index';
import { readKey, writeKey } from '../../common/storage';
import { timers } from '../common/timers';

/** `disabled` only when it changes (#312): setting it to the same value still touches the attribute. */
const setDisabled = (b: HTMLButtonElement, v: boolean): void => {
  if (b.disabled !== v) b.disabled = v;
};

const TIPS = [
  'Drag to select your dots, right-click to send them. Tap on touch.',
  'On a trackpad, hold Space and sweep the cursor to paint-select dots. WASD pans the map.',
  'Pick a type out of a blob with 1–4: 1 Swarmers, 2 Shields, 3 Spears, 4 Raiders. Shift+number drops that type.',
  'Click one of your nests, then right-click somewhere to set its rally point.',
  'Select a nest and press U to feed it dots and level it up.',
  'Surge (Q) makes selected dots faster, stronger and tougher. Nova (E) blasts enemies but costs some of your own dots.',
  'Hold 70% of the nests (60% on large maps; more in a team match, most for the bigger team) for 30 seconds to win by domination. The mark on the nest bar shows your line.',
  'Your count at the top is army / supply cap. Every nest you hold raises the cap; at the cap your nests stop producing.',
  'Ctrl+5–9 saves a control group, 5–9 recalls it. C centers the camera on your selection, 0 fits the map.',
  'Each nest type you hold unlocks a power: Forge → Fortify (R), Spire → Barrage (F), Den → Blink (G), Bastion → Lockdown (T).',
  'Spears pierce Shields, Shields stop Swarmers, Swarmers overrun Spears. Raiders capture nests three times faster.',
];

/** Small icons matching the in-game unit shapes. */
/** What each level adds (index = level). */
const LEVEL_PERKS = ['', '', '×1.5 spawns, a turret, faster recovery', '×2 spawns, veteran units (+35% HP), stronger nest power'];

const KIND_ICON = [
  '<svg viewBox="-9 -9 18 18"><rect x="-7" y="-6" width="6" height="6"/><rect x="1" y="-7" width="6" height="6"/><rect x="-3" y="1" width="6" height="6"/></svg>',
  '<svg viewBox="-9 -9 18 18"><rect x="-6" y="-6" width="12" height="12" class="hollow"/></svg>',
  '<svg viewBox="-9 -9 18 18"><polygon points="0,-8 3,0 0,8 -3,0"/></svg>',
  '<svg viewBox="-9 -9 18 18"><polygon points="7,0 -6,-6 -3,0 -6,6"/></svg>',
];

// What beats what, phrased for your own group and for an enemy group.
const OWN_TIPS = [
  'Swarmers overrun Spears · Shields stop them',
  'Shields stop Swarmers · Spears pierce them',
  'Spears pierce Shields · keep away from Swarmers',
  'Raiders steal nests · avoid fights',
];
const ENEMY_TIPS = [
  'Enemy Swarmers: answer with Shields',
  'Enemy Shields: answer with Spears',
  'Enemy Spears: answer with Swarmers',
  'Enemy Raiders: guard your nests',
];

/** An order delay this long shows amber, and this long red (#161; raised in #198): the HUD's and the pause menu's. */
export const DELAY_WARN_MS = 200;
export const DELAY_BAD_MS = 350;

type HudAction =
  | 'all' | 'surge' | 'nova' | 'upgrade' | 'clear' | 'nearest' | 'pause' | 'mute'
  | 'fortify' | 'barrage' | 'blink' | 'lockdown' | 'skip' | 'go' | 'next';

/** DOM heads-up display. Refreshed ~10x/s so it never costs layout every frame. */
/** How long GO shows (#235), ticks. */
const GO_TICKS = Math.round(1.2 * TICK_HZ);
/** Domination (#239): a side this close to winning on key nests, at its rate, gets the alarm */

export class Hud {
  readonly el: HTMLDivElement;
  private bar: HTMLDivElement;
  private chips: HTMLDivElement;
  /** chips in the order shown (by team in a team match, #74), and what that order was built from */
  private chipEls: HTMLElement[] = [];
  private chipKey = '';
  /** the coach's step context, refilled each update rather than built anew (#313) */
  private readonly coachCtx: StepCtx = { w: null!, human: -1, log: [] };
  /** the start banner and the strip's popover (#74), and the match they were made for */
  private teamBanner: HTMLDivElement;
  /** "you are here" on your home nest at the start (#235) */
  private youTag: HTMLDivElement;
  /** the opening's end (#235): everyone can move */
  private goBanner: HTMLDivElement;
  private teamPop: HTMLDivElement;
  private teamsGame: GameView | null = null;
  /** the match's teams, fixed at its start, and each faction's group (#74) */
  private layout: TeamLayout = { team: false, groups: [] };
  private groupOf = new Map<number, TeamGroup>();
  /** the tick the popover last refreshed */
  private popTick = 0;
  private clock: HTMLSpanElement;
  /** networked: how long orders take (#161) */
  private ping: HTMLSpanElement;
  private sel: HTMLDivElement;
  private energyFill: HTMLDivElement;
  private energyText: HTMLSpanElement;
  private btn: Record<string, HTMLButtonElement> = {};
  private toasts: HTMLDivElement;
  /** a line that stays up (#183): you're out, rejoining, a bot is playing for you… */
  private bannerEl: HTMLDivElement;
  private bannerKey = '';
  /** a faction's name as players know it: their character's in a room, else the colour's */
  names: (faction: number) => string = (f) => FACTION_NAMES[f];
  private dom: HTMLDivElement;
  private heartBar: HTMLDivElement;
  /** the heart bar's bottom needs measuring again for the toasts under it (#267) */
  private heartToastStale = true;
  private warlordChip: HTMLDivElement;
  private siege: HTMLDivElement;
  private siegeTrack: HTMLDivElement;
  private boon: HTMLDivElement;
  /** the offer the boon panel shows (its closing tick), to rebuild it once per offer */
  private boonShown = -1;
  /** one icon per scheduled wave (#67), made when the siege is first seen */
  private waveIcons: HTMLElement[] = [];
  /** the warlord in this battle (#66), whose chip greys out once it's eliminated */
  private warlord = -1;
  private nestShare: HTMLDivElement;
  private domMark: HTMLElement;
  private readonly keyStrip: HTMLElement;
  private readonly ksPips: HTMLElement;
  private readonly ksBars: HTMLElement;
  private readonly ksEta: HTMLElement;
  private readonly ksText: HTMLElement;
  private keySig = '';
  private barSig = '';
  /** when each side's score bar stops flashing (ms, performance.now) */
  private flashUntil = new Map<number, number>();
  /** the side past KEYS.threat last update, to flash its bar as it gets there */
  private threatTeam = -1;
  private nestCard: HTMLDivElement;
  private tip: HTMLDivElement;
  private aimHint: HTMLDivElement;
  private bottom: HTMLDivElement;
  private top: HTMLDivElement;
  private coach: HTMLDivElement;
  private coachKey = '';
  /** the coach's parts, found once (#312) */
  private readonly coachNext: HTMLElement;
  private readonly coachHold: HTMLElement;
  private readonly coachHoldBar: HTMLElement;
  private readonly coachStatus: HTMLElement;
  private readonly coachTitle: HTMLElement;
  private readonly coachText: HTMLElement;
  private readonly coachSkip: HTMLElement;
  private readonly coachPips: HTMLElement;
  /** the counter wheel's nodes and arrows, and each type chip's count (#312) */
  private readonly wheelNodes: SVGGElement[];
  private readonly wheelArrows: SVGPathElement[];
  private readonly kindCounts: HTMLElement[];
  private readonly upgradeLabel: HTMLElement;
  private readonly boonHead: HTMLElement;
  /** the warlord chip's citadel bar, if it has one */
  private citadelBar: HTMLElement | null = null;
  /** the view's size and the top bar's bottom at the last measure: a change can move the heart bar (#312) */
  private view = '';
  /** the spotlit element's size and the window's at the last measure */
  private spotNow = '';
  /** CSS px of the view covered by the top panel and the bottom bar, or the side rails (#113), for the camera */
  insetTop = 0;
  insetBottom = 0;
  insetLeft = 0;
  insetRight = 0;
  /** the selection chips, energy bar and action buttons: the side rails in landscape (#113) */
  private chipsEl!: HTMLElement;
  private energyEl!: HTMLElement;
  private actionsEl!: HTMLElement;
  /** a turned phone swaps the layout: measure at once, not on the next 0.1 s update */
  private readonly onLayout = (): void => {
    this.heartToastStale = true;
    this.measure();
  };
  private counters: HTMLDivElement;
  private kindChips: HTMLButtonElement[] = [];
  /** the match this HUD is showing (set every update) */
  private game: GameView | null = null;
  private counterCap: HTMLDivElement;
  private tipIdx = 0;
  private tipTimer = 0;
  private acc = 0;

  constructor(
    root: HTMLElement,
    private readonly actions: Record<HudAction, () => void>,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'hud';
    this.el.innerHTML = `
      <div class="hud-top">
        <div class="strength" title="Army size"></div>
        <div class="nestshare" title="Nests held. Hold past the marker for 30s to win by domination"><div class="segs"></div><span class="mark"></span></div>
        <div class="keystrip" hidden><div class="ks-row"><span class="ks-pips"></span><div class="ks-bars"></div><span class="ks-eta"></span></div><span class="ks-text"></span></div>
        <div class="chips"></div>
        <div class="team-pop"></div>
      </div>
      <div class="team-banner" title="Tap to hide"></div>
      <div class="you-tag">YOU</div>
      <div class="go-banner">GO</div>
      <div class="hud-tr">
        <span class="ping" hidden title="How long your orders take to land, round trip included"></span>
        <span class="clock">0:00</span>
        <button class="icon" data-a="mute" title="Mute (M)">♪</button>
        <button class="icon" data-a="pause" title="Pause (Esc)">❚❚</button>
      </div>
      <div class="warlord-chip"></div>
      <div class="siege"><div class="siege-track"><span class="siege-now"></span></div><div class="siege-clock"></div><div class="siege-lost"></div><div class="siege-bloom"></div></div>
      <div class="boon"><div class="boon-head">Pick one <span></span></div><div class="boon-list"></div></div>
      <div class="heartbar"><div class="heart-name">The Bloom's heart</div><div class="heart-hp"><i></i></div><div class="heart-ward"></div></div>
      <div class="dom"><div class="dom-time"></div><div class="dom-text"></div><div class="dom-bar"><i></i></div></div>
      <div class="toasts"></div>
      <div class="hud-banner" hidden><span></span><div class="banner-btns"></div></div>
      <div class="nestcard"></div>
      <div class="aimhint"><span></span><button class="cancel">Cancel</button></div>
      <div class="tip"><span></span><button class="x" title="Hide tips">✕</button></div>
      <div class="coach"><small></small><p></p><div class="coach-status"></div><div class="coach-hold"><span>Paused to read · act any time to go on</span><i><b></b></i><button class="small primary" data-a="go">Go</button></div><div class="coach-next"><button class="small primary" data-a="next">Next ›</button></div><div class="coach-row"><span class="pips"></span><button class="small" data-a="skip">Skip mission</button></div></div>
      <div class="counters" title="Spears pierce Shields · Shields stop Swarmers · Swarmers overrun Spears">
        <svg viewBox="0 0 120 92" aria-hidden="true">
          <defs>
            <marker id="ah" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
              <path d="M0,0 L8,4 L0,8 z" fill="context-stroke"></path>
            </marker>
          </defs>
          <path class="arrow" data-from="2" data-to="1" d="M68,20 Q98,30 96,56" marker-end="url(#ah)"></path>
          <path class="arrow" data-from="1" data-to="0" d="M84,76 Q60,90 36,76" marker-end="url(#ah)"></path>
          <path class="arrow" data-from="0" data-to="2" d="M22,58 Q20,30 50,20" marker-end="url(#ah)"></path>
          <g class="node" data-k="2" transform="translate(60,14)"><polygon points="0,-11 4,0 0,11 -4,0"></polygon><text x="9" y="4">3</text><text class="kname" x="9" y="3">Spears</text></g>
          <g class="node" data-k="1" transform="translate(98,70)"><rect x="-8" y="-8" width="16" height="16" class="hollow"></rect><text x="-3" y="20">2</text><text class="kname" x="0" y="19">Shields</text></g>
          <g class="node" data-k="0" transform="translate(22,70)"><rect x="-9" y="-7" width="7" height="7"></rect><rect x="1" y="-8" width="7" height="7"></rect><rect x="-4" y="1" width="7" height="7"></rect><text x="-3" y="20">1</text><text class="kname" x="0" y="19">Swarmers</text></g>
          <g class="node raider" data-k="3" transform="translate(60,52)"><polygon points="7,0 -6,-6 -3,0 -6,6"></polygon><text x="10" y="4">4</text><text class="kname" x="0" y="15">Raiders</text></g>
        </svg>
        <div class="counter-cap"></div>
      </div>
      <div class="hud-bottom">
        <div class="selinfo"></div>
        <div class="selchips">${[0, 1, 2, 3]
          .map((k) => `<button class="kchip" data-k="${k}" title="${k + 1} or click: keep only ${UNIT_STATS[k].name}s · Shift+${k + 1} or Shift-click: drop them">${KIND_ICON[k]}<b></b><kbd>${k + 1}</kbd></button>`)
          .join('')}</div>
        <div class="energy"><div class="fill"></div><span>Energy</span></div>
        <div class="actions">
          <button data-a="all">All<kbd>Z</kbd></button>
          <button data-a="surge" class="power">Surge<kbd>Q</kbd><small>${POWER.surgeCost}</small></button>
          <button data-a="nova" class="power">Nova<kbd>E</kbd><small>${POWER.novaCost}</small></button>
          <button data-a="fortify" class="power nest" title="Selected dots take half damage but move slower. From a Forge.">Fortify<kbd>R</kbd><small>${POWER.fortifyCost}</small></button>
          <button data-a="barrage" class="power nest" title="Artillery shell launched from your nearest nest: lands at the cursor after a short warning. Needs a Spire; reaches about ${POWER.barrageRange} px from your nests.">Barrage<kbd>F</kbd><small>${POWER.barrageCost}</small></button>
          <button data-a="blink" class="power nest" title="Teleport the selected dots toward the cursor. From a Den.">Blink<kbd>G</kbd><small>${POWER.blinkCost}</small></button>
          <button data-a="lockdown" class="power nest" title="Stop an enemy nest spawning for a while. From a Bastion.">Lockdown<kbd>T</kbd><small>${POWER.lockdownCost}</small></button>
          <button data-a="upgrade" style="display:none"><span class="ulabel">Upgrade</span><kbd>U</kbd><small class="ucost"></small></button>
          <button data-a="nearest" class="touch" title="Send the selected dots to your nearest nest">⌂</button>
          <button data-a="clear" class="touch">✕</button>
        </div>
      </div>`;
    root.appendChild(this.el);
    const q = <T extends HTMLElement>(s: string) => this.el.querySelector(s) as T;
    this.counters = q('.counters');
    this.kindChips = [...this.el.querySelectorAll<HTMLButtonElement>('.kchip')];
    for (const b of this.kindChips) {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.game?.filterSelection(Number(b.dataset.k), e.shiftKey);
        b.blur();
      });
    }
    // Wheel icons work like chips: narrow the selection, or grab that type on screen.
    this.counters.querySelectorAll<SVGGElement>('.node').forEach((n) => {
      n.addEventListener('click', (e) => {
        e.stopPropagation();
        const g = this.game;
        if (!g) return;
        const k = Number(n.dataset.k);
        if (g.selectionMix()[k] > 0) g.filterSelection(k, e.shiftKey);
        else g.selectKindOnScreen(k);
      });
    });
    this.counterCap = q('.counter-cap');
    this.bar = q('.strength');
    this.chips = q('.chips');
    this.teamBanner = q('.team-banner');
    this.youTag = q('.you-tag');
    this.goBanner = q('.go-banner');
    this.teamPop = q('.team-pop');
    // Who's on your team, at any time: tap the strip (#74).
    this.chips.addEventListener('click', (e) => {
      e.stopPropagation();
      const g = this.game;
      if (!g || !this.layout.team) return;
      this.teamPop.classList.toggle('on');
      if (this.teamPop.classList.contains('on')) setHtml(this.teamPop, teamsList(g.world, g.human));
    });
    this.teamPop.addEventListener('click', (e) => {
      e.stopPropagation();
      this.teamPop.classList.remove('on');
    });
    this.teamBanner.addEventListener('click', (e) => {
      e.stopPropagation();
      this.teamBanner.classList.remove('on');
    });
    this.clock = q('.clock');
    this.ping = q('.ping');
    this.sel = q('.selinfo');
    this.energyFill = q('.energy .fill');
    this.energyText = q('.energy span');
    this.toasts = q('.toasts');
    this.bannerEl = q('.hud-banner');
    this.dom = q('.dom');
    this.heartBar = q('.heartbar');
    this.warlordChip = q('.warlord-chip');
    this.siege = q('.siege');
    this.siegeTrack = q('.siege-track');
    this.boon = q('.boon');
    this.nestShare = q('.nestshare .segs');
    this.domMark = q('.nestshare .mark');
    this.keyStrip = q('.keystrip');
    this.ksPips = q('.ks-pips');
    this.ksBars = q('.ks-bars');
    this.ksEta = q('.ks-eta');
    this.ksText = q('.ks-text');
    this.nestCard = q('.nestcard');
    this.tip = q('.tip');
    this.aimHint = q('.aimhint');
    this.bottom = q('.hud-bottom');
    this.top = q('.hud-top');
    this.coach = q('.coach');
    this.coachNext = q('.coach-next');
    this.coachHold = q('.coach-hold');
    this.coachHoldBar = q('.coach-hold b');
    this.coachStatus = q('.coach-status');
    this.coachTitle = q('.coach small');
    this.coachText = q('.coach p');
    this.coachSkip = q('.coach [data-a=skip]');
    this.coachPips = q('.coach .pips');
    this.wheelNodes = [...this.counters.querySelectorAll<SVGGElement>('.node')];
    this.wheelArrows = [...this.counters.querySelectorAll<SVGPathElement>('.arrow')];
    this.kindCounts = this.kindChips.map((b) => b.querySelector('b')!);
    this.upgradeLabel = q('.ulabel');
    this.boonHead = q('.boon-head span');
    this.measure();
    q<HTMLButtonElement>('.aimhint .cancel').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.game) this.game.aim = null;
    });
    this.el.querySelectorAll<HTMLButtonElement>('button[data-a]').forEach((b) => {
      const a = b.dataset.a as keyof typeof this.actions;
      this.btn[a] = b;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.actions[a]();
        b.blur();
      });
    });
    if (readKey('swarm.hideTips') === '1') this.tip.style.display = 'none';
    q<HTMLButtonElement>('.tip .x').addEventListener('click', () => {
      this.tip.style.display = 'none';
      writeKey('swarm.hideTips', '1');
    });
    this.showTip();
    this.chipsEl = q('.selchips');
    this.energyEl = q('.energy');
    this.actionsEl = q('.actions');
    window.addEventListener(LAYOUT_EVENT, this.onLayout);
    this.measure();
  }

  /** A button's cost label, found once (#312). */
  private costs = new Map<HTMLElement, HTMLElement>();
  private costOf(b: HTMLElement): HTMLElement {
    let c = this.costs.get(b);
    if (!c) this.costs.set(b, (c = b.querySelector<HTMLElement>('small')!));
    return c;
  }

  private showTip(): void {
    (this.tip.firstElementChild as HTMLElement).textContent = TIPS[this.tipIdx % TIPS.length];
  }

  setMuted(m: boolean): void {
    this.btn.mute.classList.toggle('off', m);
  }

  /** Show a line that stays until replaced or cleared (null), with optional buttons. */
  banner(text: string | null, buttons: { label: string; on: () => void; primary?: boolean }[] = []): void {
    const key = text === null ? '' : `${text}|${buttons.map((b) => b.label).join('|')}`;
    if (key === this.bannerKey) return;
    this.bannerKey = key;
    this.bannerEl.hidden = text === null;
    (this.bannerEl.firstElementChild as HTMLElement).textContent = text ?? '';
    const row = this.bannerEl.lastElementChild as HTMLElement;
    row.innerHTML = '';
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.className = `small${b.primary ? ' primary' : ''}`;
      btn.textContent = b.label;
      btn.addEventListener('click', b.on);
      row.append(btn);
    }
  }

  toast(msg: string, color = '#cfd6ff'): void {
    const t = document.createElement('div');
    t.className = 'toast';
    t.style.setProperty('--c', color);
    t.textContent = msg;
    this.toasts.prepend(t);
    while (this.toasts.children.length > 4) this.toasts.lastElementChild!.remove();
    this.toastTimers.later(() => t.classList.add('out'), 2600);
    this.toastTimers.later(() => t.remove(), 3200);
  }
  /** cancelled by destroy (#317) */
  private toastTimers = timers();

  /**
   * How much of the screen the top panel and bottom bar (or the side rails)
   * cover, and where the panels that float under the top bar go. Every read
   * comes first and every write after (#312), so this costs one layout, not
   * one per read; the update calls it last, after its content writes.
   */
  measure(): void {
    // Reads.
    const h = this.el.clientHeight || window.innerHeight;
    const w = this.el.clientWidth || window.innerWidth;
    // Landscape phones (#113): chips, energy and the wheel down the left, actions down the right.
    const rails = !!this.chipsEl && document.body.classList.contains('mobile') && document.body.classList.contains('land');
    let insetLeft = 0, insetRight = 0;
    if (rails) {
      const box = (e: Element) => e.getBoundingClientRect();
      const shown = (r: DOMRect) => r.width > 0 && r.height > 0;
      const left = [this.chipsEl, this.energyEl, this.counters].map(box).filter(shown);
      const right = box(this.actionsEl);
      // Rects at home: a spotlit element (#115) lifted to the middle doesn't count.
      insetLeft = this.spot === this.counters || this.spot === this.bottom ? this.insetLeft : left.length ? Math.max(...left.map((r) => r.right)) : 0;
      insetRight = this.spot === this.bottom ? this.insetRight : shown(right) ? Math.max(0, w - right.left) : 0;
    }
    const hudTop = this.el.getBoundingClientRect().top;
    const topBottom = Math.max(0, this.top.getBoundingClientRect().bottom);
    // The coach and the near-win banner only move down (a translateX at most), so their height places their bottom.
    const coachH = this.coach.offsetHeight;
    const domH = this.dom.offsetHeight;
    const b = this.bottom;
    const bottomH = b.offsetHeight, bottomTop = b.offsetTop;
    // The heart bar's bottom, for the toasts under it (#267): only when it can have moved.
    const view = `${w}x${h}:${hudTop}:${topBottom}`;
    if (view !== this.view) this.heartToastStale = true;
    const heart = this.heartToastStale && this.el.classList.contains('has-heart') ? this.heartBar.getBoundingClientRect().bottom : -1;
    if (this.spot) this.spotNow = this.spotKey();

    // Writes, each only when its value changed.
    this.insetLeft = insetLeft;
    this.insetRight = insetRight;
    this.view = view;
    // Floating panels sit above the bottom bar, whose height depends on what's in it.
    setStyle(this.el, '--hudb', `${bottomH}px`);
    setStyle(this.el, '--hudl', `${Math.round(insetLeft)}px`);
    setStyle(this.el, '--hudr', `${Math.round(insetRight)}px`);
    const coachTop = Math.round(topBottom + 8);
    setStyle(this.coach, 'top', `${coachTop}px`);
    const coachBottom = hudTop + coachTop + coachH;
    this.insetTop = coachH > 0 ? Math.max(topBottom, coachBottom) : topBottom;
    // Toasts drop below the tutorial coach while it's up.
    setStyle(this.toasts, 'top', coachH > 0 ? `${Math.round(coachBottom + 8)}px` : '');
    // Its laid-out place, not where a tutorial spotlight has lifted it to (#115).
    this.insetBottom = !rails && bottomH > 0 ? Math.max(0, h - bottomTop) : 0;
    // The near-win banner (#254) under the key strip, however many sides it shows, and toasts under the banner.
    const domTop = Math.round(topBottom - hudTop + 8);
    setStyle(this.el, '--domtop', `${domTop}px`);
    if (domH > 0) setStyle(this.el, '--toasttop', `${domTop + domH + 8}px`);
    if (heart >= 0) {
      this.heartToastStale = false;
      setStyle(this.el, '--hearttoast', `${Math.round(heart - hudTop + 8)}px`);
    }
  }

  /** the element the coach has brought to the middle (#115), and the window and element size it was placed for */
  private spot: HTMLElement | null = null;
  private spotView = '';
  /** the spotlit element's own transform at home */
  private spotBase = '';

  private clearSpot(): void {
    if (!this.spot) return;
    this.spot.classList.remove('coach-spot');
    this.spot.style.transform = '';
    this.spot = null;
    this.spotBase = '';
    this.spotNow = '';
  }

  /** Move the spotlit element from its home spot to the middle of the screen, enlarged. */
  private placeSpot(remeasure: boolean): void {
    const e = this.spot!;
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
    const top = this.coach.getBoundingClientRect().bottom + 12;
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
    return `${innerWidth}x${innerHeight}:${this.spot?.offsetWidth}x${this.spot?.offsetHeight}`;
  }

  /** Tutorial coach: the current step's instruction and progress (#17). */
  private updateCoach(g: GameView, mobile: boolean): void {
    const m = g.coached;
    // The live status line changes on its own; everything else only when the step does.
    const ctx = this.coachCtx;
    ctx.w = g.world;
    ctx.human = g.human;
    ctx.log = g.session.log;
    const status = m?.current?.status?.(m.ctx(ctx)) ?? '';
    // Your part done, the step waits on the world (#115): say so instead of asking again.
    const wait = m ? g.waitHint : null;
    const waiting = !!wait;
    setStyle(this.coachNext, 'display', m?.current?.next ? '' : 'none');
    setStyle(this.coachHold, 'display', g.readLeft > 0 ? '' : 'none');
    setStyle(this.coachHoldBar, 'width', `${Math.round(g.readLeft * 100)}%`);
    setHtml(this.coachStatus, status);
    setStyle(this.coachStatus, 'display', status ? '' : 'none');
    const shown = wait ? (mobile ? wait.mobile : wait.desktop) : '';
    const key = m ? `${m.index}:${m.step}:${mobile}:${shown}` : '';
    // A resize, a turned phone, or the element changing size (buttons shown or hidden) moves its
    // home: centre it again. The size is the last measure's (#312), so this reads nothing.
    if (this.spot && this.spotNow && this.spotNow !== this.spotView) this.placeSpot(true);
    if (key === this.coachKey) return;
    this.coachKey = key;
    this.coach.classList.toggle('on', !!m);
    if (!m) {
      this.el.querySelectorAll('.coach-pulse').forEach((e) => e.classList.remove('coach-pulse'));
      // A mission skipped mid-spotlight sends the element home too.
      this.clearSpot();
      return;
    }
    this.tip.style.display = 'none';
    const step = m.current;
    const guide = m === g.briefing;
    // A battle briefing (#218) names the battle; its Skip just ends the briefing.
    this.coachTitle.textContent = guide ? `Battle briefing · ${m.mission.title}` : `Mission ${m.index + 1} of ${MISSIONS.length} · ${m.mission.title}`;
    const skip = this.coachSkip;
    skip.textContent = guide ? 'Skip briefing' : 'Skip mission';
    // The graduation match can't be skipped (#147).
    skip.style.display = m.mission.real ? 'none' : '';
    const text = wait ?? step?.text;
    this.coachText.innerHTML = text ? (mobile ? text.mobile : text.desktop) : 'Mission complete!';
    this.coach.classList.toggle('waiting', waiting);
    this.coachPips.innerHTML = m.mission.steps.map((_, i) => `<i class="${i < m.step ? 'done' : i === m.step ? 'now' : ''}"></i>`).join('');
    this.el.querySelectorAll('.coach-pulse').forEach((e) => e.classList.remove('coach-pulse'));
    if (step?.pulse) this.el.querySelector(step.pulse)?.classList.add('coach-pulse');
    // A spotlit element (#115) glides to the middle, enlarged; clearing it glides it home.
    // Consecutive steps on the same element (a tour of the bottom bar) keep it where it is.
    const next = step?.spotlight ? this.el.querySelector<HTMLElement>(step.spotlight) : null;
    if (next !== this.spot) {
      this.clearSpot();
      this.spot = next;
      if (next) {
        next.classList.add('coach-spot');
        this.placeSpot(false);
      }
    }
    this.coach.classList.remove('pop');
    void this.coach.offsetWidth;
    this.coach.classList.add('pop');
  }

  /**
   * Holding the line (#67): the waves walk along a timeline toward its left
   * edge, arriving when they reach it; the clock, and a countdown if the
   * capital has fallen. Every frame, so the icons glide.
   */
  private updateSiege(g: GameView): void {
    const w = g.world;
    const sg = w.siege;
    setStyle(this.siege, 'display', sg ? 'block' : 'none');
    this.el.classList.toggle('has-siege', !!sg);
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
      list.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.addEventListener('click', () => this.game?.pickBoon(Number(b.dataset.k))));
    }
    setText(this.boonHead, `${Math.ceil((offer.until - w.tick) / TICK_HZ)}s, then the first is yours`);
  }

  /** Show a campaign warlord (#66): its name and trait, in its colour, for the whole battle. */
  setWarlord(w: { faction: number; name: string; trait: string; text: string; citadel?: boolean } | null): void {
    this.warlord = w ? w.faction : -1;
    // Toasts drop below the chip so they don't cover it.
    this.el.classList.toggle('has-lord', !!w);
    this.warlordChip.style.display = w ? 'block' : 'none';
    if (!w) return;
    this.warlordChip.style.setProperty('--c', hex(w.faction));
    this.warlordChip.innerHTML = `<b>♛ ${w.name}</b><small>${w.trait}: ${w.text}</small>${
      w.citadel ? '<div class="citadel-goal">Take the citadel to win<span><i></i></span></div>' : ''
    }`;
    this.citadelBar = this.warlordChip.querySelector<HTMLElement>('.citadel-goal i');
  }

  /**
   * Every frame, not at the 10 Hz of the rest: a power you just used shows
   * as pending at once, until it lands (#161).
   */
  syncPending(g: GameView): void {
    if (!g.session.net) return;
    for (const k of ['surge', 'nova', 'fortify', 'barrage', 'blink', 'lockdown', 'upgrade'] as const) this.btn[k].classList.toggle('pending', g.pending.has(k));
  }

  /**
   * You are here (#235): YOU on your home nest for the first seconds (by its
   * edge arrow while it's off screen). Every frame, after the camera moves,
   * so it keeps up with the map.
   */
  placeYou(g: GameView): void {
    // GO, as the opening ends (#235): not for a match joined after it
    const w = g.world;
    const go = w.opening > 0 && w.tick >= w.opening && w.tick < w.opening + GO_TICKS;
    if (go !== this.goBanner.classList.contains('on')) {
      this.goBanner.style.setProperty('--c', hex(g.human >= 0 ? g.human : 6));
      this.goBanner.classList.toggle('on', go);
    }
    const you = g.youAt;
    const t = this.youTag;
    t.classList.toggle('on', !!you);
    if (!you) return;
    const c = hex(g.human);
    if (t.style.getPropertyValue('--c') !== c) t.style.setProperty('--c', c);
    t.classList.toggle('below', you.place === 'below');
    t.classList.toggle('edge', you.place === 'edge');
    const shift = you.place === 'above' ? '-50%, -100%' : you.place === 'below' ? '-50%, 0' : '-50%, -50%';
    setStyle(t, 'transform', `translate(${you.tx}px, ${you.ty}px) translate(${shift})`);
    setStyle(t, 'opacity', String(you.level));
  }

  /**
   * Domination's key nests (#232), from the start: a pip for each in its
   * holder's color (gold while nobody holds it), and what your side is doing
   * about them. Next to the pips, a slim score bar per side (#239): its share
   * of the target, a small pip per key nest it scores on now, and the
   * leader's time to win at its rate. That replaces the nest share (it doesn't
   * win here); the big countdown panel comes back only in the last
   * `KEYS.banner` of a side's run (#254), and its bar flashes.
   */
  private updateKeys(g: GameView): void {
    const w = g.world;
    const on = w.keys.length > 0;
    this.keyStrip.hidden = !on;
    this.el.classList.toggle('has-keys', on);
    if (!on) return;
    const clock = (t: number) => formatSecs(Math.ceil(t / TICK_HZ));
    const target = keyTarget(w);
    const title = `Key nests, marked in gold on the map. Only the side holding the most of them uncontested scores; a tie at the top scores nothing. Holding all ${w.keys.length} wins in ${clock(target / w.keys.length)}, holding one alone in ${clock(target)}. The bars show each side's score; the first to fill its bar wins.`;
    setTitle(this.keyStrip, title);
    const myTeam = g.human >= 0 ? w.teamOf[g.human] : -1;
    const sealed = w.keySealUntil > w.tick;
    let fought = 0, sig = sealed ? 's' : '';
    const pips: string[] = [];
    for (const k of w.keys) {
      const n = w.nests[k];
      const team = keyTeam(w, k);
      const ours = team >= 0 && team === myTeam;
      const scores = keyScoring(w, k);
      if (ours && n.contested) fought++;
      // contested: rivals at it (held or not); taking: held, its control still filling
      const cls = [ours ? 'mine' : '', team >= 0 ? 'held' : '', n.contested ? 'contested' : team >= 0 && !scores ? 'taking' : ''].filter(Boolean).join(' ');
      sig += `${team >= 0 ? n.owner : '-'}${cls}|`;
      pips.push(`<i class="${cls}" style="--c:${team >= 0 ? hex(n.owner) : '#f2c45c'}"></i>`);
    }
    if (sig !== this.keySig) {
      this.keySig = sig;
      this.ksPips.innerHTML = pips.join('');
    }
    this.keyStrip.classList.toggle('sealed', sealed);

    // A bar per side, yours first (the team strip's order), in its color: yours, or its first member still in.
    const sides = this.layout.groups.map((t) => {
      const face = t.mine && g.human >= 0 ? g.human : (t.members.find((f) => !w.factions[f].eliminated) ?? t.members[0]);
      const out = t.members.every((f) => w.factions[f].eliminated);
      const score = w.keyScore[t.team];
      const rate = out ? 0 : keyRate(w, t.team);
      const held = out ? 0 : keyHeld(w, t.team);
      return { t, face, out, score, rate, held, eta: out ? Infinity : keyEta(w, t.team) };
    });
    // Holding key nests but not strictly the most scores nothing (#255): the titles and the strip say why.
    const topHeld = Math.max(0, ...sides.map((s) => s.held));
    const bsig = sides.map((s) => `${s.t.team}:${s.face}:${s.t.mine ? 1 : 0}`).join('|');
    if (bsig !== this.barSig) {
      this.barSig = bsig;
      this.ksBars.innerHTML = sides
        .map(
          (s) =>
            `<div class="kb${s.t.mine ? ' mine' : ''}" style="--c:${hex(s.face)}"><span class="kb-name">${teamName(w, g.human, s.face, this.layout).name}</span><span class="kb-track"><i></i></span><span class="kb-pct"></span><span class="kb-rate"></span></div>`,
        )
        .join('');
    }
    setStyle(this.ksBars, '--nk', String(w.keys.length));
    // More than four sides: thinner bars, so the top bar stays as slim as Conquest's on a phone.
    this.ksBars.classList.toggle('many', sides.length > 4);
    // The leader (#250): the side still in that wins soonest at its rate; while nobody scores, the top score.
    // Past the threat line it is the side the sim marks (its domStart toast), by the same rule.
    const lead = soonestKeyWin(sides.filter((s) => !s.out));
    const threat = lead && lead.score >= KEYS.threat * target ? lead.t.team : -1;
    const now = performance.now();
    // Flash a side's bar as it passes the threat line (the domStart toast says it).
    if (threat >= 0 && threat !== this.threatTeam) this.flashUntil.set(threat, now + 3000);
    this.threatTeam = threat;
    // Close to winning: the big banner's window (#254); eta is Infinity while a side doesn't score.
    const near = (s: (typeof sides)[number]) => s.eta <= KEYS.banner;
    sides.forEach((s, k) => {
      const row = this.ksBars.children[k] as HTMLElement;
      const fill = (row.children[1] as HTMLElement).children[0] as HTMLElement;
      const pct = Math.min(100, (100 * s.score) / target);
      setStyle(fill, 'width', `${pct}%`);
      setText(row.children[2] as HTMLElement, `${Math.floor(pct)}%`);
      const rate = row.children[3] as HTMLElement;
      if (rate.childElementCount !== s.rate) rate.innerHTML = '<b></b>'.repeat(s.rate);
      row.classList.toggle('out', s.out);
      row.classList.toggle('lead', s === lead);
      row.classList.toggle('scoring', s.rate > 0);
      row.classList.toggle('alarm', near(s) || (this.flashUntil.get(s.t.team) ?? 0) > now);
      const who = teamName(w, g.human, s.face, this.layout);
      setTitle(row, `${who.name}: ${Math.floor((100 * s.score) / target)}% of the way to a key-nest win${s.rate > 0 ? `, on ${s.rate} key nest${s.rate > 1 ? 's' : ''} now: wins in ${clock(s.eta)}` : s.held > 0 ? `; holds ${s.held} key nest${s.held > 1 ? 's' : ''}, ${s.held === topHeld ? 'tied for the most' : 'not the most'}, so it isn't scoring` : ''}`);
    });
    // The leader's time to win at its rate, in its color.
    const eta = lead && lead.rate > 0 ? clock(lead.eta) : '';
    setText(this.ksEta, eta);
    if (lead) setStyle(this.ksEta, '--c', hex(lead.face));
    setTitle(this.ksEta, lead && eta ? `${teamName(w, g.human, lead.face, this.layout).name} would win in ${eta} at this rate` : '');

    const mineRate = myTeam >= 0 ? keyRate(w, myTeam) : 0;
    const mineHeld = myTeam >= 0 ? keyHeld(w, myTeam) : 0;
    // A side about to win: the big banner says it (#254).
    const text = sealed
      ? `Key nests open in ${clock(w.keySealUntil - w.tick)}`
      : g.human < 0
          ? 'Key nests'
          : mineRate > 0
            ? `Key nests: you score on ${mineRate} of ${w.keys.length}`
            : mineHeld > 0
              ? mineHeld === topHeld
                ? 'Key nests: tied, take another to score'
                : 'Key nests: a rival holds more, take theirs'
              : fought > 0
                ? 'Key nests: contested, clear them to score'
                : w.keys.some((k) => keyTeam(w, k) === myTeam)
                  ? 'Key nests: securing yours'
                  : 'Key nests: take one to score';
    setText(this.ksText, text);
  }

  update(g: GameView, dt: number): void {
    this.game = g;
    this.updateSiege(g);
    this.tipTimer += dt;
    if (this.tipTimer > 9) {
      this.tipTimer = 0;
      this.tipIdx++;
      this.showTip();
    }
    this.acc += dt;
    if (this.acc < 0.1) return;
    this.acc = 0;

    const w = g.world;
    const mobile = isMobile();
    // the match's time starts at GO (#235)
    setText(this.clock, formatTime(Math.max(0, w.tick - w.opening)));
    // Out and watching (#183): nothing to command, so no bar of orders
    if (this.bottom.hidden !== g.spectating) {
      this.bottom.hidden = g.spectating;
      this.counters.hidden = g.spectating;
    }
    this.updateCoach(g, mobile);
    this.aimHint.classList.toggle('on', !!g.aim);
    if (g.aim) {
      const name = `${g.aim[0].toUpperCase()}${g.aim.slice(1)}`;
      setText(this.aimHint.firstElementChild as HTMLElement, mobile ? `Tap where to cast ${name}` : `Click where to cast ${name}${g.aim === 'blink' ? ' · G again: at the cursor' : ''}`);
    }

    // Teams (#74): a banner at the start of a team match, and the strip grouped by team.
    if (this.teamsGame !== g) {
      this.teamsGame = g;
      this.layout = teamLayout(w, g.human);
      this.groupOf = new Map(this.layout.groups.flatMap((t) => t.members.map((f) => [f, t] as const)));
      this.chipKey = '';
      this.popTick = 0;
      this.teamPop.classList.remove('on');
      this.teamBanner.innerHTML = this.layout.team ? `<div>${teamsLine(w, g.human)}</div>` : '';
      this.teamBanner.classList.toggle('on', this.layout.team);
    }
    const layout = this.layout;
    if (w.tick > 6 * TICK_HZ) this.teamBanner.classList.remove('on');
    // Refresh the open list twice a second (by ticks elapsed, so a frame that steps several can't skip it).
    if (this.teamPop.classList.contains('on') && w.tick - this.popTick >= 15) {
      this.popTick = w.tick;
      setHtml(this.teamPop, teamsList(w, g.human));
    }

    // Strength bar + chips.
    const active = w.factions.filter((f) => f.active && f.id !== NEUTRAL);
    const total = active.reduce((s, f) => s + w.unitCount[f.id], 0) || 1;
    const nestsOf = (f: number) => w.nests.filter((n) => n.owner === f).length;
    const order = layout.team ? layout.groups.flatMap((t) => t.members) : active.map((f) => f.id);
    const key = `${layout.team ? 't' : ''}${order.join(',')}`;
    if (key !== this.chipKey) {
      this.chipKey = key;
      this.bar.innerHTML = order.map((f) => `<i style="background:${hex(f)}"></i>`).join('');
      const chip = (f: number) =>
        `<span class="chip${f === g.human ? ' me' : ''}${sideOf(w, g.human, f) === 'ally' ? ' ally' : ''}" style="--c:${hex(f)}"><b></b><em></em></span>`;
      this.chips.innerHTML = layout.team
        ? layout.groups.map((t) => `<span class="team${t.mine ? ' mine' : ''}"><small>${t.mine ? `${t.letter} · you` : t.letter}</small>${t.members.map(chip).join('')}</span>`).join('')
        : order.map(chip).join('');
      this.chipEls = [...this.chips.querySelectorAll<HTMLElement>('.chip')];
    }
    order.forEach((id, k) => {
      const f = w.factions[id];
      const seg = this.bar.children[k] as HTMLElement;
      setStyle(seg, 'flex-grow', String(w.unitCount[f.id] / total + 0.0001));
      const chip = this.chipEls[k];
      chip.classList.toggle('dead', f.eliminated);
      chip.classList.toggle('lit', f.id === g.human && !!g.youAt);
      if (f.id === g.human) {
        // Your own chip shows supply: army / cap, red while production is blocked.
        const sp = g.supply();
        setText(chip.children[0] as HTMLElement, `${sp.units}/${sp.cap}`);
        chip.classList.toggle('blocked', sp.blocked);
      } else setText(chip.children[0] as HTMLElement, String(w.unitCount[f.id]));
      setText(chip.children[1] as HTMLElement, `⬡${nestsOf(f.id)}`);
      const side = layout.team ? this.groupOf.get(f.id) : undefined;
      setTitle(
        chip,
        f.id === g.human
          ? `${this.names(f.id)} (you). Army / supply cap: nests stop producing at the cap. Take or upgrade nests to raise it.`
          : side
            ? `${this.names(f.id)}: ${side.mine ? 'your ally' : 'enemy'} (team ${side.letter}). Tap the strip for every team.`
            : this.names(f.id),
      );
    });

    // Nest share: one segment per faction, unheld nests left empty.
    if (this.nestShare.children.length !== active.length) {
      this.nestShare.innerHTML = active.map((f) => `<i style="background:${hex(f.id)}"></i>`).join('');
    }
    // Your team's line (#213: in a team match each team has its own).
    const domShare = w.domShareOf(g.human >= 0 ? w.teamOf[g.human] : -1);
    setStyle(this.domMark, 'left', `${domShare * 100}%`);
    // No domination win in this match (a share past 1, #146), or key nests win it instead (#232): no marker.
    setStyle(this.domMark, 'display', domShare > 1 || w.keys.length ? 'none' : '');
    active.forEach((f, k) => {
      setStyle(this.nestShare.children[k] as HTMLElement, 'width', `${(100 * nestsOf(f.id)) / Math.max(1, w.nests.length)}%`);
    });

    this.updateKeys(g);

    // The Bloom's heart (campaign finale): its health, and what wards it.
    const hs = heartSlot(w);
    setStyle(this.heartBar, 'display', hs >= 0 ? 'block' : 'none');
    if (hs >= 0 && !this.el.classList.contains('has-heart')) this.heartToastStale = true;
    this.el.classList.toggle('has-heart', hs >= 0);
    if (this.warlord >= 0) {
      this.warlordChip.classList.toggle('below', hs >= 0);
      this.warlordChip.classList.toggle('down', !!w.factions[this.warlord]?.eliminated);
      // Your hold on the citadel, while you're taking it.
      const bar = this.citadelBar;
      if (bar && w.citadel >= 0) {
        const c = w.nests[w.citadel];
        // Two halves: wearing its control down, then building yours.
        const k = c.owner === g.human ? 1 : c.owner < 0 ? (c.controller === g.human ? 0.5 + 0.5 * c.control : 0.5) : 0.5 * (1 - c.control);
        setStyle(bar, 'width', `${Math.round(100 * Math.max(0, Math.min(1, k)))}%`);
      }
    }
    setStyle(this.nestShare.parentElement!, 'visibility', hs >= 0 ? 'hidden' : '');
    if (hs >= 0) {
      const h = w.heart!;
      const ward = standingNests(w);
      setStyle(this.heartBar.children[1].children[0] as HTMLElement, 'width', `${(100 * w.hp[hs]) / h.maxHp}%`);
      const text = ward > 0 ? `Shielded by ${ward} Bloom nest${ward > 1 ? 's' : ''}: take ${ward > 1 ? 'them all' : 'it'} to hurt it` : 'Unshielded: strike now';
      const el = this.heartBar.children[2] as HTMLElement;
      if (el.textContent !== text) {
        el.textContent = text;
        this.heartToastStale = true;
      }
      this.heartBar.classList.toggle('open', ward === 0);
      // Toasts go under the heart bar so they don't hide its ward line (#267): measure() places them,
      // only when the bar can have moved (shown, new text, a resize).
    }

    // Domination: a big countdown nobody can miss, with what to do about it.
    // Key nests (#239) show their score bars in the top bar; the panel only in a side's last stretch (#254).
    const ds = dominationStatus(w);
    const banner = dominationBanner(ds);
    setStyle(this.dom, 'display', banner ? 'block' : 'none');
    this.el.classList.toggle('dom-on', banner);
    // Under the key strip, and toasts under it: measure() places them.
    if (ds && banner) {
      const mine = ds.team === w.teamOf[g.human];
      const secs = Math.ceil(ds.left / TICK_HZ);
      const col = hex(ds.face);
      setStyle(this.dom, '--c', col);
      this.dom.classList.toggle('urgent', secs <= 10);
      this.dom.classList.toggle('mine', mine);
      setText(this.dom.children[0] as HTMLElement, formatSecs(secs));
      // In a team match, name the team (#74): "Your team", "Magenta + Lime".
      const who = teamName(w, g.human, ds.face, layout);
      setHtml(this.dom.children[1] as HTMLElement, ds.keys
        ? // Phones get the short line (#254): the banner shouldn't cover the fight it's about.
          `<b>${who.name} ${verb(who, 'is', 'are')} about to win</b><span class="dom-more"> · ${mine ? 'hold your key nests' : 'take or contest their key nests'} (${ds.held} of ${ds.need})</span><span class="dom-less"> · ${mine ? 'hold them' : 'take their key nests'}</span>`
        : mine
          ? `<b>${who.name} ${verb(who, 'is', 'are')} dominating</b> · hold ${ds.need} of ${w.nests.length} nests`
          : `<b>${who.name} ${verb(who, 'is', 'are')} dominating</b> · take back ${ds.toBreak} nest${ds.toBreak > 1 ? 's' : ''} to stop it`);
      setStyle((this.dom.children[2] as HTMLElement).children[0] as HTMLElement, 'width', `${100 * ds.frac}%`);
    }

    // Networked (#161): how long orders take, amber and red as in the pause menu's table (#198)
    if (g.session.net) {
      const ms = Math.round(g.session.expectedDelayMs());
      this.ping.hidden = false;
      setText(this.ping, `${ms} ms`);
      this.ping.classList.toggle('warn', ms >= DELAY_WARN_MS && ms < DELAY_BAD_MS);
      this.ping.classList.toggle('bad', ms >= DELAY_BAD_MS);
    }

    // Energy and buttons. Energy that orders on their way will spend (#161) already shows as spent.
    const me = w.factions[g.human];
    const e = me ? Math.max(0, me.energy - g.pending.cost()) : 0;
    setStyle(this.energyFill, 'width', `${e}%`);
    let crystals = 0;
    for (const c of w.crystals) if (c.holder === g.human) crystals++;
    setText(this.energyText, `Energy ${Math.floor(e)}${crystals ? `  ◆ crystal${crystals > 1 ? ` ×${crystals}` : ''}` : ''}`);
    const nUnits = g.selection.units.size;
    const surge = me ? surgeCost(w, g.human) : POWER.surgeCost;
    // Feral (#60) has no powers; Blood price (#60) pays for them in units, not energy. Either way, no energy bar.
    const feral = !!me?.mods.noPowers, blood = !!me?.mods.bloodPrice;
    setStyle(this.energyEl, 'display', feral || blood ? 'none' : '');
    const army = w.unitCount[g.human] ?? 0;
    /** Can we pay `cost` from a group of `n` (0: any of the army), keeping `keep`? */
    const afford = (cost: number, n: number, keep = 1) => (blood ? (n || army) - bloodCost(cost) >= keep : e >= cost);
    const price = (b: HTMLElement, cost: number) => setText(this.costOf(b), blood ? `−${bloodCost(cost)}●` : `${Math.round(cost)}`);
    setDisabled(this.btn.surge, !afford(surge, nUnits) || nUnits === 0);
    price(this.btn.surge, surge);
    price(this.btn.nova, POWER.novaCost);
    setDisabled(this.btn.nearest, nUnits === 0);
    setDisabled(this.btn.nova, !afford(POWER.novaCost, nUnits, 4) || nUnits < 4);
    this.btn.surge.classList.toggle('ready', afford(surge, nUnits || army));
    // Nest powers only show while you hold the matching nest type.
    const nestPowers: [NestPower, number, boolean, boolean][] = [
      ['fortify', POWER.fortifyCost, nUnits > 0, true],
      ['barrage', POWER.barrageCost, true, false],
      ['blink', POWER.blinkCost, nUnits > 0, true],
      ['lockdown', POWER.lockdownCost, true, false],
    ];
    for (const [p, cost, ok, group] of nestPowers) {
      const b = this.btn[p];
      const owned = g.canUse(p) && !g.locked.has(p);
      setStyle(b, 'display', owned ? '' : 'none');
      const can = afford(cost, group ? nUnits : 0);
      setDisabled(b, !can || !ok);
      b.classList.toggle('ready', group ? afford(cost, nUnits || army) : can);
      b.classList.toggle('aiming', g.aim === p);
      price(b, cost);
    }
    // Siphon (#60): Lockdown rests between locks, the seconds left on the button.
    const rest = siphonWait(w, g.human);
    if (rest > 0) {
      setDisabled(this.btn.lockdown, true);
      this.btn.lockdown.classList.remove('ready');
      setText(this.costOf(this.btn.lockdown), `${Math.ceil(rest / TICK_HZ)}s`);
    }
    this.btn.nova.classList.toggle('ready', afford(POWER.novaCost, nUnits || army, 4));
    const up = g.upgradeInfo();
    setStyle(this.btn.upgrade, 'display', up && !g.locked.has('upgrade') ? '' : 'none');
    setStyle(this.btn.surge, 'display', g.locked.has('surge') || feral ? 'none' : '');
    setStyle(this.btn.nova, 'display', g.locked.has('nova') || feral ? 'none' : '');
    if (up) {
      setText(this.costOf(this.btn.upgrade), `${Math.max(0, up.cost)} dots`);
      setText(this.upgradeLabel, up.repair ? 'Repair' : 'Upgrade');
    }
    // Mobile keeps ✕ in its grid slot (disabled) so the buttons don't shuffle.
    setStyle(this.btn.clear, 'visibility', mobile || !g.selection.empty ? 'visible' : 'hidden');
    setDisabled(this.btn.clear, g.selection.empty);

    const nNests = g.selection.nests.size;
    const parts: string[] = [];
    if (nUnits) parts.push(`<b>${nUnits}</b> dots`);
    if (nNests) parts.push(`<b>${nNests}</b> nest${nNests > 1 ? 's' : ''}`);
    setHtml(
      this.sel,
      parts.length ? parts.join(' · ') + `<small>${nUnits ? 'right-click to send' : 'right-click to set rally'}</small>` : '<small>Drag to select your dots</small>',
    );

    this.updateCounters(g);

    // Type chips for the current selection.
    const mix = g.selectionMix();
    const kinds = mix.filter((c) => c > 0).length;
    this.kindChips.forEach((b, k) => {
      setStyle(b, 'display', mix[k] > 0 ? '' : 'none');
      b.classList.toggle('solo', kinds === 1);
      setText(this.kindCounts[k], String(mix[k]));
    });

    this.updateNestCard(g, mobile, nUnits);
    // Last, after every content write: one layout for all the reads (#312).
    this.measure();
  }

  /** Hover card for nests. */
  private updateNestCard(g: GameView, mobile: boolean, nUnits: number): void {
    const w = g.world;
    const layout = this.layout;

    // Touch has no hover, so mobile shows a compact card
    // for the selected nest, only while no dots are selected with it.
    let hn = w.nests[g.hoverNest];
    if (!hn && mobile && nUnits === 0) for (const id of g.selection.nests) hn = hn ?? w.nests[id];
    // A spectator taps to see whose things are whose (#183).
    const ins = g.spectating ? g.inspect : null;
    if (!hn && ins && 'nest' in ins) hn = w.nests[ins.nest];
    if (!hn && ins && 'owner' in ins) {
      setHtml(this.nestCard, `<b style="color:${hex(ins.owner)}">${esc(this.names(ins.owner))}</b><br><small>${ins.count} dots here · ${w.unitCount[ins.owner]} in all · ⬡${w.nests.filter((n) => n.owner === ins.owner).length}</small>`);
      setStyle(this.nestCard, 'display', 'block');
      return;
    }
    if (hn && mobile) {
      const next = hn.owner === g.human && hn.level < MAX_LEVEL ? `<br><small>Upgrade: ${UPGRADE_COST[hn.level]} dots → ${LEVEL_PERKS[hn.level + 1]}</small>` : '';
      const s = layout.team ? sideOf(w, g.human, hn.owner) : null;
      const side = s === 'ally' ? ` · ${ALLY_MARK} Ally` : s === 'enemy' ? ' · Enemy' : '';
      setHtml(this.nestCard, `<b style="color:${hn.owner >= 0 ? hex(hn.owner) : '#8a90a6'}">${hn.capital ? 'Capital ' : ''}${NEST_NAMES[hn.type]}</b> Lv${hn.level}/${MAX_LEVEL}${side}${next}`);
      setStyle(this.nestCard, 'display', 'block');
    } else if (hn) {
      const s = sideOf(w, g.human, hn.owner);
      const owner =
        hn.owner < 0
          ? 'Unclaimed'
          : s === null
            ? 'Neutral'
            : s === 'you'
              ? 'Yours'
              : !layout.team
                ? this.names(hn.owner)
                : s === 'ally'
                  ? `${ALLY_MARK} Ally: ${this.names(hn.owner)}`
                  : `Enemy: ${this.names(hn.owner)}`;
      const next = hn.level < MAX_LEVEL ? `<br>Next: <b>Lv${hn.level + 1}</b> for ${UPGRADE_COST[hn.level]} dots (U): ${LEVEL_PERKS[hn.level + 1]}` : '';
      const has = hn.level > 1 ? `<br>Lv${hn.level}: ${LEVEL_PERKS.slice(2, hn.level + 1).join('; ')}` : '';
      setHtml(this.nestCard, `<b style="color:${hn.owner >= 0 ? hex(hn.owner) : '#8a90a6'}">${hn.capital ? 'Capital ' : ''}${NEST_NAMES[hn.type]}</b> Lv${hn.level}/${MAX_LEVEL} — ${owner}<br><small>${NEST_BLURB[hn.type]}${hn.capital ? ' Has a built-in turret and armors its defenders.' : ''}${has}${hn.owner === g.human ? next : ''}</small>`);
      setStyle(this.nestCard, 'display', 'block');
    } else {
      setStyle(this.nestCard, 'display', 'none');
    }
  }

  /** Light up the counter wheel for the selection or a hovered enemy group. */
  private updateCounters(g: GameView): void {
    const mix = g.focusMix(18 / Math.max(0.01, g.zoomForPick));
    const total = mix ? mix.counts.reduce((a, b) => a + b, 0) : 0;
    const on = new Set<number>();
    if (mix && total > 0) mix.counts.forEach((c, k) => c / total >= 0.2 && on.add(k));
    this.counters.classList.toggle('active', on.size > 0);
    this.counters.classList.toggle('enemy', !!mix?.enemy);
    for (const n of this.wheelNodes) n.classList.toggle('on', on.has(Number(n.dataset.k)));
    this.wheelArrows.forEach((a) => {
      const from = Number(a.dataset.from), to = Number(a.dataset.to);
      a.classList.toggle('good', on.has(from));
      a.classList.toggle('bad', on.has(to) && !on.has(from));
    });
    if (!mix || on.size === 0) {
      setText(this.counterCap, 'Spear › Shield › Swarm');
      return;
    }
    // Caption for the dominant kind.
    let k = 0;
    mix.counts.forEach((c, i) => c > mix.counts[k] && (k = i));
    setText(this.counterCap, (mix.enemy ? ENEMY_TIPS : OWN_TIPS)[k]);
  }

  destroy(): void {
    this.toastTimers.clear();
    window.removeEventListener(LAYOUT_EVENT, this.onLayout);
    this.el.remove();
  }
}
