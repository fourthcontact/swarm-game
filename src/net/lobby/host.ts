import { playerCharacter } from '../../game/character';
import { RULESET_NAMES, type RulesetName } from '../../sim/rules';
import { FACTION_NAMES } from '../../content/factions';
import { cleanName, nameKey, rowName, uniqueName } from './names';
import { LARGE_MAX_PLAYERS, randomMap, randomSeed, WAVE_NAMES, type SetupPrefs } from '../../game/matchSetup';
import { type MatchSetup } from '../../sim/setup';
import { decodeMsg, encodeMsg } from '../wire/codec';
import { netNote } from '../lockstep/netlog';
import { MAX_LOBBY, MAX_SEATS, PROTOCOL_VERSION, type Msg } from '../wire/protocol';
import { seal } from '../wire/seal';
import { recolorRows } from './colors';
import type { Transport } from '../transport/transport';
import { BOT_SECS, buildNetSetup, COUNTDOWN_MS, firstOffered, rosterOrder, seatCount, seatsFor, seated, smallestTeam, teamsOf, TEAM_FORMATS, MAX_SEED_TEXT, parseLobby, players, RESEND_MS, ROOM_MODES, roomProblem, roomRules, seatOf, validRow, type SeatRow, type LobbyMap, type LobbyState, type RoomMode, type BotSecs } from './state';

// ---- host -------------------------------------------------------------------

export interface HostLobbyOptions {
  build: string;
  /** the host's own character */
  char: number;
  /** the name the host typed last time (#405), if any */
  name?: string;
  prefs: SetupPrefs;
  /** Echoes (#443) for a new room: on unless the host turned them off last time */
  echoes?: boolean;
  seed: string;
  clock: () => number;
  /** how long Start waits for every guest's `ready` */
  readyMs?: number;
  /** the host plays on a phone (#166: phones take over hosting last) */
  mobile?: boolean;
  /** the host is on mobile data, where the browser says (#190: ranked after Wi-Fi and wired) */
  cell?: boolean;
  /** our own seat token for this room: passed on with hosting, so a reload gets back in (#184) */
  ownToken?: string;
  /**
   * The room's id and secret, from its link (#192): every host seals seat
   * tokens with it, so all of them seal the same token the same way.
   */
  roomKey: string;
  /**
   * Taking over a room whose host left mid-match (#166): its last state (the
   * rows, map and settings), and the players still connected.
   */
  takeOver?: {
    state: LobbyState;
    connected: string[];
    /** the seat tokens the room has seen (#184: passed on with hosting in the lobby) */
    tokens?: string[];
    /** the match under way (#192), to hand a player who comes back to it: required when `state` is mid-match */
    setup?: MatchSetup;
    /**
     * A match picked up from a save, after everyone lost touch (#191): our
     * own seat (found by our seal) is ours on this connection; every other
     * keeps its seal, for its player to rejoin by.
     */
    resume?: boolean;
    /**
     * We ran this room before a reload, and nobody took it over (#184): the
     * old host's seat is ours again, on our new connection. Only ever before
     * a match: a host that reloads mid-match comes back as a player, and
     * gets its seat back by its seal like anyone else (#192).
     */
    reclaim?: boolean;
  };
}

/**
 * Who takes over a room: the same order as hosting a match (#166), desktops
 * before phones, then by seat. `exclude`: the one leaving.
 */
export function nextHost(s: LobbyState, connected: (peer: string) => boolean, exclude: string): string | null {
  const cands = s.rows
    .map((r, i) => ({ r, i }))
    .filter((x): x is { r: Extract<SeatRow, { k: 'human' }>; i: number } => x.r.k === 'human' && x.r.peer !== exclude && connected(x.r.peer))
    .sort((a, b) => Number(a.r.mobile) - Number(b.r.mobile) || a.i - b.i);
  return cands[0]?.r.peer ?? null;
}

/** The match is go: who plays where. `seats` are the human seats and their peers (the host's is `null`: its own client). */
export interface HostGo {
  setup: MatchSetup;
  hostSeat: number;
  seats: { seat: number; team: number; peer: string | null; mobile: boolean; cell?: boolean }[];
  /** a dropped seat's idle time before its Easy bot, ms (#164) */
  botMs: number;
  /** "Runs the match" (#190): the seat chosen to run it; absent: Auto */
  runnerSeat?: number;
}

