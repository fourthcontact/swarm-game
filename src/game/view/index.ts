import { echoOrder, onSocket } from './echo';
import type { TraitId } from '../../campaign/warlords';
import { WHITE } from '../../content/factions';
import { MATCH_RGB } from '../../render/palette';
import { SideColours } from './sides';
import { OwnerHover, type OwnerSpot } from './ownerHover';
import { Selection } from '../../input/selection';
import type { Camera } from '../../render/camera';
import type { Particles, Rings } from '../../render/particles';
import type { Renderer } from '../../render/renderer';
import { KEY_RGB, drawWorld, type SceneOpts } from '../../render/scene';
import { isAlly } from '../../ui/hud/teams';
import type { AudioEngine } from '../../audio/engine';
import { ATTUNE, dominationStatus, MAX_LEVEL, MAX_UNITS, TICK_HZ, NEST_NAMES, NEUTRAL, POWER, POWER_NEST, supplyCap, type MatchSetup, type NestPower } from '../../sim/index';
import { barrageLaunch, feedNeed, hasPower, powerBoost, siphonWait, surgeOrderSpend } from '../../sim/commands';
import { orderCost, orderSpend } from '../../sim/powerPrice';
import { inArmy, type Nest, type World } from '../../sim/world';
import { isEmote, pingWait } from '../../sim/pings';
import type { Watch } from './watch';
import { placingOf, type Placing } from '../standing';
import { Recorder, type SelectMethod } from '../replay/recording';
import { nearestNestOrders } from '../nearest';
import { hasAwayRally, rallyHomeOrders } from '../rallyHome';
import { inNova } from '../nova';
import { LocalSession, type OrderFail, type Session } from '../session';
import { applySpeed } from '../speed';
import { drawPending, PendingOrders } from '../pending';
import { Beacon } from '../beacon';
import type { Command } from '../../sim/commands';
import type { Hint, Lock, MissionRun } from '../tutorial';
import { AimMarks } from './aim';
import { BloomFx } from './bloom';
import { Coach } from './coach';
import { Feedback } from './feedback';
import { EdgeMarkers } from './markers';
import type { AlertMarks } from './alertMarks';
import type { GroupMarks } from '../groups/marks';
import { PingBudget, PingMarks, pingAllowed, pingTarget } from './pings';
import { homeOf, MateMarks, tagSpot, type MateSpot, type TagSpot } from './mates';
import { startPickSpot, type StartPickSpot } from './startPick';
import { AllyFlash } from './allyFlash';
import { WarpAim } from './warp';
import { convertSim } from '../../sim/playtest';
import { WallDraw } from './wallDraw';
import type { ConvertUi } from '../../ui/hud/convert';
import { gateAt } from '../../sim/gates';
import { sizeOf } from '../../sim/rules';
import * as sel from './selection';

export { hex } from './feedback';

export interface Services {
  renderer: Renderer;
  camera: Camera;
  particles: Particles;
  rings: Rings;
  sfx: AudioEngine;
  toast(msg: string, color?: string): void;
}

type MatchResult = 'victory' | 'defeat';


/** The local seat (#156): `seat` if it is one of the setup's human seats, else the first human (-1: none). */
export function localSeat(setup: MatchSetup, seat?: number): number {
  if (seat === undefined) return setup.players.find((p) => p.human)?.faction ?? -1;
  if (!setup.players.some((p) => p.human && p.faction === seat)) throw new Error(`GameView: seat ${seat} is not a human seat`);
  return seat;
}

const POWER_LABEL: Partial<Record<Command['t'], string>> = { surge: 'Surge', nova: 'Nova', fortify: 'Fortify', barrage: 'Barrage', blink: 'Blink', lockdown: 'Lockdown', warp: 'Warp', upgrade: 'the upgrade', attune: 'Attune', convert: 'Convert' };

/** What to tell the player when an order did nothing (null: nothing worth a toast). */
export function rejectText(cmd: Command, why: OrderFail, blood: boolean): string | null {
  const what = POWER_LABEL[cmd.t] ?? 'That order';
  switch (why) {
    case 'cost':
      return blood ? `Not enough dots left to pay for ${what}` : `Not enough energy for ${what} by the time it landed`;
    case 'units':
      return 'Those dots were gone before the order landed';
    case 'power':
      return `You lost the nest ${what} needs`;
    case 'locked':
      return `${what} is locked`;
    case 'target':
      if (cmd.t === 'barrage') return 'Barrage: out of range of your nests by the time it landed';
      if (cmd.t === 'lockdown') return 'Lockdown: that nest can’t be locked any more';
      if (cmd.t === 'warp') return 'Warp: a gate end lost its nest by the time it landed';
      return 'That nest isn’t yours any more';
    case 'lost':
      return 'An order didn’t reach the host: try again';
    default:
      // 'upgrade' has its own toast (upgradeFail); 'needless' and 'invalid' aren't news
      return null;
  }
}

/** A match in progress: owns the session, selection and event feedback. */
/** The opening (#235): seconds on the whole map before the zoom in, and settled on home before GO. */
const INTRO_HOLD = 0.4;
const INTRO_SETTLE = 0.5;

