import './style.css';
import { teamLayout, teamsList } from './ui/hud/teams';
import { AudioEngine } from './audio/engine';
import { FACTION_RGB } from './content/factions';
import { MATCH_HEX, nameOf, paintPlayers, setRoomNames } from './render/palette';
import { GameView, type Services } from './game/view';
import { recordSession, type EndReason } from './game/replay/recording';
import { recordingEnabled, saveRecording } from './game/replay/store';
import { lacksPlaytest } from './sim/playtest';
import { RULES_DEFAULT } from './sim/rules';
import { LocalSession } from './game/session';
import { loadProgress, nextMission, saveProgress } from './game/tutorial/progress';
import { MISSION_LIST } from './game/tutorial/catalog';
import type { TutorialFlow } from './app/tutorial';
import type { RoomLifecycle } from './app/room/lifecycle';
import { parseRoom } from './app/room/storage';
import type { CampaignFlow } from './app/campaign';
import { InputController } from './input/controller';
import { Camera } from './render/camera';
import { Particles, Rings } from './render/particles';
import { Renderer } from './render/renderer';
import { useRocks } from './render/rockStyle';
import { drawWorld, type SceneOpts } from './render/scene';
import { PERSONALITIES } from './sim/ai/bot/config';
import { NEUTRAL, TICK_HZ } from './sim/constants';
import type { MatchSetup } from './sim/setup';
import { battleType } from './campaign/battleType';
import { Hud } from './ui/hud';
import { ScreenAwake } from './ui/common/wakeLock';
import { initUiMode, isMobile, markMobileNoticeSeen, setUiMode, shouldShowMobileNotice } from './ui/common/mobile';
import { canResign, resign, resignCard, RESIGN_LABEL } from './ui/hud/resign';
import { campaignMenu, randomSetup, skirmishMenu, mainMenu, menuCard, mobileNotice, NEXT_STEP_TEXT, pauseMenu } from './ui/menu';
import { buildSetup, loadPrefs, quickSetup, randomSeed, type SuggestedMatch } from './game/matchSetup';
import { disposeNode, esc } from './ui/common/dom';
import { coversDemo } from './ui/common/cover';
import { Fader } from './ui/common/fade';
import type { AppState, StartOpts } from './app/context';
import { exposeApp, lagLink, LazyPerfOverlay, netLog, StepTimer, wantsDevScene, type DevContext } from './app/dev';
import { applyFormation } from './app/dev/formation';
import { applyPositioning } from './app/dev/positioning';
import { Lazy, loadFailedCard, prefetchWhenIdle, withPart } from './app/lazy';
import { partFor, tacticalPart, variedPart } from './app/tacticalPart';

class App implements DevContext {
  private canvas = document.getElementById('game') as HTMLCanvasElement;
  readonly ui = document.getElementById('ui') as HTMLDivElement;
  readonly renderer: Renderer;
  readonly camera = new Camera();
  private particles = new Particles();
  private rings = new Rings();
  readonly sfx = new AudioEngine();
  readonly input: InputController;
  /** dev: the fps and audio overlay, and the gaps between world steps (app/dev); the overlay loads on first use (#493) */
  readonly overlay = new LazyPerfOverlay(document.getElementById('perf') as HTMLDivElement, this.sfx, new URLSearchParams(location.search));
  private readonly steps = new StepTimer();