export class HostLobby {
  state: LobbyState;
  onChange: ((s: LobbyState) => void) | null = null;
  /** every guest is ready (or the wait ran out): build the sequencer now */
  onGo: ((go: HostGo) => void) | null = null;
  /** a player came back mid-match on a new connection (#164): bind their seat to `peer` */
  onRejoin: ((seat: number, peer: string, oldPeer: string) => void) | null = null;
  /** who runs the match under way, when it isn't us (#190): a rejoining player talks to them */
  runnerOf: (() => string | null) | null = null;
  /**
   * Another player runs this room's match too (#191): two picked it up from
   * their saves at once. `yieldToIt`: whether they keep it (the lower peer
   * id, so both sides agree) and we should rejoin theirs.
   */
  onRival: ((peer: string, yieldToIt: boolean) => void) | null = null;
  /** we picked this match up from a save (#191): we tell every newcomer, so a second resumer finds us */
  private readonly resumed: boolean;
  private readonly t: Transport;
  private readonly o: HostLobbyOptions;
  private readonly connected = new Set<string>();
  /** the match under way, for a rejoining player */
  private setupJson = '';
  private waiting: { go: HostGo; until: number; ready: Set<string> } | null = null;
  /** Start was pressed: the match goes at this time, unless cancelled (#184) */
  private countdownUntil = -1;
  /** the tokens of everyone who has sat in this room: they get back in when it's locked (a reload, #184) */
  private readonly seenTokens = new Set<string>();
  /** when everyone was last sent the state: `update()` sends it again after `RESEND_MS` */
  private sentAt: number;

  constructor(t: Transport, o: HostLobbyOptions) {
    this.t = t;
    this.o = o;
    this.resumed = !!o.takeOver?.resume;
    this.sentAt = o.clock();
    const p = o.prefs;
    const rows: SeatRow[] = Array.from({ length: MAX_SEATS }, (_, i) => ({ k: 'open', team: i }) as SeatRow);
    // the host sits at their color, if the room offers that seat (#389: 7 to 12 on Giant only)
    const me = p.color >= 0 && p.color < seatsFor(p.size) ? p.color : 0;
    // the room opens empty (#184): every seat but the host's is free for friends; bots come later, by "Fill with bots"
    const name = cleanName(o.name ?? '');
    rows[me] = { k: 'human', team: 0, order: 0, peer: t.self, char: o.char >>> 0, mobile: !!o.mobile, ...(o.cell ? { cell: true } : {}), ...this.sealOf(o.ownToken), ...(name ? { name } : {}) };
    this.state = {
      host: t.self,
      phase: 'lobby',
      locked: false,
      map: { size: p.size, terrain: p.terrain, caves: p.caves, layout: p.layout, events: p.events },
      randomMap: false,
      teams: p.teams,
      // skirmish's Teams is two sides (#392)
      ...(p.teams ? { teamCount: 2 } : {}),
      seed: o.seed.slice(0, MAX_SEED_TEXT),
      rows,
      botSecs: 60,
      mode: ROOM_MODES.includes(p.mode) ? p.mode : 'conquest',
      // prefs come from storage unchecked: a bad level would make every guest refuse the room
      ...(Number.isInteger(p.waves) && p.waves >= 0 && p.waves < WAVE_NAMES.length ? { waves: p.waves } : {}),
      // a new room lets players use their own names (#405); the host can turn it off
      names: true,
      // Echoes (#443) are on in a new room unless this host turned them off last time
      ...(o.echoes !== false ? { echoes: true } : {}),
      // the ruleset (#520): the host's skirmish one; Rush is left out (the default)
      ...(p.rules === 'tactical' ? { rules: 'tactical' as const } : {}),
    };
    if (o.takeOver) {
      // the room as it was, run from here now; its rows carry everyone's seals, so a reload still gets back in (#192)
      const old = o.takeOver.state.host;
      // a room in a match always knows the match, to hand it to a player who comes back (#192)
      if (o.takeOver.state.phase === 'playing' && (o.takeOver.reclaim || !o.takeOver.setup)) throw new Error(o.takeOver.reclaim ? 'lobby: a reload reclaims a room only before a match' : 'lobby: taking over a match needs its setup');
      this.state = { ...structuredClone(o.takeOver.state), host: t.self };
      // saved before match types (#222): Conquest, as it was played
      this.state.mode ??= 'conquest';
      if (this.state.phase === 'starting') this.state.phase = 'lobby';
      for (const peer of o.takeOver.connected) this.connected.add(peer);
      for (const tok of o.takeOver.tokens ?? []) this.seenTokens.add(tok);
      if (this.state.phase === 'playing') this.setupJson = JSON.stringify(o.takeOver.setup);
      if (o.takeOver.resume) {
        const mine = seal(o.ownToken ?? '', o.roomKey);
        const seat = mine ? this.state.rows.findIndex((r) => r.k === 'human' && r.seal === mine) : -1;
        if (this.state.phase !== 'playing' || seat < 0) throw new Error('lobby: a saved match resumes mid-match, from our own seat');
        this.state.rows[seat] = { ...(this.state.rows[seat] as Extract<SeatRow, { k: 'human' }>), peer: t.self, ready: undefined };
        if (this.state.runner) delete this.state.runner;
      }
      if (o.takeOver.reclaim) {
        // back from a reload: our seat again, and nobody else is here yet
        this.state.rows = this.state.rows.map((r) => (r.k !== 'human' ? r : r.peer === old ? { ...r, peer: t.self, ready: undefined, ...this.sealOf(o.ownToken) } : { k: 'open', team: r.team }));
      }
    }
    t.onPeer = (peer, up) => {
      if (up) {
        this.connected.add(peer);
        // picked up from a save (#191): another resumer would never say hello; this way, we meet
        if (this.resumed && seatOf(this.state, peer) < 0) this.send(peer, { k: 'lobby', state: this.json() });
        // a seated player's link is back: what we sent while it was down never arrived (#214)
        else if (this.state.phase !== 'playing' && seatOf(this.state, peer) >= 0) this.send(peer, { k: 'lobby', state: this.json() });
      } else this.lost(peer);
    };
    t.onMessage = (peer, bytes) => {
      const m = decodeMsg(bytes);
      if (m) this.receive(peer, m);
    };
  }