export class GameView {
  readonly session: Session;
  /**
   * The local seat (#156): the faction this client plays. With several human
   * seats it is whichever one was passed in; it defaults to the first human.
   * (Named `human` from single-player days.)
   */
  readonly human: number;
  readonly selection = new Selection();
  hoverNest = -1;
  /** a targeted power waiting for a click (touch / HUD buttons) */
  aim: NestPower | null = null;
  /** the last render time (s), for the flash */
  now = 0;
  /** "you are here" on your home nest at the start (#235) */
  private readonly beacon = new Beacon();
  private beaconNest = -1;
  /** orders onto an ally's nest, flashing its chevron (#410) */
  readonly allyFlash = new AllyFlash();
  /** your teammates' homes, marked with you at the start (#410) */
  private readonly mates = new MateMarks();
  /** the opening's zoom in toward home is running (#235) */
  private intro = false;
  /** the world's tick last update, to hear GO as it happens */
  private seenTick = -1;
  /** world position under the cursor, for previews and key casts */
  cursor: [number, number] | null = null;
  /** world units per ~1 css px, for HUD pick radii */
  get zoomForPick(): number {
    return this.s.camera.zoom / this.s.renderer.dpr;
  }
  /** paint-select brush shown at the cursor while Space is held */
  brush: { x: number; y: number; r: number } | null = null;
  result: MatchResult | null = null;
  resultTime = 0;
  /**
   * Out of the match but watching the rest (#183): a room match, where the
   * others play on. Orders are off; clicks inspect instead of selecting.
   */
  spectating = false;
  /** where you finished, once out: 4th of 6 */
  placing: Placing | null = null;
  /** what a spectator last clicked: a nest, or someone's dots */
  inspect: { nest: number } | { owner: number; count: number } | null = null;
  /** watch on after your defeat instead of ending (a room match: the others play on) */
  private readonly watchOnDefeat: boolean;
  /** match recorder (#29), when the player opted in */
  readonly rec: Recorder | null;
  /** tutorial mission being played, if any (#17) */
  mission: MissionRun | null = null;
  /**
   * A campaign battle briefing (#218), if one is showing: tour steps on the
   * coach over a real battle. Ending it (done or skipped) just lets the battle go on.
   */
  briefing: MissionRun | null = null;
  /** the briefing ended, finished or skipped */
  onGuideEnd: (() => void) | null = null;
  /** actions this mission hides */
  locked = new Set<Lock>();
  /** why a locked action is locked, when it isn't the tutorial's "not in this lesson" */
  private lockReason = new Map<Lock, string>();
  /** steps the mission or briefing; its reading pause and hint are read through the getters below */
  private readonly coach: Coach;
  /** edge arrows for what's off screen */
  private readonly markers: EdgeMarkers;
  /** rings, sparks, sounds and toasts for what happened */
  private readonly feedback: Feedback;
  /** the Bloom's nests (#94): their client-side growth and swell */
  private readonly bloom: BloomFx;
  /** the armed power's aim, and the Blink flash */
  private readonly aimMarks: AimMarks;
  /** your team's map pings and flags (#402), and everyone's emotes (#406) */
  readonly pings: PingMarks;
  /** Warp's aim and feedback (#407) */
  readonly warp: WarpAim;
  /** Drawn walls (#534): drawing them, and their art where they're on */
  readonly walls: WallDraw;
  /** Convert's button, badges and art (ui/hud/convert.ts), set once it has loaded; only in matches with it on */
  convert: ConvertUi | null = null;
  /** your nests under attack, and quick defend (#523): a lazy chunk, here a moment after the match starts */
  alerts: AlertMarks | null = null;
  /** your groups' labels (#456), in Tactical matches; with them, a box drag's orders leave rally points alone */
  groups: GroupMarks | null = null;
  /** who the camera follows while you watch (#406): set by the room's UI (a lazy chunk), the first time you watch */
  watch: Watch | null = null;
  private mask = new Uint8Array(MAX_UNITS);
  private spawnSeen: number[] = [];
  private domSecs = -1;
  /** the side the domination countdown counts for */
  private domTeam = -1;
  private siegeSecs = -1;
  private frame = 0;
  /** supply state last frame, to announce hitting the cap once */
  private supplyBlocked = false;
  private supplyNests = 0;
  private supplyToastTick = -1e9;
  /** factions on your team, in a team match (#74); null in free-for-all */
  private allies: Uint8Array | null | undefined;
  // Per-frame scratch, reused so a frame allocates nothing for these (#313).
  private readonly scene: SceneOpts = { alpha: 0, time: 0, frame: 0, selected: null, selectedNests: new Set(), hoverNest: -1, human: -1, warlord: null, bloom: null, allies: null, turn: 0 };
  private readonly pendingOpts: Parameters<typeof drawPending>[3] = { alpha: 0, color: WHITE, time: 0, now: 0, zoom: 1 };
  /** Scratch point for per-frame camera transforms (#379); read it before the next call. */
  private readonly pt = new Float64Array(2);
  /** a campaign warlord in this battle (#66, #100): its units' look, its citadel's marker */
  warlord: { faction: number; trait: TraitId } | null = null;
  constructor(
    readonly setup: MatchSetup,
    readonly s: Services,
    record: { scenario?: string; mobile: boolean } | null = null,
    opts: { seat?: number; session?: Session; spectate?: boolean } = {},
  ) {
    this.watchOnDefeat = !!opts.spectate;
    // a networked match brings its own session (#159); otherwise play locally
    this.session = opts.session ?? new LocalSession(setup, localSeat(setup, opts.seat));
    applySpeed(this.session);
    this.human = this.session.localSeat;
    this.coach = new Coach(s, this.session, () => this.alerts?.looks ?? 0);
    this.markers = new EdgeMarkers(s.camera, s.renderer);
    this.feedback = new Feedback(s);
    this.bloom = new BloomFx(s.particles);
    this.aimMarks = new AimMarks(s.renderer);
    this.pings = new PingMarks(s.camera, s.renderer, s.rings);
    const view = this;
    void import('./alertMarks').then(({ AlertMarks }) => {
      this.alerts = new AlertMarks(s.camera, s.renderer, s.rings, s.sfx, {
        get world() { return view.world; },
        get viewer() { return view.spectating ? (view.watch?.faction ?? -1) : view.result ? -1 : view.human; },
        get spectating() { return view.spectating; },
        get canOrder() { return view.canOrder; },
        unfollow: () => this.watch?.follow(-1),
        order: (cmd) => this.order(cmd),
        get ringDur() { return view.ringDur(); },
      });
    });
    if (this.world.rules.positioning && this.human >= 0)
      void import('../groups/marks').then((m) => m.startGroups(this));
    this.warp = new WarpAim(s, {
      get world() { return view.world; },
      human: this.human,
      order: (cmd, cost) => this.order(cmd, cost),
      // the dots alone (#452): with their nest selected too, its centre would pull the entry onto it
      selectionCenter: () => (this.selection.units.size ? sel.selectionCenter(this.world, this.selection.units, new Set()) : null),
      selected: () => [...this.selection.units],
      get idle() { return view.spectating || view.session.syncing || view.session.seatBot || !!view.result; },
    });
    this.walls = new WallDraw(s, {
      get world() { return view.world; },
      get cursor() { return view.cursor; },
      human: this.human,
      order: (cmd) => this.order(cmd),
      selected: () => this.selection.units,
      get idle() { return view.spectating || view.session.syncing || view.session.seatBot || !!view.result; },
    });
    // Networked, orders take a moment to run: show them on their way (#161).
    if (this.session.net) {
      this.session.onEffect = (id) => void this.pending.take(id);
      this.session.onReject = (id, why) => this.rejected(id, why);
    }
    this.rec = record
      ? new Recorder(setup, this.human, { mobile: record.mobile, touch: matchMedia('(pointer: coarse)').matches, w: innerWidth, h: innerHeight }, record.scenario)
      : null;
    if (this.rec) {
      const rec = this.rec;
      this.session.onIssue = (c) => rec.order(this.world, c);
    }
    // The camera turns the map so your start is bottom or left (#98).
    s.camera.setMap(this.world.width, this.world.height, this.human >= 0 ? this.homePoint() : null);
    s.camera.fit();
    s.particles.clear();
    s.rings.list = [];
    this.paint();
  }