  /** What the flows share (app/context.ts). The accessors below keep this class's own code reading `this.game` and so on. */
  readonly state: AppState = {
    game: null,
    hud: null,
    match: null,
    run: null,
    endShown: false,
    endEl: null,
    covered: false,
    fader: new Fader(document.body.appendChild(Object.assign(document.createElement('div'), { className: 'fade-veil' }))),
  };
  private get game() { return this.state.game; }
  private set game(v) { this.state.game = v; }
  private get hud() { return this.state.hud; }
  private set hud(v) { this.state.hud = v; }
  private get match() { return this.state.match; }
  private set match(v) { this.state.match = v; }
  private get run() { return this.state.run; }
  private set run(v) { this.state.run = v; }
  private get endShown() { return this.state.endShown; }
  private set endShown(v) { this.state.endShown = v; }
  private get endEl() { return this.state.endEl; }
  private set endEl(v) { this.state.endEl = v; }
  private get covered() { return this.state.covered; }
  private set covered(v) { this.state.covered = v; }
  private services: Services;
  // The flows below load on first use (#197), each its own chunk: the menu's demo battle needs none of them.
  /** the procedural campaign: run hub, map, battles and debrief (app/campaign.ts) */
  private readonly campaignPart = new Lazy(() =>
    import('./app/campaign').then((m) => new m.CampaignFlow(this, { showCampaign: () => this.showCampaign(), playtests: () => this.withPart(this.devPart, (d) => d.showPlaytests(this)) })),
  );
  /** the tutorial's menu, missions and ghost cursor (app/tutorial.ts) */
  private readonly tutorialPart = new Lazy(() =>
    import('./app/tutorial').then((m) => new m.TutorialFlow(this, { showCampaign: () => this.showCampaign(), playSuggested: (kind) => this.playSuggested(kind) })),
  );
  /** the dev scenes the URL flags open (app/dev/start.ts) */
  private readonly devPart = new Lazy(() => import('./app/dev/start'));
  /** How to play and the controls list (ui/menu/controls.ts, #493): text a first visit may never open */
  private readonly helpPart = new Lazy(() => import('./ui/menu/controls'));
  /** the settings (ui/menu/settings.ts, #456) */
  private readonly settingsPart = new Lazy(() => import('./ui/menu/settings'));
  /** a skirmish's first briefing for its match type (app/skirmishBrief.ts, #493) */
  private readonly briefPart = new Lazy(() => import('./app/skirmishBrief'));
  /** how a match looks and sounds past the plain drawing (#456); a match without it yet is only plainer */
  private readonly glowPart = new Lazy(() => import('./looks').then((m) => new m.Glow(this)));
  /** the custom skirmish screen (#520: loads on first use, to keep the main chunk in budget) */
  private readonly setupPart = new Lazy(() => import('./ui/menu/setup'));
  /** a match's results (#456: loads with the menu's other parts, to keep the main chunk in budget) */
  private readonly endPart = new Lazy(() => import('./ui/menu/end'));
  /** Null until it loads; a flow's hooks below only matter once it has, as only it starts its matches. */
  get campaign(): CampaignFlow | null { return this.campaignPart.value; }
  private get tutorial(): TutorialFlow | null { return this.tutorialPart.value; }
  /** bumped on each screen change, so a load that finishes after the player moved on is dropped */
  private nav = 0;
  /**
   * the multiplayer room this tab is in, and its lobby (app/room/lifecycle.ts). The room does nothing
   * without the multiplayer code (net/mp), so both load together, on first use: no prefetch.
   */
  private readonly netPart = new Lazy(() =>
    Promise.all([import('./app/room/lifecycle'), import('./net/mp')]).then(([m]) => new m.RoomLifecycle(this, { startDemo: () => this.startDemo(), syncAwake: () => this.syncAwake() })),
  );
  private get net(): RoomLifecycle | null { return this.netPart.value; }

  /** background battle behind the menus */
  private demo: LocalSession | null = null;
  private screen: HTMLElement | null = null;
  private modal: HTMLElement | null = null;
  /** the current match's recording was saved at its end */
  private recSaved = false;
  /** a phone's screen stays on through a room match (#193) */
  private readonly awake = new ScreenAwake();
  /** difficulty of the current quick match, so "New map" rolls another one */
  private quick: number | null = null;
  private last = 0;
  private time = 0;
  private frame = 0;
  /** the menu demo's draw options, reused each frame (#313) */
  private readonly demoScene: SceneOpts = { alpha: 0, time: 0, frame: 0, selected: null, selectedNests: new Set(), hoverNest: -1, human: -1, warlord: null, bloom: null, allies: null, turn: 0 };