  get mySeat(): number {
    return seatOf(this.state, this.t.self);
  }

  /** Tell everyone the room's state (and who runs it) as it is now. */
  announce(): void {
    this.edit(() => undefined);
  }

  // ---- the host's own edits ---------------------------------------------------

  setMap(map: Partial<LobbyMap>): void {
    this.edit(() => {
      Object.assign(this.state.map, map);
      this.fitTeams();
    });
  }

  /**
   * Teams past the seats the room now offers (#389: picked in a Giant room,
   * then the map shrank) move back in range, so the team menus show the team
   * the match will use.
   */
  private fitTeams(): void {
    const n = teamsOf(this.state);
    this.state.rows = this.state.rows.map((r, i) => (r.team < n ? r : { ...r, team: i < n ? i : 0 }));
  }

  /** Teams on (two of them) or off: the old switch, kept for callers that only know on and off. */
  setTeams(on: boolean): void {
    this.setTeamFormat(on ? 2 : 0);
  }

  /**
   * The team format (#392): 0 for free-for-all, else that many teams, with
   * everyone dealt out across them in the order they sat down. One click sets
   * up a team game; the host and players move people after.
   */
  setTeamFormat(n: number): void {
    if (n !== 0 && !(TEAM_FORMATS as readonly number[]).includes(n)) return;
    this.edit(() => {
      if (n === 0) {
        this.state.teams = false;
        delete this.state.teamCount;
        return;
      }
      this.state.teams = true;
      this.state.teamCount = n;
      this.deal(rosterOrder(this.state));
      // each team into its colour family (#410)
      recolorRows(this.state, () => false);
    });
  }

  /** Deal the teams again at random (#392). Not the sim: the host's own pick, sent as the new state. */
  shuffleTeams(): void {
    if (!this.state.teams || this.state.phase !== 'lobby') return;
    const seats = rosterOrder(this.state);
    for (let i = seats.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [seats[i], seats[j]] = [seats[j], seats[i]];
    }
    this.edit(() => {
      this.deal(seats);
      recolorRows(this.state, () => false);
    });
  }

  /** `seats` round the teams in turn: A, B, A, B… */
  private deal(seats: number[]): void {
    const n = teamsOf(this.state);
    seats.forEach((i, k) => (this.state.rows[i] = { ...this.state.rows[i], team: k % n }));
  }