  /** Side colours (#410): you, allies and enemies in three colours, in team matches. */
  readonly sides = new SideColours();
  private paint(): void {
    this.sides.sync(this.world, this.human);
  }

  /** Y (or the switch in the team list): flip between player colours and side colours. */
  toggleSides(): void {
    this.sides.toggle(this.world, this.human, (m, c) => this.s.toast(m, c));
  }

  /** Names on hover (#410): whose dots or nest the cursor is over, for the HUD's tag. */
  private readonly owners = new OwnerHover();
  get ownerAt(): OwnerSpot | null {
    return this.owners.at(this.world, this.cursor, this.human, this.now, this.s.camera, this.s.renderer.dpr);
  }

  get world(): World {
    return this.session.world;
  }

  update(dt: number, time: number): void {
    this.session.update(dt);
    this.pending.expire(this.now);
    for (const e of this.world.fx) if (e.type.startsWith('warp')) this.warp.feedback(e);
    else if (e.type.startsWith('wall')) this.walls.feedback(e);
    this.feedback.drain(this.world, this.human, this.warlord?.faction, this.bloom, this.now);
    this.bloom.update(this.world, dt, time);
    const heard = this.pings.update(this.world, this.human, this.canAnswer);
    // a flag's sound over an emote's (#406): the call matters more than the cheer
    if (heard.length) this.s.sfx.ping([...heard].reverse().find((k) => !isEmote(k)) ?? heard[heard.length - 1]);
    else if (this.pings.answers.length) this.s.sfx.pingAck(this.pings.answers[this.pings.answers.length - 1] > 0);
    this.selection.prune(this.world, this.human);
    this.alerts?.update(time);
    const w = this.world;
    this.rec?.frame(w, this.s.camera, this.session.speed);
    if (!this.result) {
      const me = w.factions[this.human];
      if (w.over) this.finish(w.winnerTeam === w.teamOf[this.human] ? 'victory' : 'defeat', time);
      else if (me?.eliminated && this.watchOnDefeat) this.spectate();
      else if (me?.eliminated) this.finish('defeat', time);
    }
    if (!this.result && !this.spectating) this.checkSupply();
    if (this.spectating) this.watch?.update(w, dt);
    const m = this.coached;
    if (!this.result && m && this.coach.update(m, w, this.human, time)) {
      if (m === this.briefing) this.endGuide();
      else {
        this.session.held = false;
        this.coach.waitHint = null;
        this.finish('victory', time);
      }
    }
    this.updateBeacon(time);
    this.updateIntro();
    this.s.sfx.update(dt, w, this.human, this.result ? 'ended' : this.session.paused ? 'paused' : 'play');
    // Domination countdown ticks in the last ten seconds, while the side it counts for scores.
    // A new side taking over the countdown starts its own: no tick on the switch (#250).
    const ds = this.result ? null : dominationStatus(w);
    const secs = ds && !ds.paused ? Math.ceil(ds.left / TICK_HZ) : -1;
    const team = ds ? ds.team : -1;
    if (secs !== this.domSecs || team !== this.domTeam) {
      if (ds && team === this.domTeam && secs <= 10 && secs > 0) this.s.sfx.domTick(1 - secs / 10, ds.team === w.teamOf[this.human]);
      this.domSecs = secs;
      this.domTeam = team;
    }
    // Holding the line (#67): the clock ticks through its last ten seconds.
    const sg = this.result ? null : w.siege;
    const left = sg ? Math.ceil((sg.until - w.tick) / TICK_HZ) : -1;
    if (left !== this.siegeSecs) {
      if (sg && left <= 10 && left > 0) this.s.sfx.domTick(1 - left / 10, true);
      this.siegeSecs = left;
    }
    // Soft ticks for your own nests spawning, if they are on screen.
    for (const n of w.nests) {
      if (n.owner === this.human && n.lastSpawn !== this.spawnSeen[n.id]) {
        this.spawnSeen[n.id] = n.lastSpawn;
        if (n.lastSpawn === w.tick) this.s.sfx.spawn(n.x, n.y);
      }
    }
  }

  /**
   * End a battle briefing (#218), done or skipped: the battle goes on from
   * where it was held, the camera back on your home.
   */
  endGuide(): void {
    if (!this.briefing) return;
    this.briefing = null;
    this.coach.end();
    this.s.camera.open(...this.homePoint(), this.s.renderer.dpr);
    const done = this.onGuideEnd;
    this.onGuideEnd = null;
    done?.();
  }

  /**
   * Mark your home nest for the first few seconds (#235): rings in your color,
   * an edge arrow if it's off screen, and the HUD's YOU tag on it.
   */
  markHome(): void {
    if (this.human < 0) return;
    this.mates.arm(this.world, this.human);
    const home = this.homeNest();
    if (!home) return;
    this.beaconNest = home.id;
    this.beacon.arm();
    // The opening (#235): start on the whole map and zoom in toward home, GO at its end.
    if (this.world.tick < this.world.opening) {
      this.intro = true;
      this.s.camera.openPart(home.x, home.y, this.s.renderer.dpr, 0);
    }
  }

  /** In the opening (#235): the world waits for GO. */
  get waiting(): boolean {
    return this.world.tick < this.world.opening;
  }

  /** The opening's camera: a beat on the whole map, then a slow zoom in toward home, settled before GO. */
  private updateIntro(): void {
    const w = this.world;
    if (w.tick > this.seenTick && this.seenTick >= 0 && this.seenTick < w.opening && w.tick >= w.opening) this.s.sfx.countTick(0);
    this.seenTick = w.tick;
    if (!this.intro) return;
    const cam = this.s.camera;
    // the player panned or zoomed (or a briefing moved the view): it's theirs
    if (!cam.anchored) return void (this.intro = false);
    const n = w.nests[this.beaconNest];
    if (!n) return void (this.intro = false);
    const secs = (w.tick + this.session.alpha) / TICK_HZ;
    const span = w.opening / TICK_HZ;
    const u = Math.max(0, Math.min(1, (secs - INTRO_HOLD) / Math.max(0.1, span - INTRO_HOLD - INTRO_SETTLE)));
    // ease in and out
    const e = u * u * (3 - 2 * u);
    cam.openPart(n.x, n.y, this.s.renderer.dpr, e);
    if (u >= 1) this.intro = false;
  }

