import './style.css';
import { teamLayout, teamsList } from './ui/teams';
import { AudioEngine } from './audio/engine';
import { FACTION_HEX, FACTION_RGB } from './content/factions';
import { GameView, type Services } from './game/gameView';
import type { EndReason, Recording } from './game/recording';
import { downloadJson, recordingEnabled, saveRecording } from './game/recordStore';
import { LocalSession } from './game/session';
import { ordinal } from './game/standing';
import { loadProgress, MISSIONS, MissionRun, nextMission, saveProgress } from './game/tutorial';
import { TutorialFlow } from './app/tutorial';
import { RoomLifecycle, type MatchUi } from './app/room/lifecycle';
import { CampaignFlow } from './app/campaign';
import { InputController } from './input/controller';
import { Camera } from './render/camera';
import { Particles, Rings } from './render/particles';
import { Renderer } from './render/renderer';
import { drawWorld, type SceneOpts } from './render/scene';
import { PERSONALITIES } from './sim/ai/bot';
import { NEUTRAL, TICK_HZ } from './sim/constants';
import type { MatchSetup } from './sim/setup';
import { battleType, briefingFor, briefsSeen, markBriefSeen } from './campaign/briefings';
import { listRuns } from './campaign/store';
import { Hud } from './ui/hud';
import { ScreenAwake } from './ui/common/wakeLock';
import { initUiMode, isMobile, markMobileNoticeSeen, setUiMode, shouldShowMobileNotice } from './ui/common/mobile';
import { canResign, resign, resignCard, resignText, RESIGN_LABEL } from './ui/resign';
import { leaveConfirm, LEAVE_ROOM, netMenuSpec, type NetMenuId } from './ui/roomExit';
import { buildSetup, campaignMenu, randomSetup, skirmishMenu, endScreen, howToPlay, loadPrefs, mainMenu, menuCard, mobileNotice, NEXT_STEP_TEXT, pauseMenu, quickSetup, randomSeed, settingsScreen, skirmishSetup, type SuggestedMatch } from './ui/screens';
import type { DesyncReport } from './net/desync';
import type { HostLobby } from './net/lobby';
import { DELAY_BAD_MS, DELAY_WARN_MS } from './ui/hud';
import { formatTime } from './ui/common/format';
import { disposeNode, esc } from './ui/common/dom';
import { coversDemo } from './ui/cover';
import { Fader } from './ui/common/fade';
import type { AppState, StartOpts } from './app/context';
import { devStart, exposeApp, lagLink, PerfOverlay, showPlaytests, StepTimer, type DevContext } from './app/dev';

class App implements DevContext, MatchUi {
  private canvas = document.getElementById('game') as HTMLCanvasElement;
  readonly ui = document.getElementById('ui') as HTMLDivElement;
  readonly renderer: Renderer;
  readonly camera = new Camera();
  private particles = new Particles();
  private rings = new Rings();
  readonly sfx = new AudioEngine();
  readonly input: InputController;
  /** dev: the fps and audio overlay, and the gaps between world steps (app/dev) */
  readonly overlay = new PerfOverlay(document.getElementById('perf') as HTMLDivElement, this.sfx);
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
  /** the tutorial's menu, missions and ghost cursor (app/tutorial.ts) */
  /** the procedural campaign: run hub, map, battles and debrief (app/campaign.ts) */
  readonly campaign = new CampaignFlow(this, { showCampaign: () => this.showCampaign(), playtests: () => showPlaytests(this) });
  /** the multiplayer room this tab is in, and its lobby (app/room/lifecycle.ts) */
  private readonly net: RoomLifecycle = new RoomLifecycle(this, { startDemo: () => this.startDemo(), syncAwake: () => this.syncAwake() }, this);
  private readonly tutorial = new TutorialFlow(this, { showCampaign: () => this.showCampaign(), playSuggested: (kind) => this.playSuggested(kind) });