  /** The host puts any seat on a team (#392): a guest's too. */
  setTeam(seat: number, team: number): void {
    const r = this.state.rows[seat];
    if (!r || !seated(r) || !Number.isInteger(team) || team < 0 || team >= teamsOf(this.state) || r.team === team || this.state.phase !== 'lobby') return;
    this.edit(() => {
      this.state.rows[seat] = { ...r, team };
      // a colour in the new team's family, if one is free (#410); nobody else moves
      recolorRows(this.state, (i) => i !== seat);
    });
  }

  /**
   * A bot to another colour (#392): its row moves to the open row of that
   * colour. Its place in the list, team and settings go with it.
   */
  moveBot(from: number, to: number): void {
    const r = this.state.rows[from];
    if (r?.k !== 'bot' || to === from || to >= seatCount(this.state) || this.state.rows[to]?.k !== 'open' || this.state.phase !== 'lobby') return;
    this.edit(() => {
      this.state.rows[to] = r;
      this.state.rows[from] = { k: 'open', team: from };
      if (this.state.holder === from) this.state.holder = to;
    });
  }

  /** the match type (#222) */
  setMode(mode: RoomMode): void {
    if (ROOM_MODES.includes(mode) && this.state.mode !== mode) this.edit(() => (this.state.mode = mode));
  }

  /** Stronghold: this bot's seat holds the citadel (#222) */
  setHolder(seat: number): void {
    if (this.state.rows[seat]?.k === 'bot' && this.state.holder !== seat) this.edit(() => (this.state.holder = seat));
  }

  /** Hold the line: the waves' level (#228) */
  setWaves(level: number): void {
    if (Number.isInteger(level) && level >= 0 && level < WAVE_NAMES.length && this.state.waves !== level) this.edit(() => (this.state.waves = level));
  }

  /** how long a dropped player's seat idles before an Easy bot takes it (#164) */
  setBotSecs(s: BotSecs): void {
    if (BOT_SECS.includes(s)) this.edit(() => (this.state.botSecs = s));
  }

  setSeed(text: string): void {
    this.edit(() => (this.state.seed = text.slice(0, MAX_SEED_TEXT)));
  }

  /** set an empty or bot row; a guest's row only by `kick`. A row guests would reject (#246) is refused here. */
  setRow(seat: number, row: Exclude<SeatRow, { k: 'human' }>): void {
    const r = this.state.rows[seat];
    if (!r || r.k === 'human' || !validRow(row)) return;
    this.edit(() => (this.state.rows[seat] = row));
  }

  kick(seat: number): void {
    const r = this.state.rows[seat];
    if (!r || r.k !== 'human' || r.peer === this.t.self) return;
    this.send(r.peer, { k: 'refuse', reason: 'The host removed you from the room.' });
    this.edit(() => (this.state.rows[seat] = { k: 'open', team: r.team }));
  }

  /**
   * Custom names on or off (#405), at any time. Off drops every name typed:
   * everyone shows as their character, and a name the host turned off
   * doesn't come back with the switch.
   */
  setCustomNames(on: boolean): void {
    if (!!this.state.names === on) return;
    this.edit(() => {
      if (on) this.state.names = true;
      else {
        delete this.state.names;
        this.state.rows = this.state.rows.map((r) => (r.k === 'human' && r.name !== undefined ? (({ name: _, ...rest }) => rest)(r) : r));
      }
    });
  }

  /** Echoes on or off (#443), while the room is open. */
  setEchoes(on: boolean): void {
    if (this.state.phase !== 'lobby' || !!this.state.echoes === on) return;
    this.edit(() => {
      if (on) this.state.echoes = true;
      else delete this.state.echoes;
    });
  }

  /** The ruleset (#520), while the room is open. */
  setRules(r: RulesetName): void {
    if (this.state.phase !== 'lobby' || roomRules(this.state) === r || !RULESET_NAMES.includes(r)) return;
    this.edit(() => {
      if (r === 'rush') delete this.state.rules;
      else this.state.rules = r;
    });
  }

  /** the host's own name (#405); '' for its character's */
  nameOwn(name: string): void {
    this.rename(this.t.self, name);
  }

  /** "Everyone's here" (on), or open the room to newcomers again (#184). */
  setLocked(on: boolean): void {
    if (this.state.locked !== on) this.edit(() => (this.state.locked = on));
  }

  /** "Runs the match" (#190): this player's browser runs the turn clock; null: Auto, by measured links. */
  setRunner(peer: string | null): void {
    const want = peer && seatOf(this.state, peer) >= 0 ? peer : undefined;
    if (this.state.runner !== want) this.edit(() => (want ? (this.state.runner = want) : delete this.state.runner));
  }