  /**
   * Your marked home nest while it's shown: its world position, where the
   * YOU tag goes on screen (CSS px) and how, and how strongly (0..1). Off
   * screen, the tag sits inside its edge arrow.
   */
  get youAt(): (TagSpot & { level: number }) | null {
    const level = this.beacon.level();
    const n = this.world.nests[this.beaconNest];
    if (level <= 0 || !n) return null;
    return { ...tagSpot(this.s.camera, this.markers, this.s.renderer.dpr, n, this.pt), level };
  }

  /** Choose your start (#514): the picker by your start nest while picks are open. */
  get startPickAt(): StartPickSpot | null {
    if (this.spectating || this.result) return null;
    return startPickSpot(this.world, this.human, this.s.camera, this.s.renderer.dpr, this.youAt?.place === 'below', this.pt);
  }

  /** Retype your start (#514). Sent in the opening too: it's the one order that doesn't wait for GO. */
  pickStart(type: number): void {
    if (this.spectating || this.session.syncing || this.session.seatBot) return;
    this.session.issue({ t: 'start', p: this.human, type });
  }

  /** Your teammates' name tags while the start beacon shows (#410), placed like your YOU tag. */
  get matesAt(): MateSpot[] {
    return this.mates.at(this.world, this.beacon.level(), (n) => tagSpot(this.s.camera, this.markers, this.s.renderer.dpr, n, this.pt));
  }

  private updateBeacon(time: number): void {
    const n = this.world.nests[this.beaconNest];
    if (n && (n.owner !== this.human || this.result || this.spectating)) this.beacon.clear();
    this.beacon.update(time, !this.session.held && !this.session.paused && !this.session.syncing);
    if (n && this.beacon.pulse(time)) {
      this.s.rings.add({ x: n.x, y: n.y, r0: n.r * 1.3, r1: n.r * 3, dur: 0.9, c: MATCH_RGB[this.human] ?? WHITE, thick: 3 });
      this.mates.pulse(this.world, this.s.rings);
      // Domination (#232): the key nests on screen ping in gold with it, so the opening shows what to fight for.
      for (const k of this.world.keys) {
        const kn = this.world.nests[k];
        if (this.markers.edgeOf(kn.x, kn.y)) continue;
        this.s.rings.add({ x: kn.x, y: kn.y, r0: kn.r * 1.8, r1: kn.r * 3.4, dur: 0.9, c: KEY_RGB, thick: 3 });
      }
    }
  }

  /** What the coach is running: the tutorial mission, or a battle briefing. */
  get coached(): MissionRun | null {
    return this.mission ?? this.briefing;
  }

  /** Next, on a tour step (#115). */
  nextStep(): void {
    this.coached?.ack();
  }

  /** End the reading pause now (the coach's Go button). */
  skipRead(): void {
    this.coach.skipRead();
  }

  /** The reading pause (see READ_PAUSE): when it ends and when it began (seconds). */
  get readUntil(): number {
    return this.coach.readUntil;
  }
  get readFrom(): number {
    return this.coach.readFrom;
  }
  /** the coach's waiting line this frame (#115), read by the HUD and the demo */
  get waitHint(): Hint | null {
    return this.coach.waitHint;
  }
  /** 0..1 of the reading pause left, for the coach's bar */
  get readLeft(): number {
    return this.coach.readLeft;
  }

  /** A mission hides this action: say so instead of doing it. */
  private blocked(a: Lock): boolean {
    if (this.spectating || this.session.syncing || this.session.seatBot) return true;
    if (!this.locked.has(a)) return false;
    this.s.toast(this.lockReason.get(a) ?? 'Not in this lesson: it comes later', '#9aa4c7');
    return true;
  }

  /** Lock an action for this match (campaign unlocks), with the toast that explains it. */
  lock(a: Lock, reason: string): void {
    this.locked.add(a);
    this.lockReason.set(a, reason);
  }

  private finish(r: MatchResult, time: number): void {
    this.result = r;
    this.resultTime = time;
    if (r === 'victory' && this.world.winReason === 'held') this.s.sfx.lineHeld();
    if (r === 'victory') this.s.sfx.victory();
    // a spectator heard the defeat when it happened
    else if (!this.spectating) this.s.sfx.defeat();
  }

  /** Out, with the match going on (#183): watch the rest. */
  private spectate(): void {
    if (this.spectating) return;
    this.spectating = true;
    this.placing = placingOf(this.world, this.human);
    this.aim = null;
    this.warp.cancel();
    this.selection.clear();
    this.pending.clear();
    this.s.sfx.defeat();
  }

  render(time: number): void {
    this.frame++;
    // Settings (in the pause menu) can change it too
    this.paint();
    this.now = time;
    this.feedback.sparks(this.world, this.session.paused);
    const o = this.scene;
    o.alpha = this.session.alpha;
    o.time = time;
    o.frame = this.frame;
    o.selected = this.selection.units.size ? this.selection.mask(this.world, this.mask) : null;
    o.selectedNests = this.selection.nests;
    o.dotsLead = !this.selection.rallies;
    o.hoverNest = this.hoverNest;
    o.human = this.human;
    o.warlord = this.warlord;
    o.bloom = this.bloom.view;
    o.allies = this.allyMask();
    o.turn = this.s.camera.turn;
    drawWorld(this.s.renderer, this.world, o);
    if (this.pending.size) {
      const { renderer, camera } = this.s;
      const po = this.pendingOpts;
      po.alpha = this.session.alpha;
      po.color = MATCH_RGB[this.human];
      po.time = time;
      po.now = this.now;
      po.zoom = camera.zoom / renderer.dpr;
      drawPending(renderer, this.world, this.pending.values(), po);
    }
    this.aimMarks.draw(this, time);
    this.walls.draw(time);
    this.convert?.draw(time);
    this.warp.draw(this.cursor, time, o.alpha, o.allies);
    this.aimMarks.drawBlinkFlash(time);
    this.allyFlash.draw(this.s.renderer, this.world, time);
    this.markers.draw(this.world, this.human, this.warlord?.faction, this.youAt, time, this.matesAt);
    this.pings.draw(this.world, time);
    this.alerts?.draw(this.world, time);
    if (this.brush) {
      const b = this.brush;
      this.s.renderer.shape(true, b.x, b.y, b.r, 0, 1, 0, 1.5 / b.r, WHITE, 120);
    }
  }

  /** Factions on your team (#74), once per match; null when nobody is (free-for-all). */
  private allyMask(): Uint8Array | null {
    if (this.allies !== undefined) return this.allies;
    const w = this.world;
    const m = new Uint8Array(w.factions.length);
    let any = false;
    for (const f of w.factions) {
      if (f.active && isAlly(w, this.human, f.id)) {
        m[f.id] = 1;
        any = true;
      }
    }
    return (this.allies = any ? m : null);
  }

