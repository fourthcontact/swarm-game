import type { StartPicker } from './startPick';
import { hex, type GameView } from '../../game/view';
import { inArmy, type World } from '../../sim/world';
import { heartSlot, standingNests } from '../../sim/modes/heart';
import { ATTUNE, type GroupPower, type NestPower, UNIT_STATS, NEUTRAL, POWER, TICK_HZ, bloodCost, oneDotCost, orderCost, siphonWait, slotsCost, surgeCost, surgeOrderCost } from '../../sim/index';
import { readKey, writeKey } from '../../common/storage';
import { setDisabled, setHtml, setStyle, setText, setTitle } from '../common/patch';
import type { AttuneStrip } from './attune';
import type { WallButton } from './wallButton';
import type { ConvertUi } from './convert';
import type { ConcedeCard } from './concede';
import { formatTime } from '../common/format';
import { speedMark } from '../../game/speed';
import { isMobile, LAYOUT_EVENT } from '../common/mobile';
import { timers } from '../common/timers';
import { DominationPanel, KeyStrip } from './banner';
import { KIND_ICON, SelectionCards } from './cards';
import { Coach } from './coach';
import { SiegePanel } from './siege';
import { PingLayer } from './pings';
import type { AlertLayer, Box } from './alerts';
import { MateTags, OwnerTag } from './mates';
import { syncWarp, warpHint } from './warp';
import { WARP } from '../../sim/constants';
import { nameOf, paletteVersion } from '../../render/palette';
import { sidesSwitch } from './sides';
import { sideOf, teamLayout, teamsLine, teamsList, type TeamGroup, type TeamLayout } from './teams';

/** `disabled` only when it changes (#312): setting it to the same value still touches the attribute. */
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

/** An order delay this long shows amber, and this long red (#161; raised in #198): the HUD's and the pause menu's. */
export const DELAY_WARN_MS = 200;
export const DELAY_BAD_MS = 350;

type HudAction =
  | 'all' | 'surge' | 'nova' | 'upgrade' | 'clear' | 'nearest' | 'home' | 'pause' | 'mute'
  | 'fortify' | 'barrage' | 'blink' | 'lockdown' | 'warp' | 'skip' | 'go' | 'next';

/** How long GO shows (#235), ticks. */
const GO_TICKS = Math.round(1.2 * TICK_HZ);

/**
 * DOM heads-up display. Refreshed ~10x/s so it never costs layout every frame.
 * Its parts (#336): siege.ts (Hold the line), coach.ts (the tutorial coach),
 * cards.ts (selection and nest cards, the counter wheel), banner.ts (key nests
 * and domination).
 */