  /** Quick match (#184): roll a new random map at each Start. */
  setRandomMap(on: boolean): void {
    if (this.state.randomMap !== on)
      this.edit(() => {
        this.state.randomMap = on;
        this.fitTeams();
      });
  }

  /** Every open seat gets a bot (Normal, any personality); each one's settings are then the host's to change (#184). */
  fillBots(): void {
    // a Quick match fills the first six: more bots would always roll a Giant map (#389)
    const n = this.state.randomMap ? LARGE_MAX_PLAYERS : seatCount(this.state);
    if (!this.state.rows.some((r, i) => r.k === 'open' && i < n)) return;
    const sat = new Set(this.state.rows.flatMap((r, i) => (seated(r) ? [i] : [])));
    this.edit(() => {
      // each to the smallest team as it goes, so the teams stay even (#392)
      this.state.rows.forEach((r, i) => r.k === 'open' && i < n && (this.state.rows[i] = { k: 'bot', team: smallestTeam(this.state), difficulty: 1, personality: 'random' }));
      // the new bots take their teams' colours (#410); whoever sat already stays
      recolorRows(this.state, (i) => sat.has(i));
    });
  }

  /** How many guests say they're ready, of all the guests (#184). The host doesn't count: Start is its say. */
  readyCount(): { ready: number; of: number } {
    const guests = this.state.rows.filter((r): r is Extract<SeatRow, { k: 'human' }> => r.k === 'human' && r.peer !== this.t.self);
    return { ready: guests.filter((r) => r.ready).length, of: guests.length };
  }

  /** the host's own seat, team and character */
  pickOwn(seat: number, team: number, char: number): void {
    this.pick(this.t.self, seat, team, char);
  }

  /** Everyone can play: at least two sides, and a host in a seat. */
  canStart(): boolean {
    return this.state.phase === 'lobby' && this.mySeat >= 0 && players(this.state) >= 2 && !roomProblem(this.state);
  }

  /**
   * Start: everyone sees a 3, 2, 1 (#184), then `update()` sends the match.
   * Returns the setup it will start with.
   */
  start(): MatchSetup | null {
    if (!this.canStart()) return null;
    this.countdownUntil = this.o.clock() + COUNTDOWN_MS;
    this.edit(() => {
      this.state.phase = 'starting';
      // Quick match: everyone sees the rolled map during the countdown
      if (this.state.randomMap) {
        this.state.map = randomMap(players(this.state));
        this.state.seed = randomSeed();
      }
    });
    return buildNetSetup(this.state);
  }

  /** Stop the countdown: back to the room as it was. */
  cancelStart(): void {
    if (this.state.phase !== 'starting') return;
    this.countdownUntil = -1;
    this.edit(() => (this.state.phase = 'lobby'));
  }

  /** Send everyone the match; `onGo` fires once they're all ready (or `readyMs` runs out). */
  private launch(): void {
    this.countdownUntil = -1;
    const setup = buildNetSetup(this.state);
    this.edit(() => (this.state.phase = 'playing'));
    const json = JSON.stringify(setup);
    this.setupJson = json;
    const seats: HostGo['seats'] = [];
    const ready = new Set<string>();
    this.state.rows.forEach((r, i) => {
      if (r.k !== 'human') return;
      const team = setup.players.find((p) => p.faction === i)!.team;
      const cell = r.cell ? { cell: true } : {};
      if (r.peer === this.t.self) {
        seats.push({ seat: i, team, peer: null, mobile: r.mobile, ...cell });
        return;
      }
      seats.push({ seat: i, team, peer: r.peer, mobile: r.mobile, ...cell });
      this.send(r.peer, { k: 'start', setup: json, seat: i, tick: 0 });
    });
    const pinned = this.state.runner ? seatOf(this.state, this.state.runner) : -1;
    const go: HostGo = { setup, hostSeat: this.mySeat, seats, botMs: this.state.botSecs * 1000, ...(pinned >= 0 ? { runnerSeat: pinned } : {}) };
    this.waiting = { go, until: this.o.clock() + (this.o.readyMs ?? 10000), ready };
    this.update();
  }