  /** How far Blink carries your dots: the same reach the sim clamps to (commands.ts). */
  blinkRange(): number {
    return POWER.blinkRange * powerBoost(this.world, this.human, 'blink') * this.world.factions[this.human].mods.blinkRange * sizeOf(this.world, 'blink');
  }

  /** Your army vs your supply cap. */
  supply(): { units: number; cap: number; blocked: boolean } {
    const w = this.world;
    // Convert: dots inside a nest still use supply (nests.ts).
    const units = Math.floor((w.unitCount[this.human] ?? 0) + (w.converts?.length ? convertSim().held(w, this.human) : 0));
    const cap = supplyCap(w, this.human);
    return { units, cap, blocked: units >= cap };
  }

  /** Say so when production stops at the cap (at most every 20s), louder if a lost nest caused it. */
  private checkSupply(): void {
    const w = this.world;
    const { units, cap, blocked } = this.supply();
    let nests = 0;
    for (const n of w.nests) if (n.owner === this.human) nests++;
    if (blocked && !this.supplyBlocked && w.tick - this.supplyToastTick > 20 * TICK_HZ && nests > 0) {
      this.supplyToastTick = w.tick;
      this.s.sfx.fail();
      this.s.toast(
        nests < this.supplyNests
          ? `Lost a nest: over supply (${units}/${cap}). Production paused`
          : `Supply cap reached (${cap}). Take or upgrade nests to grow your army`,
        '#ffb627',
      );
    }
    this.supplyBlocked = blocked;
    this.supplyNests = nests;
  }

  // ---- player actions (from input and HUD) -------------------------------

  nestAt(wx: number, wy: number, slack = 1.25): Nest | null {
    return sel.nestAt(this.world, wx, wy, slack);
  }

  /** Any of your dots within `r` of a point (#115: a tap on them isn't snapped to a nest). */
  hasOwnUnitsNear(wx: number, wy: number, r: number): boolean {
    return this.ownUnitsIn((x, y) => (x - wx) ** 2 + (y - wy) ** 2 <= r * r).length > 0;
  }

  private ownUnitsIn(test: (x: number, y: number) => boolean): number[] {
    return sel.ownUnitsIn(this.world, this.human, test);
  }

  selectBox(x0: number, y0: number, x1: number, y1: number, additive: boolean): void {
    this.typeCycle = null;
    const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
    const ay = Math.min(y0, y1), by = Math.max(y0, y1);
    const units = this.ownUnitsIn((x, y) => x >= ax && x <= bx && y >= ay && y <= by);
    const nests = this.world.nests
      .filter((n) => n.owner === this.human && n.x >= ax && n.x <= bx && n.y >= ay && n.y <= by)
      .map((n) => n.id);
    this.selection.set(units, nests, additive);
    if (units.length || nests.length) this.s.sfx.click();
    this.noteSelection('box');
  }

  /** Tell the recorder how the selection just changed. */
  noteSelection(method: SelectMethod): void {
    this.rec?.select(this.world, method, this.selection.units.size, this.selection.nests.size);
  }

  clearSelection(): void {
    this.selection.clear();
    this.noteSelection('clear');
  }

  /**
   * Click-select. Dots win over nests: a nest is picked only by clicking its
   * center, or when no dots are under the cursor.
   */
  selectAt(wx: number, wy: number, radius: number, additive: boolean): boolean {
    this.typeCycle = null;
    if (this.spectating) {
      // an emote picked in the bar lands where you tap (#453)
      if (this.watch?.dropAt(wx, wy, (x, y, k) => this.ping(x, y, 0, k))) return true;
      // Echoes (#443): a click on a drop spot votes there; on a nest it inspects it; anywhere else it moves your wisp.
      // Without a wisp, a click inspects what's under it (#183).
      if (onSocket(this.world, wx, wy, radius * 2) && this.echoAt(wx, wy, radius * 2)) return true;
      if (this.nestAt(wx, wy)) return this.inspectAt(wx, wy, radius);
      return this.echoAt(wx, wy) || this.inspectAt(wx, wy, radius);
    }
    const n = this.nestAt(wx, wy);
    const own = n && n.owner === this.human ? n : null;
    const units = this.ownUnitsIn((x, y) => (x - wx) ** 2 + (y - wy) ** 2 <= radius * radius);
    // with group labels (#456) the label picks the dots, so the whole nest picks the nest
    const onCore = own && (own.x - wx) ** 2 + (own.y - wy) ** 2 <= (own.r * (this.groups ? 1 : 0.4)) ** 2;
    if (own && (onCore || units.length === 0)) {
      if (additive && this.selection.nests.has(own.id)) this.selection.nests.delete(own.id);
      else this.selection.set([], [own.id], additive);
      this.s.sfx.click();
      this.noteSelection('click');
      return true;
    }
    if (units.length) {
      // Grow to the whole local blob so a click grabs a group, not one dot.
      sel.unitCenter(this.world, units, this.pt);
      const cx = this.pt[0], cy = this.pt[1];
      const R = radius * 2.2;
      this.selection.set(this.ownUnitsIn((x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= R * R), [], additive);
      this.s.sfx.click();
      this.noteSelection('click');
      return true;
    }
    if (!additive) this.selection.clear();
    return false;
  }

  /** A spectator's click (#183): whose nest, or whose dots, is this? */
  private inspectAt(wx: number, wy: number, radius: number): boolean {
    this.inspect = sel.inspectAt(this.world, wx, wy, radius);
    return this.inspect !== null;
  }

  /** Brush selection (hold Space and move): adds own dots under the brush. */
  paintSelect(wx: number, wy: number, radius: number): void {
    const before = this.selection.units.size;
    for (const u of this.ownUnitsIn((x, y) => (x - wx) ** 2 + (y - wy) ** 2 <= radius * radius)) {
      this.selection.units.add(u);
    }
    if (this.selection.units.size > before) {
      this.s.sfx.click();
      this.noteSelection('paint');
    }
  }

  selectAll(): void {
    this.pick(this.ownUnitsIn(() => true), 'all');
  }

  /** Shift+Z (#456): keep the half of the selected dots toward the cursor, to send it off on its own. */
  selectHalf(): void {
    const units = this.selection.units;
    if (units.size > 1 && this.cursor) this.pick(sel.halfToward(this.world, units, ...this.cursor), 'half');
  }

  /** Select these dots, and no nests. */
  pick(units: number[], method: SelectMethod, additive = false): void {
    this.selection.set(units, [], additive);
    this.typeCycle = null;
    this.s.sfx.click();
    this.noteSelection(method);
  }

  // ---- picking unit types out of a selection ------------------------------

  /** set while Tab-cycling: the selection we started from and where we are */
  private typeCycle: { base: number[]; idx: number } | null = null;

  /** Selected unit counts by kind. */
  selectionMix(): number[] {
    return sel.selectionMix(this.world, this.selection.units);
  }

  private kindOf(uid: number): number {
    return sel.kindOf(this.world, uid);
  }

  /** Keep only `kind` in the selection (or drop it, when `remove`). */
  filterSelection(kind: number, remove = false): void {
    if (this.convert?.choose(kind)) return;
    const keep = [...this.selection.units].filter((u) => (this.kindOf(u) === kind) !== remove);
    if (!keep.length) return;
    this.pick(keep, 'filter');
  }

  /** Every own unit of `kind` inside the given world rect (the screen). */
  selectKindIn(kind: number, x0: number, y0: number, x1: number, y1: number): void {
    const w = this.world;
    const units: number[] = [];
    for (let i = 0; i < w.n; i++) {
      if (w.owner[i] !== this.human || w.kind[i] !== kind || !inArmy(w, i)) continue;
      if (w.x[i] >= x0 && w.x[i] <= x1 && w.y[i] >= y0 && w.y[i] <= y1) units.push(w.uid[i]);
    }
    if (!units.length) return;
    this.pick(units, 'kind');
  }

  /**
   * Number keys 1-4: keep just this type from the current group. The group
   * is remembered, so 1 then 3 picks Spears from the same blob. If the group
   * has none of this type, grab that type on screen instead.
   */
  selectType(kind: number): void {
    if (this.convert?.choose(kind)) return;
    const base = this.typeCycle?.base ?? [...this.selection.units];
    const pick = base.filter((u) => this.kindOf(u) === kind);
    if (!pick.length) return this.selectKindOnScreen(kind);
    this.selection.set(pick, [], false);
    this.typeCycle = { base, idx: [0, 1, 2, 3].filter((k) => base.some((u) => this.kindOf(u) === k)).indexOf(kind) };
    this.s.sfx.click();
    this.noteSelection('type');
  }

  /** Every own unit of `kind` currently on screen. */
  selectKindOnScreen(kind: number): void {
    if (this.convert?.choose(kind)) return;
    const cam = this.s.camera;
    // On a turned view the corners swap, so sort them.
    const [ax, ay] = cam.toWorld(0, 0);
    const [bx, by] = cam.toWorld(cam.viewW, cam.viewH);
    this.selectKindIn(kind, Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by));
  }