  /** the pause menu in a networked match: opened by us, or because the host paused */
  private netMenu: 'user' | 'pause' | null = null;
  private netNote: HTMLElement | null = null;
  /** the pause menu's player table, and the latency report it last showed (#161) */
  private netPlayers: HTMLElement | null = null;
  private shownLat: unknown = null;
  /** background battle behind the menus */
  private demo: LocalSession | null = null;
  private screen: HTMLElement | null = null;
  private modal: HTMLElement | null = null;
  /** the resume countdown's last second shown, for its tick (#198) */
  private resumeShown = -1;
  /** the desync card (#165), while the match is halted for one */
  private desyncView: { el: HTMLDivElement; detail: (text: string) => void; canResync: (on: boolean) => void } | null = null;
  /** the host's word on the last desync, which may come before the halt does */
  private desyncNote: { tick: number; text: string } | null = null;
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
  private readonly demoScene: SceneOpts = { alpha: 0, time: 0, frame: 0, selected: null, selectedNests: new Set(), hoverNest: -1, human: -1, warlord: null, bloom: null, allies: null };

  constructor() {
    this.renderer = new Renderer(this.canvas);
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
      if (hidden) this.campaign.pageHidden();
      // Hidden, the music can't keep time: sleep, and wake (or recover from an interruption) on return.
      this.sfx.setHidden(hidden);
      // In a room match, a hidden page's seat is away at once (#164); back, it's ours again. A phone that runs
      // the match hands that on as it goes (#193): hidden, it freezes
      this.match?.setHidden(hidden);
      // the browser let go of the screen's wake lock when the page hid (#193)
      if (!hidden) this.awake.shown();
    });
    // The browser is about to freeze the page (Page Lifecycle, #193): whoever ranks next runs the match from here.
    document.addEventListener('freeze', () => this.net.freeze());
    // Closing the page while hosting: hand hosting to the next player first (#166).
    window.addEventListener('pagehide', (e) => {
      if (e.persisted) return;
      this.net.pageHide();
    });
    window.addEventListener('keydown', (e) => {
      this.sfx.unlock();
      const rec = this.game?.rec;
      if (rec) rec.source = 'key';
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'm' || e.key === 'M') this.toggleMute();
      if (e.key === '`') this.overlay.show = !this.overlay.show;
    });
  }

  start(): void {
    initUiMode();
    this.renderer.resize();
    this.camera.setView(this.renderer.width, this.renderer.height);
    const q = new URLSearchParams(location.search);
    // Dev: poke at the running app from the console.
    if (q.has('debug')) {
      exposeApp(this);
      this.steps.on = true;
    }
    // Dev flags (?bench, ?maps, ?playtest…) open a test scene instead of the menu.
    if (!devStart(this, q)) {
      this.showMenu();
      // a room link: straight into that room
      this.net.joinFromHash();
    }
    // a room link opened in a tab that already has the game: only the hash changes
    window.addEventListener('hashchange', () => this.net.joinFromHash());
    requestAnimationFrame((t) => this.loop(t));
  }

  // ---- screens -----------------------------------------------------------

  setScreen(s: HTMLElement | null): void {
    // Let the old screen go first (#386): its observers and key listeners.
    if (this.screen && this.screen !== s) disposeNode(this.screen);
    this.screen?.remove();
    this.screen = s;
    if (s) this.ui.appendChild(s);
  }

  setModal(m: HTMLElement | null): void {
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
    this.net.closeRoom();
    this.startDemo();
    this.sfx.useTheme(null);
    this.setModal(null);
    const menu = mainMenu({
      skirmish: () => this.showSkirmish(),
      multiplayer: () => void this.net.showMultiplayer(),
      campaign: () => this.showCampaign(),
      howto: () => this.setModal(howToPlay(() => this.setModal(null))),
      settings: () => this.setModal(settingsScreen(this.sfx, () => this.setModal(null))),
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
            this.tutorial.briefMission(0);
          },
        },
        { label: 'Not now', on: dismiss({ offered: true }) },
      ]);
      return c;
    }
    if (!p.graduated && p.done.length > 0) {
      const i = nextMission(p);
      const c = menuCard(`<b>Continue the tutorial:</b> mission ${i + 1} of ${MISSIONS.length}, ${MISSIONS[i].title}.`, [
        { label: 'Continue', primary: true, on: () => this.tutorial.briefMission(i) },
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
                { label: 'Rematch Normal', primary: true, on: () => this.tutorial.briefMission(MISSIONS.length - 1) },
                { label: '1v1 vs Beginner', on: () => this.playSuggested('beginner1v1') },
                { label: '1v1 vs Easy', on: () => this.playSuggested('easy1v1') },
              ]
            : [{ label: 'Play the 1v1', primary: true, on: () => this.tutorial.briefMission(MISSIONS.length - 1) }];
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
    this.setModal(
      campaignMenu(loadProgress(), listRuns().length, {
        tutorial: () => this.tutorial.showTutorial(),
        run: () => this.campaign.showRunHub(),
        back: () => this.setModal(null),
      }),
    );
  }

  private showSkirmish(): void {
    this.setModal(
      skirmishMenu({
        quick: (difficulty) => {
          const setup = randomSetup(difficulty);
          if (lagLink()) return void this.net.startLagged(setup);
          this.startGame(setup);
          this.quick = difficulty;
        },
        custom: () => this.showSetup(),
        back: () => this.setModal(null),
      }),
    );
  }

  private showSetup(): void {
    this.setModal(skirmishSetup((setup, scenario) => (lagLink() ? void this.net.startLagged(setup, scenario) : this.startGame(setup, { scenario })), () => this.showSkirmish()));
  }

  // ---- networked pause menu (#162): only the host stops the match --------

  private toggleNetMenu(): void {
    const g = this.game;
    const m = this.match;
    if (!g || !m) return;
    // only the host stops the match, and not once out of it (#183)
    const pauses = m.host && !g.spectating;
    if (this.netMenu) {
      if (pauses) g.session.setPaused(false);
      this.closeNetMenu();
      return;
    }
    if (pauses) g.session.setPaused(true);
    this.openNetMenu('user');
  }

  /** Players' games stopped matching (#165): the match halted for everyone; say so, and what can be done. */
  showDesync(tick: number): void {
    const mp = this.net.mp, m = this.match, g = this.game;
    if (!mp || !m || !g) return;
    this.netMenu = null;
    this.netNote = null;
    this.netPlayers = null;
    this.input.enabled = false;
    this.input.reset();
    const card = mp.desyncCard({
      when: formatTime(tick),
      host: m.host,
      download: () => this.downloadDesync(tick),
      // done here when we run the match; else asked of whoever does, and the card goes once turns flow (#190)
      resync: () => {
        if (m.requestResync()) this.closeDesync();
      },
      resume: () => {
        g.session.setPaused(false);
        this.closeDesync();
      },
      leave: () => this.leaveMatch(),
    });
    this.desyncView = card;
    this.setModal(card.el);
    const r = m.desyncReport;
    if (r?.tick === tick) this.desyncDetail(r);
    if (this.desyncNote?.tick === tick) card.detail(`First difference: ${this.desyncNote.text}`);
  }

  /** The host's findings, on its desync card. */
  desyncDetail(r: DesyncReport): void {
    const v = this.desyncView;
    if (!v) return;
    const who = r.odd.length < Object.keys(r.hashes).length ? ` Out of step: ${r.odd.map((s) => this.net.seatName(s)).join(', ')}.` : ' No majority to tell who is out of step.';
    v.detail(r.first ? `First difference: ${r.first}.${who}` : r.ref < 0 ? `No game to compare with came in.${who}` : `No field differs, only the hash.${who}`);
    v.canResync(r.ref >= 0);
  }

  private closeDesync(): void {
    if (!this.desyncView) return;
    this.desyncView = null;
    this.setModal(null);
    this.input.enabled = true;
  }

  /** Everything needed to see this desync again, as a file (#165). Anyone's has the whole match, unless they rejoined from a snapshot (#316). */
  private downloadDesync(tick: number): void {
    const mp = this.net.mp, m = this.match, g = this.game;
    if (!mp || !m || !g) return;
    const s = m.session;
    const r = m.desyncReport;
    const own = s.keptSnap(tick);
    const ownHash = s.hashLog.find(([t]) => t === tick)?.[1];
    const report =
      r && r.tick === tick
        ? r
        : { tick, hashes: ownHash === undefined ? {} : { [g.human]: ownHash }, odd: [], snaps: new Map(own ? [[g.human, own]] : []), diffs: {} };
    // the whole match's record is with whoever runs it (#190), not the host
    const reported = m.runner ? m.reportedHashes() : { [g.human]: s.hashLog.slice() };
    // the turns themselves are only held a few minutes (#316): the record has the whole match
    const turns = mp.recordTurns(s.logFrom, s.world.tick, s.log, s.ctrlLog);
    downloadJson(`swarm-desync-${tick}.json`, mp.buildBundle({ setup: g.setup, seat: g.human, host: m.runner, report, reported, turns }));
  }

  /**
   * A networked match is paused (not halted by a desync) and no menu shows
   * it: the resume's countdown for everyone, with a tick each second, or who
   * paused it. Null when it isn't paused.
   */
  private pauseLine(g: GameView): string | null {
    const m = this.match;
    const st = m?.session.status;
    if (!m || !g.session.paused || this.netMenu || this.desyncView || (st?.paused && st.by < 0)) {
      this.resumeShown = -1;
      return null;
    }
    if (st?.paused && st.resumeIn >= 0) {
      const n = Math.max(1, Math.ceil((st.resumeIn - (performance.now() - st.at)) / 1000));
      if (n !== this.resumeShown) this.sfx.countTick(n);
      this.resumeShown = n;
      return `Resuming in ${n}…`;
    }
    this.resumeShown = -1;
    return m.host ? 'Resuming…' : 'The host paused the match.';
  }

  /** The line that stays on screen while you watch after your defeat (#183). */
  private updateBanner(g: GameView): void {
    const h = this.hud;
    if (!h) return;
    // first: nobody at all, the match saved (#191); then no host to be had, rejoining or not; there's a way out
    if (this.net.lostTouch && !g.result) {
      const text = this.net.saveFailed ? 'Lost touch with everyone. Reconnecting… (couldn’t save this match)' : 'Lost touch with everyone. Reconnecting… Your match is saved: open the room link again to pick it up.';
      return h.banner(text, [{ label: LEAVE_ROOM, on: () => this.net.leaveRoom() }]);
    }
    if (this.net.stalled && !g.result) return h.banner('Lost touch with the host. Finding a new one…', [{ label: LEAVE_ROOM, on: () => this.net.leaveRoom() }]);
    // paused with the menu closed: say so, and count down a resume, so it never looks like a hang (#198)
    const pause = this.pauseLine(g);
    if (pause) return h.banner(pause);
    if (g.session.syncing) return h.banner('Rejoining the match…');
    if (g.session.seatBot) this.net.ownBot = true; // back from a reload with a bot in our seat: no control entry said so
    if (g.session.seatBot && !g.spectating && !g.result) return h.banner('An Easy bot is playing for you. Taking your seat back…');
    if (!g.spectating || g.result) return h.banner(null);
    const p = g.placing;
    h.banner(`You've been defeated${p ? ` · ${ordinal(p.place)} of ${p.of}` : ''}. Watching the rest of the match.`, [{ label: LEAVE_ROOM, on: () => this.askLeave('watching') }]);
  }

  /**
   * Leave a room match. Whoever runs it hands that on to the next player
   * first (#166), so the match goes on without them; the handoff gets a
   * moment to go out before the connection closes. A host who doesn't run
   * it just goes: whoever does becomes host (#190).
   */
  private leaveMatch(): void {
    const m = this.match;
    if (!m?.runner || this.game?.world.over) return this.net.leaveRoom();
    if (m.handOff()) {
      this.input.enabled = false;
      setTimeout(() => this.net.leaveRoom(), 150);
      return;
    }
    // nobody can take over right now (the others are hidden, or still rejoining): say what leaving does
    if (m.livePeers().length === 0) return this.net.leaveRoom();
    this.confirmNet({ title: 'Leave the match?', text: 'Nobody can take over hosting right now, so leaving ends the match for everyone else. To stop it and keep the room, use End match instead.', yes: 'Leave and end it' }, () => this.net.leaveRoom());
  }

  /**
   * Ask before leaving a room mid-match (#292): from the pause menu, or the
   * banner while watching after a defeat; no goes back to where it came from.
   */
  private askLeave(where: 'match' | 'watching'): void {
    const m = this.match;
    // running it with nobody able to take over: leaveMatch asks its own question ("Leave and end it"), so don't ask twice
    if (m?.runner && !this.game?.world.over && m.livePeers().length > 0 && m.successorSeat() < 0) return this.leaveMatch();
    const next = m?.host ? this.nextHostSeat() : -1;
    const back = where === 'match' ? undefined : () => this.closeNetMenu();
    this.confirmNet(leaveConfirm(where, next >= 0 ? this.net.seatName(next) : undefined), () => this.leaveMatch(), back);
  }

  /** Who'd be host if we left now (#190): whoever runs the match, or if that's us, who'd run it next. */
  private nextHostSeat(): number {
    const m = this.match;
    if (!m) return -1;
    return m.runner ? m.successorSeat() : m.leaderSeat;
  }

  /** Host (#183): stop the match for everyone and bring them back to the room, to change settings or let someone in. */
  private endMatch(): void {
    this.confirmNet({ title: 'End the match for everyone?', text: 'Everyone goes back to the room, where you can change the settings or let someone new join, then start again.', yes: 'End match' }, () => this.net.backToRoom());
  }

  /** Host (#183): the same room and settings, from the start. */
  private restartMatch(): void {
    this.confirmNet({ title: 'Restart the match for everyone?', text: 'Same room, same settings, from the start.', yes: 'Restart' }, () => {
      this.net.backToRoom(true);
      (this.net.room?.lobby as HostLobby | null)?.start();
    });
  }

  /** A yes/no card over the match; no goes `back` (by default, to the menu it came from). */
  confirmNet(c: { title: string; text: string; yes: string; no?: string }, on: () => void, back?: () => void): void {
    if (!this.net.mp || !this.game) return;
    // back to the same kind of menu: a guest's 'pause' menu still closes itself when the host resumes (#292)
    const kind = this.netMenu ?? 'user';
    back ??= () => this.openNetMenu(kind === 'pause' && this.game?.session.paused ? 'pause' : 'user');
    // over the end screen there's no menu to go back to (#292): nothing to mark as open
    if (!this.endShown) this.netMenu = 'user';
    this.netNote = null;
    this.netPlayers = null;
    this.input.enabled = false;
    this.setModal(
      this.net.mp.messageCard(c.title, c.text, [
        { label: c.yes, primary: true, on },
        { label: c.no ?? 'Back', on: back },
      ]),
    );
  }

  private openNetMenu(kind: 'user' | 'pause'): void {
    const g = this.game!;
    const host = !!this.match?.host;
    const pauses = host && !g.spectating;
    this.netMenu = kind;
    this.input.enabled = false;
    this.input.reset();
    const on: Record<NetMenuId, () => void> = {
      // Resignation (#291): out now, then watch; the last human out ends the match.
      resign: () => this.confirmNet({ title: 'Resign?', text: resignText(true), yes: RESIGN_LABEL }, () => {
        this.toggleNetMenu();
        resign(g);
      }),
      // it's the room you leave, not just the match (#292): say so, and ask
      leave: () => this.askLeave('match'),
      // the host can stop or restart the match without leaving the room (#183)
      restart: () => this.restartMatch(),
      end: () => this.endMatch(),
    };
    // playing buttons for everyone, then the host's in a group of their own (#292)
    const spec = netMenuSpec(host, canResign(g), RESIGN_LABEL);
    const buttons = (bs: typeof spec.main) => bs.map((b) => ({ label: b.label, on: on[b.id] }));
    const m = pauseMenu({
      title: pauses || g.session.paused ? 'Paused' : 'Menu',
      note: ' ',
      resume: () => this.toggleNetMenu(),
      resumeLabel: pauses ? 'Resume' : 'Back to the match',
      more: buttons(spec.main),
      hosting: buttons(spec.hosting),
      audio: this.sfx,
      teams: teamLayout(g.world, g.human).team ? teamsList(g.world, g.human) : undefined,
      players: '<div class="players"></div>',
    });
    this.netNote = m.querySelector('.note');
    this.netPlayers = m.querySelector('.players');
    this.shownLat = null;
    this.setModal(m);
    this.updateNetNote();
  }

  private closeNetMenu(): void {
    this.netMenu = null;
    this.netNote = null;
    this.netPlayers = null;
    this.setModal(null);
    this.input.enabled = true;
  }

  /** The host paused or resumed: guests' menus follow. */
  netPaused(paused: boolean): void {
    if (!this.game || this.match?.host) return;
    if (paused && !this.netMenu) this.openNetMenu('pause');
    else if (!paused && this.netMenu === 'pause') this.closeNetMenu();
  }

  private updateNetNote(): void {
    const n = this.netNote;
    const g = this.game;
    if (!n || !g) return;
    const host = !!this.match?.host;
    const st = this.match?.session.status ?? null;
    const since = st ? performance.now() - st.at : 0;
    const secs = (ms: number) => formatTime(Math.max(0, Math.ceil((ms - since) / 1000)) * TICK_HZ);
    let text: string;
    if (g.session.paused) {
      if (st?.paused && st.by < 0) text = 'Stopped: players’ games stopped matching.';
      else if (st?.paused && st.resumeIn >= 0) text = `Resuming in ${Math.max(1, Math.ceil((st.resumeIn - since) / 1000))}…`;
      else if (st?.paused) text = `${host ? 'The match is paused for everyone' : 'The host paused the match'}. It resumes by itself in ${secs(st.auto)}.`;
      else text = host ? 'The match is paused for everyone.' : 'The host paused the match.';
    } else if (g.spectating) text = 'You’re out. The match keeps going while this menu is open.';
    else text = host ? 'Pausing…' : 'The match keeps going while this menu is open.';
    if (n.textContent !== text) n.textContent = text;
    n.hidden = false;
    const lat = this.match?.session.lat;
    if (this.netPlayers && lat && lat !== this.shownLat) {
      this.shownLat = lat;
      this.netPlayers.innerHTML = this.playersHtml();
    }
  }

  /** Everyone in the match: who, connected or not, round trip and how long their orders take (#161). */
  private playersHtml(): string {
    const lat = this.match?.session.lat ?? [];
    if (!lat.length) return '<p class="hint">Measuring…</p>';
    const me = this.game?.human;
    // the host, and who runs the match when that's someone else (#190): round trips are to them
    const owner = this.match?.ownerSeat ?? -1;
    const runs = this.match?.leaderSeat ?? -1;
    const role = (seat: number) =>
      (seat === owner ? ' <small class="role">host</small>' : '') + (seat === runs && runs !== owner ? ' <small class="role" title="Their browser keeps the match’s clock: they’re best placed to keep everyone’s delay down.">runs the match</small>' : '');
    const rows = lat.map((r) => {
      const tag = r.state === 'away' ? ' <small>away</small>' : r.state === 'bot' ? ' <small>bot playing</small>' : r.state === 'spectating' ? ' <small>watching</small>' : '';
      const cls = r.delay >= DELAY_BAD_MS ? 'bad' : r.delay >= DELAY_WARN_MS ? 'warn' : '';
      // what the delay is made of (#198): the network, the turn it's scheduled for, evening out PvP, smoothing out jitter
      const tick = 1000 / TICK_HZ;
      const ms = (ticks: number) => Math.round(ticks * tick);
      const parts = `${r.rtt} ms network + ${ms(r.d - r.hold)} ms scheduling + ${ms(r.buffer)} ms smoothing${r.hold ? ` + ${ms(r.hold)} ms evening out (PvP)` : ''}`;
      return `<tr><td><i style="background:${FACTION_HEX[r.seat]}"></i>${esc(this.net.seatName(r.seat))}${r.seat === me ? ' (you)' : ''}${role(r.seat)}${tag}</td><td>${r.rtt} ms</td><td class="${cls}" title="${parts}">${r.delay} ms</td></tr>`;
    });
    // phones can't hover: say what our own delay is made of under the table
    const mine = lat.find((r) => r.seat === me);
    const tick = 1000 / TICK_HZ;
    const why = mine
      ? `<p class="hint lat-why">Your orders: ${mine.rtt} ms network, ${Math.round((mine.d - mine.hold) * tick)} ms scheduling, ${Math.round(mine.buffer * tick)} ms smoothing${mine.hold ? `, ${Math.round(mine.hold * tick)} ms evening out with a slower rival` : ''}.</p>`
      : '';
    return `<table class="lat"><thead><tr><th></th><th title="To whoever runs the match">Round trip</th><th>Order delay</th></tr></thead><tbody>${rows.join('')}</tbody></table>${why}`;
  }

  // ---- MatchUi: what the room lifecycle asks of the in-match UI (app/room/lifecycle.ts) ----

  leaderChanged(): void {
    if (this.netPlayers) this.netPlayers.innerHTML = this.playersHtml();
  }

  ownerChanged(): void {
    const halted = this.match?.session.halted ?? -1;
    if (this.desyncView && halted >= 0) this.showDesync(halted);
  }

  desyncNoted(tick: number, text: string): void {
    this.desyncNote = { tick, text };
    this.desyncView?.detail(`First difference: ${text}`);
  }

  dropMenu(): void {
    this.netMenu = null;
  }

  private startDemo(): void {
    const n = 4;
    const seed = (Math.random() * 2 ** 32) >>> 0;
    const setup: MatchSetup = {
      seed,
      size: 'medium',
      terrain: 'standard',
      events: 'normal',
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
    this.endGame(prevEnd);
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
    this.quick = null;
    this.run = null;
    const record = opts.record !== false && recordingEnabled();
    this.game = new GameView(setup, this.services, record ? { scenario: opts.scenario, mobile: isMobile() } : null, { seat: opts.seat, session: this.match?.session, spectate: !!(this.match && this.net.room) });
    this.net.matchStarted();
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
      nearest: () => this.game?.toNearestNest(),
      pause: () => this.togglePause(),
      mute: () => this.toggleMute(),
      fortify: () => this.game?.startAim('fortify'),
      barrage: () => this.game?.startAim('barrage'),
      blink: () => this.game?.startAim('blink'),
      lockdown: () => this.game?.startAim('lockdown'),
      skip: () => this.tutorial.skipMission(),
      go: () => this.game?.skipRead(),
      next: () => this.game?.nextStep(),
    });
    this.hud.setMuted(this.sfx.muted);
    if (this.net.room) this.hud.names = (f) => this.net.seatName(f);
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
          ? `♛ Stronghold: take ${this.net.seatName(holder)}'s citadel to win`
          : (w.siege?.defenders.length ?? 1) > 1
            ? 'Hold the line together: keep every capital until the clock runs out'
            : 'Hold the line: keep your capital until the clock runs out';
    this.hud?.toast(text, type === 'stronghold' ? FACTION_HEX[holder] : '#ffd166');
    // seen apart from the campaign's: its briefings name the warlord, and a skirmish's mustn't use them up
    const seen = `skirmish:${type}`;
    if (g.session.net || g.human < 0 || briefsSeen().includes(seen)) return;
    const m = briefingFor(w, type === 'stronghold' ? 'conquest' : type);
    if (!m) return;
    g.briefing = new MissionRun(m, 0);
    g.onGuideEnd = () => markBriefSeen(seen);
  }

  endGame(reason: EndReason = 'quit'): void {
    this.saveRec(reason, true);
    this.match?.close();
    this.match = null;
    this.endEl = null;
    this.syncAwake();
    this.net.endGame();
    this.desyncView = null;
    this.desyncNote = null;
    this.netMenu = null;
    this.netNote = null;
    this.netPlayers = null;
    this.tutorial.endGame();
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
    if (this.match && this.net.room) return this.toggleNetMenu();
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
            if (g.mission) this.tutorial.playMission(g.mission.index, 'restart');
            else this.startGame(g.setup, { scenario: g.rec?.scenario, seat: g.human >= 0 ? g.human : undefined, goal: true }, 'restart');
          },
          // Leaving a campaign battle is a retreat: it counts as a loss.
          quit: () => {
            if (!this.campaign.retreat()) this.showMenu();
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
          // Who's on your team (#74), in a team match.
          teams: teamLayout(g.world, g.human).team ? teamsList(g.world, g.human) : undefined,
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
    return this.net.netLog();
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
    this.net.matchOver();
    this.input.enabled = false;
    this.input.reset();
    const won = g.result === 'victory';
    if (this.campaign.showEnd(won)) return;
    if (this.tutorial.showEnd(g, won)) return;
    if (this.net.showEnd(g, won)) return;
    this.setModal(
      endScreen(g.world, g.human, g.result === 'victory', {
        rematch: () => {
          const q = this.quick;
          this.startGame(g.setup, { scenario: g.rec?.scenario, seat: g.human >= 0 ? g.human : undefined });
          this.quick = q;
        },
        newMap: () => {
          const q = this.quick;
          this.startGame(q !== null ? randomSetup(q) : buildSetup(loadPrefs(), randomSeed()));
          this.quick = q;
        },
        quit: () => this.showMenu(),
      }),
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
    const ctrl = 'ctrlLog' in g.session ? (g.session.ctrlLog as Recording['ctrl']) : undefined;
    void saveRecording(g.rec.finish(g.world, log, reason, ctrl));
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

    this.net.update();
    if (this.game) {
      const g = this.game;
      this.input.update(dt);
      this.match?.update();
      g.update(dt, this.time);
      this.steps.record(g.world.tick);
      // the host resumed: guests' pause menus give way to the countdown over the map (#198)
      if (this.netMenu === 'pause' && (this.match?.session.status?.resumeIn ?? -1) >= 0) this.closeNetMenu();
      if (this.netMenu) this.updateNetNote();
      if (g.result) this.saveRec(g.result, true);
      // Decided (#266): saved now, as the debrief waits out the victory pause.
      this.campaign.frame(g);
      this.hud?.update(g, dt);
      this.hud?.syncPending(g);
      this.updateBanner(g);
      // resynced or resumed: turns flow again, so the card goes (#165)
      if (this.desyncView && !g.session.paused) this.closeDesync();
      this.applyInsets();
      this.tutorial.updateDemo(g, dt);
      g.render(this.time);
      if (g.result && !this.endShown && this.time - g.resultTime > 1.6) this.showEnd();
    } else if (this.demo && this.covered) {
      // Hidden under a covering modal (ui/cover.ts): keep the score going, but don't step or draw the battle.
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