  /**
   * After a match: everyone still here comes back; seats whose players left
   * open up. The next match gets a new map from the same settings (a new
   * seed, #184), unless `sameMap` (Restart).
   */
  backToLobby(o: { sameMap?: boolean } = {}): void {
    netNote(`== back to the lobby${o.sameMap ? ' (same map)' : ''}, bringing everyone`);
    this.waiting = null;
    this.countdownUntil = -1;
    this.edit(() => {
      this.state.phase = 'lobby';
      if (!o.sameMap) this.state.seed = randomSeed();
      // bots keep their seats and the lock stays; everyone says "ready" afresh for the next match
      this.state.rows = this.state.rows.map((r) => (r.k !== 'human' ? r : r.peer !== this.t.self && !this.connected.has(r.peer) ? { k: 'open', team: r.team } : { ...r, ready: undefined }));
    });
  }

  update(): void {
    // before a match, everyone gets the room again now and then: a change lost on the way is made good (#214)
    if (this.state.phase !== 'playing' && this.o.clock() - this.sentAt >= RESEND_MS) this.broadcast();
    if (this.state.phase === 'starting' && this.countdownUntil >= 0 && this.o.clock() >= this.countdownUntil) {
      // the same checks as Start: a room that changed under the countdown mustn't quietly play another match type (#222)
      if (players(this.state) >= 2 && this.mySeat >= 0 && !roomProblem(this.state)) this.launch();
      else this.cancelStart();
    }
    const w = this.waiting;
    if (!w) return;
    const guests = w.go.seats.filter((s) => s.peer !== null && this.connected.has(s.peer));
    if (guests.every((s) => w.ready.has(s.peer!)) || this.o.clock() >= w.until) {
      this.waiting = null;
      this.onGo?.(w.go);
    }
  }

  /**
   * The host leaves the room before a match (#184): the next player runs it
   * (the same order as hosting a match). Our seat opens, everyone is told,
   * and the one taking over gets the seat tokens. Returns who, or null when
   * nobody's left to take it (the room ends). Close the lobby a moment after,
   * so the word gets out first.
   */
  handOff(): string | null {
    if (this.state.phase === 'playing') return null; // a match moves hosting itself (#166)
    const to = nextHost(this.state, (p) => this.connected.has(p), this.t.self);
    if (!to) return null;
    this.countdownUntil = -1;
    const me = this.mySeat;
    this.edit(() => {
      this.state.phase = 'lobby';
      if (me >= 0) this.state.rows[me] = { k: 'open', team: this.state.rows[me].team };
    });
    const tokens = JSON.stringify([...new Set([...this.seenTokens, ...(this.o.ownToken ? [this.o.ownToken] : [])])]);
    for (const r of this.state.rows) if (r.k === 'human') this.send(r.peer, { k: 'pass', to, tokens: r.peer === to && tokens.length <= MAX_LOBBY ? tokens : '' });
    return to;
  }

  // ---- guests -----------------------------------------------------------------

  private receive(peer: string, m: Msg): void {
    switch (m.k) {
      case 'hello':
        return this.hello(peer, m);
      case 'pick':
        return this.pick(peer, m.seat, m.team, m.char);
      case 'name':
        return this.rename(peer, m.name);
      case 'ready':
        this.waiting?.ready.add(peer);
        return this.update();
      case 'lobby': {
        // another player hosting this room, mid-match: two picked it up from their saves (#191)
        const s = parseLobby(m.state);
        if (s && s.host === peer && s.phase === 'playing' && this.state.phase === 'playing' && peer !== this.t.self) this.onRival?.(peer, peer < this.t.self);
        return;
      }
      case 'mark': {
        const seat = seatOf(this.state, peer);
        const r = this.state.rows[seat];
        if (this.state.phase !== 'lobby' || seat < 0 || r.k !== 'human' || !!r.ready === m.ready) return;
        return this.edit(() => (this.state.rows[seat] = { ...r, ready: m.ready || undefined }));
      }
      default:
        return;
    }
  }