  /** Own unit kind under a world point, or -1. */
  kindAt(wx: number, wy: number, radius: number): number {
    return sel.kindAt(this.world, this.human, wx, wy, radius);
  }

  /**
   * Tab: narrow the selection to one unit type at a time, cycling through the
   * types it started with; after the last, back to the whole group.
   */
  cycleType(dir: 1 | -1): void {
    const base = this.typeCycle?.base ?? [...this.selection.units];
    const kinds = [0, 1, 2, 3].filter((k) => base.some((u) => this.kindOf(u) === k));
    if (kinds.length < 2) return;
    // Steps: each kind, then "all" (index kinds.length).
    const n = kinds.length + 1;
    const idx = ((this.typeCycle ? this.typeCycle.idx : kinds.length) + dir + n) % n;
    const units = idx === kinds.length ? base : base.filter((u) => this.kindOf(u) === kinds[idx]);
    this.selection.set(units, [], false);
    this.typeCycle = { base, idx };
    this.s.sfx.click();
    this.noteSelection('cycle');
  }

  // ---- orders on their way (#161) ------------------------------------------

  /** orders given but not yet run (networked play only) */
  readonly pending = new PendingOrders();

  /** Give an order; networked, show it until it runs. `cost`: the energy it will spend. */
  /** Issue `cmd`; false when it wasn't sent (#410: so feedback that promises an order can skip). */
  private order(cmd: Command, cost = 0): boolean {
    // out and watching (#183), rejoining, or a bot has the seat until we take it back (#164)
    if (this.spectating || this.session.syncing || this.session.seatBot) return false;
    // the opening (#235): orders wait for GO
    if (this.waiting) {
      this.s.toast('Wait for GO', '#9aa4c7');
      return false;
    }
    const id = this.session.issue(cmd);
    if (!this.session.net) return true;
    // Blood price pays in units, not energy (#60): nothing to take off the bar
    const blood = this.world.factions[this.human]?.mods.bloodPrice;
    this.pending.add({ id, cmd, at: this.now, cost: blood ? 0 : cost });
    return true;
  }

  /** Orders can go out now: not watching, rejoining, waiting for GO or done. */
  get canOrder(): boolean {
    return !this.spectating && !this.session.syncing && !this.session.seatBot && !this.result && !this.waiting;
  }

  /** An order ring lasts until the order is expected to run. */
  private ringDur(): number {
    return this.session.net ? Math.max(0.35, this.session.expectedDelayMs() / 1000 + 0.1) : 0.35;
  }

  /** The sim refused one of our orders, or it never reached the host: clear its marker and say so. */
  private rejected(id: number, why: OrderFail): void {
    const o = this.pending.take(id);
    if (!o) return;
    const text = rejectText(o.cmd, why, !!this.world.factions[this.human]?.mods.bloodPrice);
    if (!text) return;
    this.s.sfx.fail();
    this.s.toast(text, '#ffb627');
  }

  /**
   * Echoes (#443): out and watching with the room's Echoes on, a click sends
   * your wisp there (onto a drop spot when near one). False when you have none.
   */
  echoAt(wx: number, wy: number, snap = 0): boolean {
    const c = echoOrder(this.world, this.human, this.spectating && !this.result && !this.session.syncing, wx, wy, snap);
    if (!c) return false;
    this.session.issue(c);
    this.s.rings.add({ x: c.x, y: c.y, r0: 26, r1: 6, dur: 0.5, c: MATCH_RGB[this.human] ?? WHITE, thick: 2 });
    return true;
  }