export class Hud {
  readonly el: HTMLDivElement;
  private bar: HTMLDivElement;
  private chips: HTMLDivElement;
  /** chips in the order shown (by team in a team match, #74), and what that order was built from */
  private chipEls: HTMLElement[] = [];
  /** the faction behind each chip, in chipEls' order */
  private chipOrder: number[] = [];
  /** the spectator's bar (#406, ui/hud/spectate.ts), set by the room's UI while you watch: it takes the bottom bar's place */
  watchBar: HTMLElement | null = null;
  private chipKey = '';
  /** the palette the nest share and the start banner were drawn in (#410) */
  private shareVersion = -1;
  private bannerVersion = -1;
  /** the start banner and the strip's popover (#74), and the match they were made for */
  private teamBanner: HTMLDivElement;
  /** "you are here" on your home nest at the start (#235) */
  private youTag: HTMLDivElement;
  /** your team's flags over the map (#402) */
  private readonly pings: PingLayer;
  /** attack alerts' markers (#523): a lazy chunk, loaded with the first alert */
  private alertMarks: AlertLayer | null = null;
  private alertsLoading = false;
  /** the HUD cards edge markers keep off, kept for a layer that loads later */
  private avoid: Box[] = [];
  /** the opening's end (#235): everyone can move */
  private goBanner: HTMLDivElement;
  private teamPop: HTMLDivElement;
  /** the list inside it, refreshed twice a second; the side colours switch under it stays put, so a tap can't land mid-refresh */
  private teamPopList: HTMLDivElement;
  private sidesBtn: HTMLButtonElement;
  private teamsGame: GameView | null = null;
  /** the match's teams, fixed at its start, and each faction's group (#74) */
  private layout: TeamLayout = { team: false, groups: [] };
  private groupOf = new Map<number, TeamGroup>();
  /** the tick the popover last refreshed */
  private popTick = 0;
  /** teammates' name tags at the start (#410) */
  private readonly mateTags: MateTags;
  /** Choose your start (#514) */
  /** Choose your start (#514): loaded the first time a match offers a pick, so it stays out of the main chunk */
  private startPicker: StartPicker | null = null;
  private startPickerLoading = false;
  private readonly ownerTag: OwnerTag;
  private clock: HTMLSpanElement;
  private speedMark: HTMLSpanElement;
  /** networked: how long orders take (#161) */
  private ping: HTMLSpanElement;
  private energyFill: HTMLDivElement;
  private energyText: HTMLSpanElement;
  private btn: Record<string, HTMLButtonElement> = {};
  private toasts: HTMLDivElement;
  /** a line that stays up (#183): you're out, rejoining, a bot is playing for you… */
  private bannerEl: HTMLDivElement;
  private bannerKey = '';
  /** a faction's name as players know it: their character's in a room, else the colour's */
  /** a player's name in a room, else the match's name for them: a colour, or a side with side colours on (#410) */
  names: (faction: number) => string = nameOf;
  private heartBar: HTMLDivElement;
  /** the heart bar's bottom needs measuring again for the toasts under it (#267) */
  private heartToastStale = true;
  private warlordChip: HTMLDivElement;
  private readonly siege: SiegePanel;
  /** the warlord in this battle (#66), whose chip greys out once it's eliminated */
  private warlord = -1;
  private nestShare: HTMLDivElement;
  private domMark: HTMLElement;
  private readonly keys: KeyStrip;
  private readonly domination: DominationPanel;
  private readonly cards: SelectionCards;
  /** Attune (#461): the nest-type buttons for a selected nest; loaded only while attune is on, so the parked feature stays out of the main chunk */
  private attune: AttuneStrip | null = null;
  /** Tactical's extra rules (#534): the Wall button, and the attune strip under retype, loaded once a match has them */
  private wallBtn: WallButton | null = null;
  private concede: ConcedeCard | null = null;
  private convert: ConvertUi | null = null;
  private playLoad = { walls: false, attune: false, concede: false, convert: false };
  private tip: HTMLDivElement;
  private aimHint: HTMLDivElement;
  private bottom: HTMLDivElement;
  private top: HTMLDivElement;
  private readonly coach: Coach;
  private readonly upgradeLabel: HTMLElement;
  /** the warlord chip's citadel bar, if it has one */
  private citadelBar: HTMLElement | null = null;
  /** the view's size and the top bar's bottom at the last measure: a change can move the heart bar (#312) */
  private view = '';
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
  /** the match this HUD is showing (set every update) */
  private game: GameView | null = null;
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
        <div class="team-pop"><div class="tp-list"></div>${sidesSwitch(false)}</div>
      </div>
      <div class="team-banner" title="Tap to hide"></div>
      <div class="you-tag">YOU</div>
      <div class="go-banner">GO</div>
      <div class="hud-tr">
        <span class="ping" hidden title="How long your orders take to land, round trip included"></span>
        <span class="clock-box"><span class="clock">0:00</span><span class="speed-mark"></span></span>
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
          <button data-a="warp" class="power" style="display:none" title="Open a gate between two nests your team holds: your team's orders go through it when that's shorter.">Warp<kbd>X</kbd><small>${WARP.cost}</small></button>
          <button data-a="upgrade" style="display:none"><span class="ulabel">Upgrade</span><kbd>U</kbd><small class="ucost"></small></button>
          <button data-a="nearest" class="touch" title="Send the selected dots to your nearest nest">⌂</button>
          <button data-a="clear" class="touch">✕</button>
          <button data-a="home" class="rallyhome" title="Send every rally point back to its nest, so new dots stay home">⟲<kbd>L</kbd></button>
        </div>
      </div>`;
    root.appendChild(this.el);
    const q = <T extends HTMLElement>(s: string) => this.el.querySelector(s) as T;
    this.cards = new SelectionCards(this.el, () => this.game);
    this.bar = q('.strength');
    this.chips = q('.chips');
    this.teamBanner = q('.team-banner');
    this.youTag = q('.you-tag');
    this.mateTags = new MateTags(this.youTag.parentElement!);
    this.ownerTag = new OwnerTag(this.youTag.parentElement!);
    this.goBanner = q('.go-banner');
    this.pings = new PingLayer(this.el);
    this.teamPop = q('.team-pop');
    this.teamPopList = q('.tp-list');
    this.sidesBtn = q('.team-pop .sides-switch');
    // Who's on your team, at any time: tap the strip (#74). Watching (#406), a chip follows its player.
    this.chips.addEventListener('click', (e) => {
      e.stopPropagation();
      const g = this.game;
      // a tap on a team's label or a player who is out still opens the list
      if (g?.spectating && this.followChip(g, (e.target as Element).closest('.chip'))) return;
      this.showTeams(!this.teamPop.classList.contains('on'));
    });
    this.teamPop.addEventListener('click', (e) => {
      e.stopPropagation();
      // the side colours switch (#410) flips the colours and leaves the list open
      const g = this.game;
      if (g && (e.target as Element).closest('.sides-switch')) {
        g.toggleSides();
        this.fillTeams(g);
        return;
      }
      this.teamPop.classList.remove('on');
    });
    this.teamBanner.addEventListener('click', (e) => {
      e.stopPropagation();
      this.teamBanner.classList.remove('on');
    });
    this.clock = q('.clock');
    this.speedMark = q('.speed-mark');
    this.ping = q('.ping');
    this.energyFill = q('.energy .fill');
    this.energyText = q('.energy span');
    this.toasts = q('.toasts');
    this.bannerEl = q('.hud-banner');
    this.domination = new DominationPanel(this.el);
    this.heartBar = q('.heartbar');
    this.warlordChip = q('.warlord-chip');
    this.siege = new SiegePanel(this.el, (k) => this.game?.pickBoon(k));
    this.nestShare = q('.nestshare .segs');
    this.domMark = q('.nestshare .mark');
    this.keys = new KeyStrip(this.el);
    this.tip = q('.tip');
    this.aimHint = q('.aimhint');
    this.bottom = q('.hud-bottom');
    this.top = q('.hud-top');
    this.coach = new Coach(this.el, this.tip);
    this.upgradeLabel = q('.ulabel');
    this.measure();
    q<HTMLButtonElement>('.aimhint .cancel').addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.game) return;
      this.game.aim = null;
      this.game.warp.cancel();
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

  private army: number[] = [];
  /** What `power` on p's whole army costs (#469): the price a cast with nothing selected readies for. */
  private armyCost(w: World, p: number, power: GroupPower): number {
    const a = this.army;
    a.length = 0;
    for (let i = 0; i < w.n; i++) if (w.alive[i] && w.owner[i] === p && inArmy(w, i)) a.push(i);
    return slotsCost(w, p, power, a);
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
      const left = [this.chipsEl, this.energyEl, this.cards.counters].map(box).filter(shown);
      const right = box(this.actionsEl);
      // Rects at home: a spotlit element (#115) lifted to the middle doesn't count.
      const spot = this.coach.spot;
      insetLeft = spot === this.cards.counters || spot === this.bottom ? this.insetLeft : left.length ? Math.max(...left.map((r) => r.right)) : 0;
      insetRight = spot === this.bottom ? this.insetRight : shown(right) ? Math.max(0, w - right.left) : 0;
    }
    const hudTop = this.el.getBoundingClientRect().top;
    const topBottom = Math.max(0, this.top.getBoundingClientRect().bottom);
    // The coach and the near-win banner only move down (a translateX at most), so their height places their bottom.
    const coachH = this.coach.el.offsetHeight;
    const domH = this.domination.el.offsetHeight;
    // Watching (#406), the spectator's bar takes the bottom bar's place.
    const b = this.bottom.hidden && this.watchBar && !this.watchBar.hidden ? this.watchBar : this.bottom;
    const bottomH = b.offsetHeight, bottomTop = b.offsetTop;
    // The heart bar's bottom, for the toasts under it (#267): only when it can have moved.
    const view = `${w}x${h}:${hudTop}:${topBottom}`;
    if (view !== this.view) this.heartToastStale = true;
    const heart = this.heartToastStale && this.el.classList.contains('has-heart') ? this.heartBar.getBoundingClientRect().bottom : -1;
    this.coach.measured();
    // Cards over the map that alert markers keep off (#523), in the HUD's own px.
    const hudBox = this.el.getBoundingClientRect();
    const avoid: Box[] = [];
    for (const e of [this.cards.counters, this.warlordChip]) {
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) avoid.push({ l: r.left - hudBox.left, t: r.top - hudBox.top, r: r.right - hudBox.left, b: r.bottom - hudBox.top });
    }

    // Writes, each only when its value changed.
    this.avoid = avoid;
    this.alertMarks?.setAvoid(avoid);
    this.insetLeft = insetLeft;
    this.insetRight = insetRight;
    this.view = view;
    // Floating panels sit above the bottom bar, whose height depends on what's in it.
    setStyle(this.el, '--hudb', `${bottomH}px`);
    setStyle(this.el, '--hudl', `${Math.round(insetLeft)}px`);
    setStyle(this.el, '--hudr', `${Math.round(insetRight)}px`);
    const coachTop = Math.round(topBottom + 8);
    setStyle(this.coach.el, 'top', `${coachTop}px`);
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
    for (const k of ['surge', 'nova', 'fortify', 'barrage', 'blink', 'lockdown', 'warp', 'upgrade'] as const) this.btn[k].classList.toggle('pending', g.pending.has(k));
  }

  /**
   * You are here (#235): YOU on your home nest for the first seconds (by its
   * edge arrow while it's off screen). Every frame, after the camera moves,
   * so it keeps up with the map.
   */
  placeYou(g: GameView): void {
    this.pings.place(g.pings.spots);
    g.groups?.frame(this.el, g.now);
    const spots = g.alerts?.spots;
    if (spots?.length && !this.alertMarks && !this.alertsLoading) {
      this.alertsLoading = true;
      import('./alerts').then(
        ({ AlertLayer }) => {
          const layer = new AlertLayer(this.el, {
            jump: (id) => void this.game?.alerts?.jump(id),
            defend: (id) => void (this.game?.alerts?.send(id) || layer.refuse(id)),
            lookWeak: () => void this.game?.alerts?.lookWeak(),
            strike: () => void (this.game?.alerts?.strikeWeak() || layer.refuse(-1)),
          });
          layer.setAvoid(this.avoid);
          this.alertMarks = layer;
        },
        () => (this.alertsLoading = false),
      );
    }
    this.alertMarks?.place(spots ?? []);
    // GO, as the opening ends (#235): not for a match joined after it
    const w = g.world;
    const go = w.opening > 0 && w.tick >= w.opening && w.tick < w.opening + GO_TICKS;
    if (go !== this.goBanner.classList.contains('on')) {
      this.goBanner.style.setProperty('--c', hex(g.human >= 0 ? g.human : 6));
      this.goBanner.classList.toggle('on', go);
    }
    this.mateTags.place(g.matesAt, this.names);
    const pickAt = g.startPickAt;
    if (pickAt && !this.startPicker && !this.startPickerLoading) {
      this.startPickerLoading = true;
      const parent = this.youTag.parentElement!;
      import('./startPick').then(
        ({ StartPicker }) => (this.startPicker = new StartPicker(parent, (t) => this.game?.pickStart(t))),
        () => (this.startPickerLoading = false),
      );
    }
    this.startPicker?.place(pickAt, g.human);
    this.ownerTag.place(g.ownerAt, this.names);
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

  /** Load the attune strip (attune or retype on, #461, #534) and the Wall button (walls on) the first time a match needs them. */
  private playtest(g: GameView): void {
    const L = this.playLoad;
    if (!L.attune && (ATTUNE.on || g.world.rules.retype)) {
      L.attune = true;
      void import('./attune').then(({ AttuneStrip }) => (this.attune = new AttuneStrip(this.actionsEl, () => this.game)));
    }
    if (!L.walls && g.world.rules.walls) {
      L.walls = true;
      void import('./wallButton').then(({ WallButton }) => (this.wallBtn = new WallButton(this.actionsEl, () => this.game)));
    }
    if (!L.convert && g.world.rules.convert) {
      L.convert = true;
      void import('./convert').then(({ ConvertUi }) => (this.convert = new ConvertUi(this.actionsEl, this.el)));
    }
    // bots asking to resign (the slower pace)
    if (!L.concede && g.world.concedes) {
      L.concede = true;
      void import('./concede').then(({ ConcedeCard }) => (this.concede = new ConcedeCard(this.el, () => this.game, (f) => this.names(f))));
    }
  }

  update(g: GameView, dt: number): void {
    this.game = g;
    this.siege.update(g);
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
    setText(this.speedMark, speedMark(g.session));
    // Out and watching (#183): nothing to command, so no bar of orders
    if (this.bottom.hidden !== g.spectating) {
      this.bottom.hidden = g.spectating;
      this.cards.counters.hidden = g.spectating;
      this.el.classList.toggle('watching', g.spectating);
    }
    this.coach.update(g, mobile);
    this.aimHint.classList.toggle('on', !!g.aim || g.warp.active);
    if (g.warp.active) setText(this.aimHint.firstElementChild as HTMLElement, warpHint(g, mobile));
    else if (g.aim) {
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
      this.bannerVersion = -1;
      this.teamBanner.classList.toggle('on', this.layout.team);
    }
    if (this.bannerVersion !== paletteVersion) {
      this.bannerVersion = paletteVersion;
      this.teamBanner.innerHTML = this.layout.team ? `<div>${teamsLine(w, g.human, this.names)}</div>` : '';
    }
    const layout = this.layout;
    if (w.tick > 6 * TICK_HZ) this.teamBanner.classList.remove('on');
    // Refresh the open list twice a second (by ticks elapsed, so a frame that steps several can't skip it).
    if (this.teamPop.classList.contains('on') && w.tick - this.popTick >= 15) {
      this.popTick = w.tick;
      this.fillTeams(g);
    }

    // Strength bar + chips.
    const active = w.factions.filter((f) => f.active && f.id !== NEUTRAL);
    const total = active.reduce((s, f) => s + w.unitCount[f.id], 0) || 1;
    const nestsOf = (f: number) => w.nests.filter((n) => n.owner === f).length;
    const order = layout.team ? layout.groups.flatMap((t) => t.members) : active.map((f) => f.id);
    const key = `${layout.team ? 't' : ''}${order.join(',')}|${paletteVersion}`;
    if (key !== this.chipKey) {
      this.chipKey = key;
      this.bar.innerHTML = order.map((f) => `<i style="background:${hex(f)}"></i>`).join('');
      const chip = (f: number) =>
        `<span class="chip${f === g.human ? ' me' : ''}${sideOf(w, g.human, f) === 'ally' ? ' ally' : ''}" style="--c:${hex(f)}"><b></b><em></em></span>`;
      this.chips.innerHTML = layout.team
        ? layout.groups.map((t) => `<span class="team${t.mine ? ' mine' : ''}"><small>${t.mine ? `${t.letter} · you` : t.letter}</small>${t.members.map(chip).join('')}</span>`).join('')
        : order.map(chip).join('');
      this.chipEls = [...this.chips.querySelectorAll<HTMLElement>('.chip')];
      this.chipOrder = order;
    }
    order.forEach((id, k) => {
      const f = w.factions[id];
      const seg = this.bar.children[k] as HTMLElement;
      setStyle(seg, 'flex-grow', String(w.unitCount[f.id] / total + 0.0001));
      const chip = this.chipEls[k];
      chip.classList.toggle('dead', f.eliminated);
      chip.classList.toggle('lit', f.id === g.human && !!g.youAt);
      chip.classList.toggle('watched', g.spectating && f.id === g.watch?.faction);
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
    if (this.nestShare.children.length !== active.length || this.shareVersion !== paletteVersion) {
      this.shareVersion = paletteVersion;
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

    this.keys.update(g, layout);

    // The Bloom's heart (campaign finale): its health, and what wards it.
    const hs = heartSlot(w);
    setStyle(this.heartBar, 'display', hs >= 0 ? 'block' : 'none');
    if (hs >= 0 && !this.el.classList.contains('has-heart')) this.heartToastStale = true;
    this.el.classList.toggle('has-heart', hs >= 0);
    if (this.warlord >= 0) {
      // side colours can switch mid-battle (#410)
      const lc = hex(this.warlord);
      if (this.warlordChip.style.getPropertyValue('--c') !== lc) this.warlordChip.style.setProperty('--c', lc);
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
    this.domination.update(g, layout);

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
    const surge = me ? surgeOrderCost(w, g.human, g.selection.units) : POWER.surgeCost;
    // Feral (#60) has no powers; Blood price (#60) pays for them in units, not energy. Either way, no energy bar.
    const feral = !!me?.mods.noPowers, blood = !!me?.mods.bloodPrice;
    setStyle(this.energyEl, 'display', feral || blood ? 'none' : '');
    const army = w.unitCount[g.human] ?? 0;
    /** Can we pay `cost` from a group of `n` (0: any of the army), keeping `keep`? */
    const afford = (cost: number, n: number, keep = 1) => (blood ? (n || army) - bloodCost(cost) >= keep : e >= cost);
    const price = (b: HTMLElement, cost: number) => setText(this.costOf(b), blood ? `−${bloodCost(cost)}●` : `${Math.round(cost)}`);
    // Short of energy, a Surge takes the dots it covers (#469): usable while it covers one.
    setDisabled(this.btn.surge, !afford(blood || !me ? surge : surgeCost(w, g.human, 1), nUnits) || nUnits === 0);
    price(this.btn.surge, surge);
    price(this.btn.nova, POWER.novaCost);
    setDisabled(this.btn.nearest, nUnits === 0);
    // nothing to send home while every rally point is on its nest (#532)
    const away = g.awayRally;
    setDisabled(this.btn.home, !away);
    // on a phone it only takes a place in the bar while it has something to do
    this.btn.home.classList.toggle('idle', !away);
    setDisabled(this.btn.nova, !afford(POWER.novaCost, nUnits, 4) || nUnits < 4);
    // Ready: the whole selection, or with nothing selected the whole army, at its price (#469).
    this.btn.surge.classList.toggle('ready', afford(nUnits || !me ? surge : surgeCost(w, g.human, army), nUnits || army));
    // Fortify and Blink are priced by the selection (#469), the whole army when nothing is selected.
    const sel = (p: GroupPower) => (me ? orderCost(w, g.human, p, g.selection.units) : 0);
    const whole = (p: GroupPower) => (me ? (nUnits ? sel(p) : this.armyCost(w, g.human, p)) : 0);
    // Nest powers only show while you hold the matching nest type.
    const nestPowers: [NestPower, number, boolean, boolean, number][] = [
      // Short of energy, a Fortify takes the dots it covers, like Surge: usable while it covers one.
      ['fortify', sel('fortify'), nUnits > 0, true, me && !blood ? oneDotCost(w, g.human, 'fortify') : sel('fortify')],
      ['barrage', POWER.barrageCost, true, false, POWER.barrageCost],
      ['blink', sel('blink'), nUnits > 0, true, sel('blink')],
      ['lockdown', POWER.lockdownCost, true, false, POWER.lockdownCost],
    ];
    for (const [p, cost, ok, group, least] of nestPowers) {
      const b = this.btn[p];
      const owned = g.canUse(p) && !g.locked.has(p);
      setStyle(b, 'display', owned ? '' : 'none');
      const can = afford(least, group ? nUnits : 0);
      setDisabled(b, !can || !ok);
      b.classList.toggle('ready', group ? afford(whole(p as GroupPower), nUnits || army) : can);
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
    syncWarp(this.btn.warp, this.costOf(this.btn.warp), g, afford(WARP.cost, 0), blood ? `−${bloodCost(WARP.cost)}●` : `${WARP.cost}`);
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

    this.cards.update(g, mobile, layout.team, this.names);
    this.playtest(g);
    this.attune?.update(g);
    this.wallBtn?.update(g);
    this.convert?.update(g);
    this.concede?.update(g);
    // Last, after every content write: one layout for all the reads (#312).
    this.measure();
  }

  /** Watching (#406): follow the chip's player, or let go if it's the one followed. False for no chip, or a player who is out. */
  private followChip(g: GameView, chip: Element | null): boolean {
    const f = this.chipOrder[this.chipEls.indexOf(chip as HTMLElement)];
    if (f === undefined || !g.watch || g.world.factions[f].eliminated) return false;
    g.watch.follow(g.watch.faction === f ? -1 : f);
    return true;
  }

  /** The team list, and the side colours switch under it (#410): on a phone it's the way to flip them mid-match. */
  private fillTeams(g: GameView): void {
    setHtml(this.teamPopList, teamsList(g.world, g.human, this.names));
    // marked by what shows, and gone where side colours can't (watching, #410)
    this.sidesBtn.hidden = !g.sides.allowed(g.world, g.human);
    const on = g.sides.on;
    this.sidesBtn.classList.toggle('on', on);
    this.sidesBtn.setAttribute('aria-pressed', String(on));
  }

  /** Open or close the team list (#74), filled in fresh when it opens. */
  private showTeams(on: boolean): void {
    const g = this.game;
    if (!g || !this.layout.team) return;
    this.teamPop.classList.toggle('on', on);
    if (on) {
      this.popTick = g.world.tick;
      this.fillTeams(g);
    }
  }

  destroy(): void {
    this.toastTimers.clear();
    window.removeEventListener(LAYOUT_EVENT, this.onLayout);
    this.el.remove();
  }
}