  private hello(peer: string, m: Extract<Msg, { k: 'hello' }>): void {
    this.connected.add(peer);
    if (m.proto !== PROTOCOL_VERSION || m.build !== this.o.build) return this.send(peer, { k: 'refuse', reason: 'This room runs a different version of the game. Refresh the page to update, then open the link again.' });
    // "who runs this room?" (#202): we do, and every other player says so too (#208). The hello with the token, to us alone, decides the rest
    if (m.query) return this.send(peer, { k: 'host', peer: this.t.self });
    if (seatOf(this.state, peer) >= 0) {
      // a guest says hello again when its link to us comes back, or to a new host (#214, #184): its name may have changed meanwhile (#405)
      this.rename(peer, m.name ?? '');
      return this.send(peer, { k: 'lobby', state: this.json() });
    }
    // one token, one seat (#192): a seat whose seal this token opens is this player's, on a new connection (a reload, a duplicated tab)
    const s = seal(m.token, this.o.roomKey);
    const mine = s ? this.state.rows.findIndex((r) => r.k === 'human' && r.seal === s) : -1;
    if (mine >= 0) {
      this.rebind(peer, mine);
      // back from a reload: the name the page remembers (#405)
      return this.rename(peer, m.name ?? '');
    }
    if (this.state.phase === 'starting') return this.send(peer, { k: 'refuse', reason: 'The match is starting. Ask the host to let you in for the next one.' });
    if (this.state.phase === 'playing') return this.send(peer, { k: 'refuse', reason: 'This match has already started.' });
    // a closed room still lets back in anyone who sat here before (a reload, #184)
    if (this.state.locked && !(m.token && this.seenTokens.has(m.token))) return this.send(peer, { k: 'refuse', reason: 'The host has closed this room to new players. Ask them to reopen it.' });
    // an open seat, or else a bot's: bots step aside for people (#184)
    let seat = firstOffered(this.state, 'open');
    if (seat < 0) seat = firstOffered(this.state, 'bot');
    if (seat < 0) return this.send(peer, { k: 'refuse', reason: 'This room is full.' });
    if (m.token) this.seenTokens.add(m.token);
    const name = this.state.names ? this.freeName(m.name ?? '', seat) : '';
    this.edit(() => {
      this.state.rows[seat] = { k: 'human', team: smallestTeam(this.state, seat), peer, char: this.freeChar(m.char >>> 0, -1), mobile: m.mobile, ...(m.cell ? { cell: true } : {}), ...(s ? { seal: s } : {}), ...(name ? { name } : {}) };
      // a newcomer takes a colour from their team's family (#410)
      recolorRows(this.state, (i) => i !== seat);
    });
  }

  /** `{ seal }` for a token, or nothing for none (#192) */
  private sealOf(token: string | undefined): { seal?: string } {
    const s = seal(token ?? '', this.o.roomKey);
    return s ? { seal: s } : {};
  }

  /**
   * Seat `seat`'s player is here on a new connection (#164, #192): a reload,
   * or the same page open twice, where the newer one has the seat. Mid-match
   * they get the match too.
   */
  private rebind(peer: string, seat: number): void {
    const row = this.state.rows[seat] as Extract<SeatRow, { k: 'human' }>;
    const old = row.peer;
    const playing = this.state.phase === 'playing';
    // our own seat: this room is already open here, in this tab
    if (old === this.t.self) return this.send(peer, { k: 'refuse', reason: 'You’re already hosting this room in another tab or window.' });
    this.edit(() => {
      this.state.rows[seat] = playing ? { ...row, peer } : { ...row, peer, ready: undefined };
      if (this.state.runner === old) this.state.runner = peer;
    });
    if (playing) {
      this.onRejoin?.(seat, peer, old);
      const runner = this.runnerOf?.() ?? null;
      this.send(peer, { k: 'start', setup: this.setupJson, seat, tick: 1, ...(runner && runner !== this.t.self ? { runner } : {}) });
    }
    if (this.connected.has(old)) {
      const what = playing ? 'joined this match' : 'opened this room';
      this.send(old, { k: 'refuse', reason: `You ${what} again from another tab or window, so this one has left it.` });
    }
  }

  private pick(peer: string, seat: number, team: number, char: number): void {
    if (this.state.phase !== 'lobby') return;
    const from = seatOf(this.state, peer);
    if (from < 0) return;
    const row = this.state.rows[from] as Extract<SeatRow, { k: 'human' }>;
    let to = from;
    if (seat !== from && seat < seatCount(this.state) && this.state.rows[seat]?.k === 'open') to = seat;
    const name = playerCharacter(char >>> 0).name;
    const taken = this.namesBut(from).includes(nameKey(name));
    const t = Math.max(0, Math.min(teamsOf(this.state) - 1, team | 0));
    this.edit(() => {
      this.state.rows[from] = { k: 'open', team: from };
      this.state.rows[to] = { ...row, peer, team: t, char: taken ? row.char : char >>> 0 };
      // A new team, same colour: deal one from the team's family (#410). A colour picked by hand stays.
      if (to === from && t !== row.team) recolorRows(this.state, (i) => i !== to);
    });
  }