  /** `loose` (#505): a move without the formation. */
  commandAt(wx: number, wy: number, loose = false): boolean {
    if (this.echoAt(wx, wy)) return true;
    const sel = this.selection;
    if (sel.empty) return false;
    // onto your own wall (#534): the units guard it
    if (this.walls.guardAt(wx, wy)) return true;
    // onto a gate's ring (#407): the ring, not the nest beside it, unless the click is on the nest's body;
    // near a ring on screen snaps onto it, so it's easy to hit zoomed out (#452)
    const near = this.nestAt(wx, wy);
    const onBody = !!near && (near.x - wx) ** 2 + (near.y - wy) ** 2 <= near.r * near.r;
    const ring = this.warp.ring(wx, wy, onBody);
    if (ring) [wx, wy] = ring;
    const n = near && gateAt(this.world, wx, wy) && (near.x - wx) ** 2 + (near.y - wy) ** 2 > near.r * near.r ? null : near;
    const tx = n ? n.x : wx, ty = n ? n.y : wy;
    let sent = false;
    if (sel.units.size) {
      const move: Command = { t: 'move', p: this.human, units: [...sel.units], x: wx, y: wy, nest: n ? n.id : -1 };
      sent = this.order(loose ? { ...move, loose } : move) || sent;
    }
    // With group labels (#456), nests boxed along with dots keep their rally points: select nests alone to move those.
    if (sel.rallies) {
      sent = this.order({ t: 'rally', p: this.human, nests: [...sel.nests], x: tx, y: ty }) || sent;
    }
    const c = MATCH_RGB[this.human];
    this.s.rings.add({ x: tx, y: ty, r0: n ? n.r * 1.8 : 22, r1: n ? n.r * 1.1 : 4, dur: this.ringDur(), c, thick: 2 });
    // Onto an ally's nest: your dots help hold it, so its chevron answers (#410).
    if (sent && n && isAlly(this.world, this.human, n.owner)) this.allyFlash.add(n.id, n.owner, this.now);
    this.s.sfx.order();
    return true;
  }

  /** L: every rally point back onto its own nest (#532). Returns how many moved. */
  rallyHome(): number {
    const orders = rallyHomeOrders(this.world, this.human);
    const c = MATCH_RGB[this.human];
    let sent = 0;
    for (const o of orders) {
      if (o.t !== 'rally' || !this.order(o)) continue;
      sent++;
      const n = this.world.nests[o.nests[0]];
      this.s.rings.add({ x: n.x, y: n.y, r0: n.r * 1.8, r1: n.r * 1.1, dur: this.ringDur(), c, thick: 2 });
    }
    if (sent) this.s.sfx.order();
    return sent;
  }

  /** A rally point of ours is away from its nest (#532): the HUD's button has something to do. */
  get awayRally(): boolean {
    return hasAwayRally(this.world, this.human);
  }

  /** N: send the selected dots to the nearest nest we own; split groups go to their own. Returns the first nest. */
  toNearestNest(): Nest | null {
    if (!this.selection.units.size) {
      this.s.toast('Select dots first, then N', '#9aa4c7');
      return null;
    }
    const orders = nearestNestOrders(this.world, this.human, [...this.selection.units]);
    if (!orders.length) {
      this.s.toast('No nest to fall back to', '#9aa4c7');
      return null;
    }
    const c = MATCH_RGB[this.human];
    for (const o of orders) {
      const n = this.world.nests[o.nest];
      this.order({ t: 'move', p: this.human, units: o.units, x: n.x, y: n.y, nest: n.id });
      this.s.rings.add({ x: n.x, y: n.y, r0: n.r * 1.8, r1: n.r * 1.1, dur: this.ringDur(), c, thick: 2 });
    }
    this.s.sfx.order();
    return this.world.nests[orders[0].nest];
  }

  /**
   * You can flag the map (#402): playing, or out and watching (#406); see pingAllowed.
   */
  get canPing(): boolean {
    return pingAllowed(this.human, this.spectating, this.session.syncing, this.session.seatBot, !!this.result);
  }

  /**
   * Flag (wx, wy) for your allies (#402): kind `k` (PING_KINDS), or by what's
   * there when `k` is omitted (Attack on an enemy, else a plain ping). It sits
   * on a nest or follows an enemy dot within `r`. A ping isn't an order: no
   * pending marker, and the spam limit answers with a buzz. An emote's kind
   * (#406) sends an emote: the sim drops its nest and unit.
   */
  ping(wx: number, wy: number, r: number, k?: number): void {
    if (!this.canPing) return;
    // Networked, the world is behind by the input delay: the sends still on their way count too.
    if (this.waiting || pingWait(this.world, this.human) > 0 || !this.pingBudget.take(this.now)) return void this.s.sfx.fail();
    const t = pingTarget(this.world, this.human, wx, wy, r, this.nestAt(wx, wy));
    this.session.issue({ t: 'ping', p: this.human, k: k ?? t.kind, x: t.x, y: t.y, nest: t.nest, unit: t.unit });
  }

  /** this client's own copy of the ping limit, in seconds (#402) */
  private readonly pingBudget = new PingBudget();

  /** You can answer allies' flags (#439): playing, not watching. */
  get canAnswer(): boolean {
    return this.canPing && !this.spectating;
  }

  /** Answer an ally's flag (#439): "I'm on it", an `ack` as a bot's yes. Once per flag; see PingMarks.answer. */
  ackFlag(id: number): boolean {
    if (!this.canAnswer || this.waiting || !this.pings.answer(this.world, this.human, id)) return false;
    this.session.issue({ t: 'ack', p: this.human, id, ok: true });
    this.s.sfx.pingAck(true);
    return true;
  }

  /** Holding the line (#67): take boon `k` of the offer. */
  pickBoon(k: number): void {
    if (this.world.siege?.offer && !this.spectating) this.session.issue({ t: 'boon', p: this.human, k });
  }

  surge(): void {
    if (this.blocked('surge')) return;
    if (!this.selection.units.size) return this.s.toast('Select dots first, then Surge', '#9aa4c7');
    // Short of energy, it surges the dots the energy covers (#469); none, and it fails.
    const cost = surgeOrderSpend(this.world, this.human, this.selection.units);
    if (this.short(cost || Infinity)) return this.s.sfx.fail();
    this.order({ t: 'surge', p: this.human, units: [...this.selection.units] }, cost);
  }

  nova(): void {
    if (this.blocked('nova')) return;
    // In a lesson, don't let a Nova fizzle on empty ground: it costs dots and energy.
    if (this.mission && this.selection.units.size >= 4 && !this.novaWouldHit()) {
      return this.s.toast('Nova only hits around your selected dots: wait until the enemy reaches them', '#ffd166');
    }
    if (this.selection.units.size < 4) return this.s.toast('Select at least 4 dots for Nova', '#9aa4c7');
    if (this.short(POWER.novaCost)) return this.s.sfx.fail();
    this.order({ t: 'nova', p: this.human, units: [...this.selection.units] }, POWER.novaCost);
  }