  constructor() {
    this.renderer = new Renderer(this.canvas);
    useRocks(this.renderer);
    this.input = new InputController(this.canvas, this.camera, this.renderer);
    this.input.onPause = () => this.togglePause();
    this.services = {
      renderer: this.renderer,
      camera: this.camera,
      particles: this.particles,
      rings: this.rings,
      sfx: this.sfx,
      toast: (m, c) => this.hud?.toast(m, c),
    };
    this.sfx.setListener(this.camera);
    window.addEventListener(
      'pointerdown',
      (e) => {
        this.sfx.unlock();
        const rec = this.game?.rec;
        if (rec) rec.source = e.target !== this.canvas ? 'hud' : e.pointerType === 'touch' ? 'touch' : 'mouse';
      },
      { capture: true },
    );
    // Save what we have when the tab is hidden: phones may never come back.
    document.addEventListener('visibilitychange', () => {
      const hidden = document.visibilityState === 'hidden';
      if (hidden) this.saveRec('unload', false);
      // A phone may never come back (#266): a run battle left now counts as a retreat, with the heart damage dealt.
      if (hidden) this.campaign?.pageHidden();
      // Hidden, the music can't keep time: sleep, and wake (or recover from an interruption) on return.
      this.sfx.setHidden(hidden);
      // In a room match, a hidden page's seat is away at once (#164); back, it's ours again. A phone that runs
      // the match hands that on as it goes (#193): hidden, it freezes
      this.match?.setHidden(hidden);
      // the browser let go of the screen's wake lock when the page hid (#193)
      if (!hidden) this.awake.shown();
    });
    // The browser is about to freeze the page (Page Lifecycle, #193): whoever ranks next runs the match from here.
    document.addEventListener('freeze', () => this.net?.freeze());
    // Closing the page while hosting: hand hosting to the next player first (#166).
    window.addEventListener('pagehide', (e) => {
      if (e.persisted) return;
      this.net?.pageHide();
    });
    window.addEventListener('keydown', (e) => {
      this.sfx.unlock();
      const rec = this.game?.rec;
      if (rec) rec.source = 'key';
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'm' || e.key === 'M') this.toggleMute();
      if (e.key === '`') this.overlay.toggle();
    });
  }

  start(): void {
    initUiMode();
    this.renderer.resize();
    this.camera.setView(this.renderer.width, this.renderer.height);
    const q = new URLSearchParams(location.search);
    applyPositioning(q.get('positioning'));
    applyFormation(q.get('formation'));
    // Dev: poke at the running app from the console.
    if (q.has('debug')) {
      exposeApp(this);
      this.steps.on = true;
      void Promise.all([this.glowPart.get(), import('./looks/panel')]).then(([glow, m]) => m.startPanel(this, glow, q));
    }
    // Dev flags (?bench, ?maps, ?playtest…) open a test scene instead of the menu.
    if (wantsDevScene(q)) {
      this.withPart(this.devPart, (d) => d.devStart(this, q));
      this.glowPart.prefetch();
    } else {
      this.showMenu();
      // a room link: straight into that room
      this.joinFromHash();
      // The campaign, the tutorial, How to play, a skirmish's briefing and a Tactical match are a click away from the menu: load them once it's up (#197, #493).
      prefetchWhenIdle([this.campaignPart, this.tutorialPart, this.helpPart, this.settingsPart, this.briefPart, this.setupPart, this.endPart, tacticalPart, this.glowPart]);
    }
    // a room link opened in a tab that already has the game: only the hash changes
    window.addEventListener('hashchange', () => this.joinFromHash());
    requestAnimationFrame((t) => this.loop(t));
  }

  // ---- screens -----------------------------------------------------------

  /** A room link (#162): into that room, loading the room's code first. */
  private joinFromHash(): void {
    if (parseRoom(location.hash)) this.withPart(this.netPart, (n) => n.joinFromHash());
  }

  /** Use a flow that loads on first use (#197), once it has; a failed load offers a reload. */
  private withPart<T>(part: Lazy<T>, use: (v: T) => void): void {
    const nav = this.nav;
    const failed = (err: unknown) => {
      console.error('load failed', err);
      this.setModal(loadFailedCard(() => this.showMenu()));
    };
    withPart(part, use, this.ui, failed, () => this.nav !== nav);
  }

  /** The dev playtests (app/dev/scenes.ts) jump into the campaign. */
  withCampaign(use: (c: CampaignFlow) => void): void {
    this.withPart(this.campaignPart, use);
  }

  setScreen(s: HTMLElement | null): void {
    this.nav++;
    // Let the old screen go first (#386): its observers and key listeners.
    if (this.screen && this.screen !== s) disposeNode(this.screen);
    this.screen?.remove();
    this.screen = s;
    if (s) this.ui.appendChild(s);
  }

  setModal(m: HTMLElement | null): void {
    this.nav++;
    // Only the run map darkens the score (showRunMap sets it again).
    this.sfx.setBloom(0);
    // Setting the same one again (the end screen does) keeps it alive.
    if (this.modal && this.modal !== m) disposeNode(this.modal);
    this.modal?.remove();
    this.modal = m;
    if (m) this.ui.appendChild(m);
    // The run map, the room (#184) and the run's own screens (#270): the demo battle stops under them.
    this.covered = !!m && coversDemo(m.classList);
    this.ui.classList.toggle('covered', this.covered);
  }

  showMenu(): void {
    this.endGame();
    this.net?.closeRoom();
    this.startDemo();
    this.sfx.useTheme(null);
    this.setModal(null);
    const menu = mainMenu({
      skirmish: () => this.showSkirmish(),
      multiplayer: () => this.withPart(this.netPart, (n) => void n.showMultiplayer()),
      campaign: () => this.showCampaign(),
      howto: () => this.withPart(this.helpPart, (h) => this.setModal(h.howToPlay(() => this.setModal(null)))),
      settings: () => this.withPart(this.settingsPart, (s) => this.setModal(s.settingsScreen(this.sfx, () => this.setModal(null)))),
    });
    const card = this.menuSuggestion();
    if (shouldShowMobileNotice()) {
      const n = mobileNotice({
        ok: () => {
          markMobileNoticeSeen();
          n.remove();
        },
        desktop: () => {
          markMobileNoticeSeen();
          setUiMode('desktop');
          n.remove();
        },
      });
      menu.appendChild(n);
    } else if (card) menu.appendChild(card);
    this.setScreen(menu);
  }

  // ---- tutorial (#17) ------------------------------------------------------

  /** The menu's one suggestion: try the tutorial, continue it, or what to play next. */
  private menuSuggestion(): HTMLElement | null {
    const p = loadProgress();
    const dismiss = (patch: Partial<typeof p>) => () => {
      saveProgress({ ...loadProgress(), ...patch });
      this.showMenu();
    };
    if (!p.graduated && p.done.length === 0 && !p.offered) {
      const c = menuCard('<b>New to SWARM?</b> The tutorial teaches the basics in about 10 minutes, then sets you up for a real match.', [
        {
          label: 'Start tutorial',
          primary: true,
          on: () => {
            saveProgress({ ...p, offered: true });
            c.remove();
            this.withPart(this.tutorialPart, (t) => t.briefMission(0));
          },
        },
        { label: 'Not now', on: dismiss({ offered: true }) },
      ]);
      return c;
    }
    if (!p.graduated && p.done.length > 0) {
      const i = nextMission(p);
      const c = menuCard(`<b>Continue the tutorial:</b> mission ${i + 1} of ${MISSION_LIST.length}, ${MISSION_LIST[i].title}.`, [
        { label: 'Continue', primary: true, on: () => this.withPart(this.tutorialPart, (t) => t.briefMission(i)) },
        { label: 'Not now', on: () => c.remove() },
      ]);
      return c;
    }
    if (p.next) {
      const buttons: { label: string; primary?: boolean; on: () => void }[] =
        p.next === 'ffa'
          ? [{ label: 'Play a 4-player FFA', primary: true, on: () => this.playSuggested('ffa') }]
          : p.next === 'rematch'
            ? [
                // The Normal 1v1 is the tutorial's last mission (#147): replay it there, tracked.
                { label: 'Rematch Normal', primary: true, on: () => this.withPart(this.tutorialPart, (t) => t.briefMission(MISSION_LIST.length - 1)) },
                { label: '1v1 vs Beginner', on: () => this.playSuggested('beginner1v1') },
                { label: '1v1 vs Easy', on: () => this.playSuggested('easy1v1') },
              ]
            : [{ label: 'Play the 1v1', primary: true, on: () => this.withPart(this.tutorialPart, (t) => t.briefMission(MISSION_LIST.length - 1)) }];
      buttons.push({ label: 'Dismiss', on: dismiss({ next: undefined }) });
      return menuCard(NEXT_STEP_TEXT[p.next], buttons);
    }
    return null;
  }

  private playSuggested(kind: SuggestedMatch): void {
    saveProgress({ ...loadProgress(), next: undefined });
    this.startGame(quickSetup(kind));
  }

  private showCampaign(): void {
    this.withPart(this.campaignPart, (c) =>
      this.setModal(
        campaignMenu(loadProgress(), c.runCount(), {
          tutorial: () => this.withPart(this.tutorialPart, (t) => t.showTutorial()),
          run: () => c.showRunHub(),
          back: () => this.setModal(null),
        }),
      ),
    );
  }

  private showSkirmish(): void {
    // a match is a click away: its briefing should be there when it starts (#493)
    this.briefPart.prefetch();
    this.setModal(
      skirmishMenu({
        quick: (difficulty) => {
          const setup = randomSetup(difficulty);
          if (lagLink()) return this.withPart(this.netPart, (n) => void n.startLagged(setup));
          this.startGame(setup, { quick: difficulty });
        },
        custom: () => this.showSetup(),
        back: () => this.setModal(null),
      }),
    );
  }

  private showSetup(): void {
    this.withPart(this.setupPart, (m) => this.setModal(m.skirmishSetup((setup, scenario) => (lagLink() ? this.withPart(this.netPart, (n) => void n.startLagged(setup, scenario)) : this.startGame(setup, { scenario })), () => this.showSkirmish())));
  }

  /** `varied`: on the maps matches play on (#456), whose code comes first; without it, on the plain ones. */
  private startDemo(varied = true): void {
    const rules = varied ? { ...RULES_DEFAULT, gaps: true, varied } : undefined;
    if (lacksPlaytest(rules)) {
      this.demo = null;
      const go = (ok: boolean) => this.game || this.startDemo(ok);
      return void variedPart.get().then(() => go(true), () => go(false));
    }
    tacticalPart.value?.fitScale(this);
    const n = 4;
    const seed = (Math.random() * 2 ** 32) >>> 0;
    const setup: MatchSetup = {
      seed,
      size: 'medium',
      terrain: 'standard',
      events: 'normal',
      rules,
      players: Array.from({ length: n }, (_, i) => ({
        faction: (i + seed) % NEUTRAL,
        team: i,
        human: false,
        bot: { difficulty: 2, personality: PERSONALITIES[(i + seed) % 4] },
      })),
    };
    // Unique colors
    const used = new Set<number>();
    for (const p of setup.players) {
      while (used.has(p.faction)) p.faction = (p.faction + 1) % NEUTRAL;
      used.add(p.faction);
    }
    this.demo = new LocalSession(setup);
    this.demo.speed = 1.6;
    this.camera.setMap(this.demo.world.width, this.demo.world.height);
    this.camera.fit();
    this.particles.clear();
    this.rings.list = [];
  }

  /**
   * `opts.seat`: the local seat (#156), one of the setup's human factions; default: the first human.
   * `opts.match`: a networked match (#162), which brings its own session.
   */
  startGame(setup: MatchSetup, opts: StartOpts = {}, prevEnd: EndReason = 'quit'): void {
    // A Tactical match clicked before its code came (#456): a spinner, then the match, or an offer to reload.
    if (lacksPlaytest(setup.rules)) return this.withPart(partFor(setup.rules), () => this.startGame(setup, opts, prevEnd));
    this.endGame(prevEnd);
    tacticalPart.value?.fitScale(this, setup.rules);
    this.match = opts.match ?? null;
    // a phone running the match hands it on when its page hides (#193): it freezes there
    if (this.match) this.match.handOffWhenHidden = isMobile();
    this.demo = null;
    this.setModal(null);
    this.setScreen(null);
    this.endShown = false;
    this.endEl = null;
    this.syncAwake();
    this.recSaved = false;
    this.quick = opts.quick ?? null;
    this.run = null;
    const record = opts.record !== false && recordingEnabled();
    this.game = new GameView(setup, this.services, record ? { scenario: opts.scenario, mobile: isMobile() } : null, { seat: opts.seat, session: this.match?.session, spectate: !!(this.match && this.net?.room) });
    this.net?.matchStarted();
    this.sfx.useTheme(setup.seed);
    this.input.game = this.game;
    this.input.enabled = true;
    this.input.reset();
    this.hud = new Hud(this.ui, {
      all: () => this.game?.selectAll(),
      surge: () => this.game?.surge(),
      nova: () => this.game?.nova(),
      upgrade: () => this.game?.upgrade(),
      clear: () => this.game?.clearSelection(),
      // the touch button: like a tap's order, it lets go with group labels on (#456)
      nearest: () => void (this.game?.toNearestNest() && this.game.groups?.release()),
      home: () => this.game?.rallyHome(),
      pause: () => this.togglePause(),
      mute: () => this.toggleMute(),
      fortify: () => this.game?.startAim('fortify'),
      barrage: () => this.game?.startAim('barrage'),
      blink: () => this.game?.startAim('blink'),
      lockdown: () => this.game?.startAim('lockdown'),
      warp: () => this.game?.startWarp(),
      skip: () => this.tutorial?.skipMission(),
      go: () => this.game?.skipRead(),
      next: () => this.game?.nextStep(),
    });
    this.hud.setMuted(this.sfx.muted);
    const net = this.net;
    // a room names its seats (#405); every in-match text asks nameOf (#410)
    setRoomNames(net?.room ? (f) => net.seatName(f) : null);
    this.applyInsets();
    if (record) this.hud.toast(opts.scenario ? `Recording: ${opts.scenario}` : 'Recording this match', '#8aa0b8');
    // Open on the player's home, zoomed in a little.
    this.camera.open(...this.game.homePoint(), this.renderer.dpr);
    if (opts.goal !== false) {
      this.announceGoal();
      this.game.markHome();
    }
  }

  /**
   * A skirmish or room's match type (#222), outside the campaign and the
   * tutorial (which brief their own): what wins, as a toast; alone, the first
   * time, the campaign's briefing for that kind of battle (#218), which holds
   * the match while it shows.
   */
  private announceGoal(): void {
    const g = this.game;
    if (!g) return;
    const w = g.world;
    const type = battleType(w);
    if (type !== 'domination' && type !== 'stronghold' && type !== 'hold') return;
    // the holder from the setup, not the citadel's owner now: it may have fallen before a rejoin or resume
    const hs = g.setup.stronghold;
    const holder = hs ? g.setup.players[hs.player].faction : -1;
    const text =
      type === 'domination'
        ? `Domination: hold the ${w.keys.length} gold-marked key nests to score`
        : type === 'stronghold'
          ? `♛ Stronghold: take ${nameOf(holder)}'s citadel to win`
          : (w.siege?.defenders.length ?? 1) > 1
            ? 'Hold the line together: keep every capital until the clock runs out'
            : 'Hold the line: keep your capital until the clock runs out';
    this.hud?.toast(text, type === 'stronghold' ? MATCH_HEX[holder] : '#ffd166');
    if (g.session.net || g.human < 0) return;
    // Prefetched with the menu, so normally at once (#493). A load that comes later than the opening, or fails,
    // skips the briefing: it isn't marked seen, so the next match of this type shows it.
    const tick = w.tick;
    const brief = ({ skirmishBrief }: typeof import('./app/skirmishBrief')) => {
      const b = this.game === g && w.tick - tick <= TICK_HZ / 2 ? skirmishBrief(w, type) : null;
      if (!b) return;
      g.briefing = b.run;
      g.onGuideEnd = b.done;
    };
    if (this.briefPart.value) brief(this.briefPart.value);
    else this.briefPart.get().then(brief, () => {});
  }

  endGame(reason: EndReason = 'quit'): void {
    this.saveRec(reason, true);
    this.match?.close();
    this.match = null;
    this.endEl = null;
    this.syncAwake();
    this.net?.endGame();
    this.net?.ui.endGame();
    this.tutorial?.endGame();
    this.glowPart.value?.rest();
    this.hud?.destroy();
    this.hud = null;
    this.camera.setInsets(0, 0);
    this.game = null;
    this.input.game = null;
  }

  /** Keep the camera's usable area in step with the HUD (#36). */
  private applyInsets(): void {
    const d = this.renderer.dpr;
    this.camera.edgePad = 40 * d;
    const h = this.hud;
    if (h) this.camera.setInsets(Math.round(h.insetTop * d), Math.round(h.insetBottom * d), Math.round(h.insetLeft * d), Math.round(h.insetRight * d));
  }

  private togglePause(): void {
    const g = this.game;
    if (!g || g.result) return;
    if (this.match && this.net?.room) return this.net.ui.toggleNetMenu();
    g.rec?.pause(g.world, !g.session.paused, performance.now() / 1000);
    if (g.session.paused) {
      g.session.setPaused(false);
      this.input.enabled = true;
      this.setModal(null);
    } else {
      g.session.setPaused(true);
      this.input.enabled = false;
      this.input.reset();
      const menu = (): HTMLDivElement =>
        pauseMenu({
          resume: () => this.togglePause(),
          // No Restart in a campaign battle (#253): retreat, and the loss seals the node until you pay to reopen it.
          restart: this.run ? undefined : () => {
            if (g.mission && this.tutorial) this.tutorial.playMission(g.mission.index, 'restart');
            else this.startGame(g.setup, { scenario: g.rec?.scenario, seat: g.human >= 0 ? g.human : undefined, goal: true }, 'restart');
          },
          // Leaving a campaign battle is a retreat: it counts as a loss.
          quit: () => {
            if (!this.campaign?.retreat()) this.showMenu();
          },
          quitLabel: this.run ? 'Retreat (counts as a loss)' : undefined,
          // Resignation (#291): skirmish only; a campaign battle retreats, a tutorial mission restarts.
          more: this.run || g.mission || !canResign(g) ? undefined : [{
            label: RESIGN_LABEL,
            on: () => this.setModal(resignCard(() => {
              this.togglePause();
              resign(g);
            }, () => this.setModal(menu()))),
          }],
          audio: this.sfx,
          session: g.session,
          tutorial: !!g.mission,
          // Who's on your team (#74), in a team match.
          teams: teamLayout(g.world, g.human).team ? teamsList(g.world, g.human, this.hud?.names) : undefined,
        });
      this.setModal(menu());
    }
  }

  private toggleMute(): void {
    this.sfx.setMuted(!this.sfx.muted);
    this.hud?.setMuted(this.sfx.muted);
  }

  /** A phone keeps its screen on while a room match is under way (#193). */
  private syncAwake(): void {
    this.awake.set(!!this.match && !this.endShown && isMobile());
  }

  /**
   * The room traffic this page saw (#216), oldest first, with where finding
   * the host stands now. In the console: `copy(swarm.netLog())`.
   */
  netLog(): string {
    return this.net?.netLog() ?? netLog(null, null);
  }

  /** Dev, or `?debug` (#193): the longest and 95th-percentile gaps between world steps since the last call, ms. */
  turnGaps(): { max: number; p95: number; steps: number } {
    return this.steps.take();
  }

  private showEnd(): void {
    const g = this.game!;
    this.endShown = true;
    this.syncAwake();
    // the match is over: nothing left to pick up (#191)
    this.net?.matchOver();
    this.input.enabled = false;
    this.input.reset();
    const won = g.result === 'victory';
    if (this.campaign?.showEnd(won)) return;
    if (this.tutorial?.showEnd(g, won)) return;
    if (this.net?.showEnd(g, won)) return;
    this.withPart(this.endPart, (m) =>
      this.setModal(
        m.endScreen(g.world, g.human, won, {
          rematch: () => {
            this.startGame(g.setup, { scenario: g.rec?.scenario, seat: g.human >= 0 ? g.human : undefined, quick: this.quick });
          },
          newMap: () => {
            const q = this.quick;
            this.startGame(q !== null ? randomSetup(q) : buildSetup(loadPrefs(), randomSeed()), { quick: q });
          },
          quit: () => this.showMenu(),
        }),
      ),
    );
  }

  /**
   * Store the current match's recording. `final` marks it saved, so a match
   * that already ended isn't saved again as quit.
   */
  private saveRec(reason: EndReason, final: boolean): void {
    const g = this.game;
    if (!g?.rec || this.recSaved) return;
    const log = g.session.log;
    // A match left within seconds with no orders tells us nothing.
    if (!log.length && g.world.tick < 15 * TICK_HZ) return;
    const net = this.net;
    const names = net?.room ? Object.fromEntries(g.setup.players.map((p) => [p.faction, net.seatName(p.faction)])) : undefined;
    void saveRecording(recordSession(g.rec, g.session, reason, names));
    if (final) this.recSaved = true;
  }

  // ---- frame loop --------------------------------------------------------

  private loop(t: number): void {
    const dt = Math.min(0.1, this.last ? (t - this.last) / 1000 : 0);
    this.overlay.begin(t, this.last, dt);
    this.last = t;
    this.time += dt;

    if (this.renderer.resize()) {
      this.camera.setView(this.renderer.width, this.renderer.height);
      if (!this.game) this.camera.fit();
    }

    const r = this.renderer;
    r.beginFrame();
    this.frame++;

    this.net?.update();
    if (this.game) {
      const g = this.game;
      this.input.update(dt);
      this.match?.update();
      g.update(dt, this.time);
      this.steps.record(g.world.tick);
      this.net?.ui.updateMenu();
      if (g.result) this.saveRec(g.result, true);
      // Decided (#266): saved now, as the debrief waits out the victory pause.
      this.campaign?.frame(g);
      this.hud?.update(g, dt);
      this.hud?.syncPending(g);
      this.net?.ui.frame(g);
      this.applyInsets();
      this.tutorial?.updateDemo(g, dt);
      g.render(this.time);
      if (g.result && !this.endShown && this.time - g.resultTime > 1.6) this.showEnd();
    } else if (this.demo && this.covered) {
      // Hidden under a covering modal (ui/common/cover.ts): keep the score going, but don't step or draw the battle.
      this.sfx.update(dt, this.demo.world, -1, 'menu');
    } else if (this.demo) {
      const d = this.demo;
      d.update(dt);
      const w = d.world;
      for (let k = 0; k < w.deaths.length; k += 4) {
        this.particles.burst(w.deaths[k], w.deaths[k + 1], FACTION_RGB[w.deaths[k + 2]], 3, 45, 2, 0.45);
        this.sfx.death(w.deaths[k], w.deaths[k + 1], w.deaths[k + 2]);
      }
      w.deaths.length = 0;
      this.sfx.update(dt, w, -1, 'menu');
      w.fx.length = 0;
      if (w.over || w.tick > 30 * 60 * 6) this.startDemo();
      // slow cinematic drift
      this.camera.zoom = this.camera.fitZoom * 1.12;
      this.camera.cx = w.width / 2 + Math.sin(this.time * 0.05) * w.width * 0.05;
      this.camera.cy = w.height / 2 + Math.cos(this.time * 0.04) * w.height * 0.04;
      // One opts object for every demo frame (#313).
      const o = this.demoScene;
      o.alpha = d.alpha;
      o.time = this.time;
      o.frame = this.frame;
      o.turn = this.camera.turn;
      // the menu's battle is nobody's: player colours, whatever the last match used (#410)
      paintPlayers();
      drawWorld(r, w, o);
    }

    // Under a covering modal the canvas keeps its last frame: nothing new to show.
    if (!this.covered) {
      this.particles.update(dt);
      this.rings.update(dt);
      this.particles.draw(r);
      this.rings.draw(r);
      this.camera.update(dt, this.time);
      if (this.game) this.hud?.placeYou(this.game);
      r.draw(this.camera, this.time);
    }

    const sess = this.game?.session ?? this.demo;
    this.overlay.end(dt, sess, this.game?.world ?? this.demo?.world);

    requestAnimationFrame((tt) => this.loop(tt));
  }
}

try {
  const app = new App();
  // Handy for poking at state from the console during development.
  if (import.meta.env.DEV) exposeApp(app);
  app.start();
} catch (err) {
  const ui = document.getElementById('ui')!;
  // escaped (#317): an error's message can carry markup
  ui.innerHTML = `<div class="screen modal"><div class="card"><h2>Can't start SWARM</h2><p>${esc(String((err as Error)?.message ?? err))}</p><p>This game needs a browser with WebGL2.</p></div></div>`;
  console.error(err);
}