  /**
   * A player's typed name (#405), in the lobby, while the room allows it:
   * cleaned, and made unique. '' goes back to their character's name.
   */
  private rename(peer: string, raw: string): void {
    const seat = seatOf(this.state, peer);
    const r = this.state.rows[seat];
    if (this.state.phase !== 'lobby' || !this.state.names || r?.k !== 'human') return;
    const name = this.freeName(raw, seat);
    if ((r.name ?? '') === name) return;
    this.edit(() => {
      const { name: _, ...rest } = r;
      this.state.rows[seat] = name ? { ...rest, name } : rest;
    });
  }

  /**
   * `raw` cleaned, with a number added when it reads like the name of anyone
   * else in the room (#405): what they show as, or their character's, which
   * shows if they clear theirs. '' for no name.
   */
  private freeName(raw: string, seat: number): string {
    const name = cleanName(raw);
    if (!name) return '';
    // the colours too: a bot in a match goes by its colour, and so does a seat a bot takes over (#164)
    return uniqueName(name, [...this.state.rows.flatMap((r, i) => (i === seat || r.k !== 'human' ? [] : [rowName(r, true)!, playerCharacter(r.char).name])), ...FACTION_NAMES]);
  }

  /**
   * Every name the others in the room may show as (#405), as `nameKey`s: the
   * one they typed and their character's, as the host can switch custom
   * names off at any time.
   */
  private namesBut(seat: number): string[] {
    return this.state.rows.flatMap((r, i) => (i === seat || r.k !== 'human' ? [] : [nameKey(rowName(r, true)!), nameKey(playerCharacter(r.char).name)]));
  }

  /** `want`, or the next seed after it whose name nobody else in the room may show as */
  private freeChar(want: number, except: number): number {
    const names = new Set(this.namesBut(except));
    let c = want;
    for (let k = 0; k < 100 && names.has(nameKey(playerCharacter(c).name)); k++) c = (Math.imul(c ^ 0x9e3779b9, 0x85ebca6b) + k) >>> 0;
    return c;
  }

  private lost(peer: string): void {
    this.connected.delete(peer);
    if (this.state.phase === 'playing') return; // in a match, the sequencer's away policy decides
    const seat = seatOf(this.state, peer);
    if (seat >= 0) this.edit(() => (this.state.rows[seat] = { k: 'open', team: this.state.rows[seat].team }));
    // too few left for a match: the countdown stops
    if (this.state.phase === 'starting' && players(this.state) < 2) this.cancelStart();
  }

  // ---- plumbing ---------------------------------------------------------------

  private json(): string {
    const j = JSON.stringify(this.state);
    if (j.length > MAX_LOBBY) throw new Error('lobby: state too large');
    return j;
  }

  private edit(fn: () => void): void {
    fn();
    this.settle();
    this.broadcast();
    this.onChange?.(this.state);
  }

  /**
   * After every edit (#392): a seat just taken gets the next place in the
   * list, and a team past the room's format comes back into it.
   */
  private settle(): void {
    const rows = this.state.rows;
    let next = rows.reduce((m, r) => Math.max(m, seated(r) && r.order !== undefined ? r.order + 1 : m), 0);
    rows.forEach((r, i) => {
      if (seated(r) && r.order === undefined) rows[i] = { ...r, order: next++ };
    });
    if (this.state.teams && this.state.teamCount) rows.forEach((r, i) => seated(r) && r.team >= this.state.teamCount! && (rows[i] = { ...r, team: smallestTeam(this.state, i) }));
  }

  /** the whole state to every player in the room */
  private broadcast(): void {
    const json = this.json();
    this.sentAt = this.o.clock();
    for (const r of this.state.rows) if (r.k === 'human' && r.peer !== this.t.self) this.send(r.peer, { k: 'lobby', state: json });
  }

  private send(peer: string, m: Msg): void {
    this.t.send(peer, encodeMsg(m));
  }

  /** Stop listening, and give the view back to the router: nothing of this lobby's fires after. */
  close(): void {
    this.t.onMessage = null;
    this.t.onPeer = null;
    this.t.onLink = null;
    this.t.close();
  }
}