  /** Would a Nova from the selected dots hit an enemy? */
  private novaWouldHit(): boolean {
    const w = this.world;
    const n = sel.unitCenter(w, this.selection.units, this.pt);
    return n > 0 && inNova(w, this.human, this.pt[0], this.pt[1], n, w.factions[this.human].mods.novaRadius, false);
  }

  canUse(power: NestPower): boolean {
    return hasPower(this.world, this.human, power);
  }

  private power(power: NestPower, cost: number): boolean {
    if (!this.canUse(power)) {
      this.s.toast(`Hold a ${NEST_NAMES[POWER_NEST[power]]} to use this`, '#9aa4c7');
      return false;
    }
    if (this.short(cost)) {
      this.s.sfx.fail();
      return false;
    }
    return true;
  }

  /** Can't pay for a power? Feral (#60) has none; under Blood price (#60) the sim checks the units it costs instead. */
  private short(cost: number): boolean {
    const f = this.world.factions[this.human];
    return f.mods.noPowers || (!f.mods.bloodPrice && f.energy < cost);
  }

  fortify(): void {
    if (this.blocked('fortify')) return;
    if (!this.selection.units.size) return this.s.toast('Select dots first, then Fortify', '#9aa4c7');
    // Priced by the selection (#469); short of energy, it fortifies the dots the energy covers.
    const cost = orderSpend(this.world, this.human, 'fortify', this.selection.units);
    if (!this.power('fortify', cost || Infinity)) return;
    this.order({ t: 'fortify', p: this.human, units: [...this.selection.units] }, cost);
  }

  /** Targeted powers: cast at a world point. */
  castAt(power: NestPower, wx: number, wy: number): void {
    this.aim = null;
    if (this.blocked(power)) return;
    if (power === 'fortify') return this.fortify();
    if (power === 'barrage') {
      if (!this.power('barrage', POWER.barrageCost)) return;
      if (!barrageLaunch(this.world, this.human, wx, wy)) {
        this.s.sfx.fail();
        return this.s.toast('Out of range: Barrage launches from your nests', '#9aa4c7');
      }
      this.order({ t: 'barrage', p: this.human, x: wx, y: wy }, POWER.barrageCost);
    } else if (power === 'blink') {
      if (!this.selection.units.size) return this.s.toast('Select dots first, then Blink', '#9aa4c7');
      // Priced by the selection (#469), all or nothing.
      const cost = orderCost(this.world, this.human, 'blink', this.selection.units);
      if (!this.power('blink', cost)) return;
      // A cast past the reach lands short: flash the ring so the limit is learned (#97).
      const from = this.selectionCenter();
      const range = this.blinkRange();
      if (from && Math.hypot(wx - from[0], wy - from[1]) > range) {
        const k = range / Math.hypot(wx - from[0], wy - from[1]);
        this.aimMarks.flashBlink(from[0], from[1], range, from[0] + (wx - from[0]) * k, from[1] + (wy - from[1]) * k, this.now);
      }
      this.order({ t: 'blink', p: this.human, units: [...this.selection.units], x: wx, y: wy }, cost);
    } else {
      const n = this.nestAt(wx, wy, 1.6);
      if (!n || n.owner < 0 || n.owner === NEUTRAL || !this.world.hostile(n.owner, this.human)) {
        return this.s.toast('Lockdown needs an enemy nest under the cursor', '#9aa4c7');
      }
      if (!this.power('lockdown', POWER.lockdownCost)) return;
      const rest = siphonWait(this.world, this.human);
      if (rest > 0) return this.s.toast(`Siphon: Lockdown is ready again in ${Math.ceil(rest / TICK_HZ)} s`, '#9aa4c7');
      this.order({ t: 'lockdown', p: this.human, nest: n.id }, POWER.lockdownCost);
    }
  }

  /** X or the Warp button (#407): arm Warp's aim, or disarm it. */
  startWarp(): void {
    this.aim = null;
    this.warp.start();
  }

  /** HUD button: Fortify fires at once; the others wait for a click. */
  startAim(power: NestPower): void {
    if (this.blocked(power)) return;
    this.warp.cancel();
    if (power === 'fortify') return this.fortify();
    if (!this.canUse(power)) return void this.power(power, 0);
    this.aim = this.aim === power ? null : power;
  }

  upgrade(): void {
    if (this.blocked('upgrade')) return;
    const ids = [...this.selection.nests].filter((id) => {
      const n = this.world.nests[id];
      return n.owner === this.human && (n.level < MAX_LEVEL || n.control < 1);
    });
    if (!ids.length) return this.s.toast('Select one of your nests to upgrade', '#9aa4c7');
    for (const id of ids) this.order({ t: 'upgrade', p: this.human, nest: id });
  }

  /** Attune (#461): retype your nest `nest` to `type`. */
  /** Convert: send `units` into nest `nest`. False when the order didn't go. */
  convertAt(nest: number, units: number[]): boolean {
    return this.order({ t: 'convert', p: this.human, nest, units });
  }

  attune(nest: number, type: number): void {
    this.order({ t: 'attune', p: this.human, nest, type }, ATTUNE.cost);
  }

  /** Remaining dots for the first selected nest that can be fed (repair first, then level). */
  upgradeInfo(): { nest: Nest; cost: number; repair: boolean } | null {
    for (const id of this.selection.nests) {
      const n = this.world.nests[id];
      if (n && n.owner === this.human && (n.level < MAX_LEVEL || n.control < 1)) return { nest: n, cost: feedNeed(n), repair: n.control < 1 };
    }
    return null;
  }

  /**
   * Unit mix the counter wheel should explain: an enemy group under the
   * cursor if there is one, else your selection.
   */
  focusMix(pickRadius: number): { enemy: boolean; counts: number[] } | null {
    return sel.focusMix(this.world, this.human, this.selection.units, this.cursor, pickRadius);
  }

  /** Your home nest: your capital, or else your first nest. */
  private homeNest(): Nest | undefined {
    return homeOf(this.world, this.human);
  }

  homePoint(): [number, number] {
    const w = this.world;
    const home = this.homeNest();
    if (home) return [home.x, home.y];
    let x = 0, y = 0, c = 0;
    for (let i = 0; i < w.n; i++) {
      if (w.alive[i] && w.owner[i] === this.human) {
        x += w.x[i];
        y += w.y[i];
        c++;
      }
    }
    return c ? [x / c, y / c] : [w.width / 2, w.height / 2];
  }

  selectionCenter(): [number, number] | null {
    return sel.selectionCenter(this.world, this.selection.units, this.selection.nests);
  }
}
