/**
 * A multiplayer room's lifecycle (#162, moved out of main.ts in #331): the
 * multiplayer menu, opening a room and its transport, the lobby on it,
 * hosting passing between players, saving and resuming a room's match, and
 * leaving. The multiplayer module itself (`net/mp`) loads on first use.
 *
 * The in-match UI (the pause menu and the desync card) is `InMatchUi`
 * (inMatch.ts), reached through `MatchUi`.
 */

import { BUILD } from '../../game/replay/recording';
import type { Character } from '../../game/character';
import type { GameView } from '../../game/view';
import { allMatches, deleteMatch, loadMatch, saveMatch } from '../../game/replay/store';
import { FACTION_HEX } from '../../content/factions';
import { MATCH_NAMES } from '../../render/palette';
import type { DesyncReport } from '../../net/lockstep/desync';
import { relayOnly } from '../../net/transport/ice';
import type { GuestLobby, HostGo, HostLobby, HostLobbyOptions, LobbyState, StartInfo } from '../../net/lobby';
import { roomRules } from '../../net/lobby';
import type { MatchSave } from '../../net/match/save';
import type { Router, Transport } from '../../net/transport/transport';
import type { MatchSetup } from '../../sim/setup';
import { isMobile, onCellData } from '../../ui/common/mobile';
import { formatTime } from '../../ui/common/format';
import type { LobbyView } from '../../ui/lobby';
import { endNetSpec, leaveConfirm } from '../../ui/lobby/roomExit';
import { endButtons, endScreen } from '../../ui/menu/end';
import { loadPrefs, matchRules, randomSeed } from '../../game/matchSetup';
import { lacksPlaytest } from '../../sim/playtest';
import { lagLink } from '../dev/lag';
import { netLog } from '../dev/netdebug';
import type { AppContext } from '../context';
import { loadFailedCard, type Lazy } from '../lazy';
import { partFor } from '../tacticalPart';
import { InMatchUi } from './inMatch';
import { addTold, hostsAgain, loadHosted, loadTold, parseRoom, roomCode, saveHosted, seatToken, setSeatToken } from './storage';
import { loadEchoes, saveEchoes } from './echoPref';
import { drawEchoes } from '../../render/echoes';
import { echoFeedback } from '../../game/view/echoFeedback';
import { sceneHooks } from '../../render/scene';

// Echoes (#443) are a room rule: their drawing and feedback come with this chunk.
sceneHooks.echoes = drawEchoes;
sceneHooks.echoFeedback = echoFeedback;

/** the multiplayer code, loaded on first use */
export type Mp = typeof import('../../net/mp');
let mpModule: Promise<Mp> | null = null;
const loadMp = (): Promise<Mp> => (mpModule ??= import('../../net/mp'));

/** A Tactical match's code didn't load (#456). */
const NO_CODE = 'Couldn’t load the match. Check your connection, then reload the page.';

/** A multiplayer room this tab is in (#162): its lobby, and the screen showing it. */
export interface Room {
  id: string;
  secret: string;
  /** we run the room: from the start, or since hosting passed to us (#166) */
  host: boolean;
  link: string;
  /** the characters on offer to us, for the room's screen */
  choices: Character[];
  /** this room's match as we saved it when everyone lost touch (#191): ours to pick up if nobody hosts it */
  save: MatchSave | null;
  /**
   * our seat token here (#164), read once: every hello, take-over and save
   * uses this one, so a save matches our seat's seal even with no
   * sessionStorage (#191)
   */
  token: string;
  view: LobbyView;
  router: Router | null;
  lobby: HostLobby | GuestLobby | null;
  /** the lobby state the screen last showed, for join and leave notices (#184) */
  seen: LobbyState | null;
  /** measures our links to the others every few seconds, for the roster (#184) */
  linkPoll: ReturnType<typeof setInterval> | null;
}

/** What the room asks of the shell it lives in. */
export interface RoomShell {
  /** the battle behind the menus */
  startDemo(): void;
  /** a phone keeps its screen on through a room match (#193) */
  syncAwake(): void;
}

/** What the room asks of the in-match UI: the pause menu and the desync card. */
export interface MatchUi {
  /** the host paused or resumed: guests' menus follow */
  netPaused(paused: boolean): void;
  /** another player runs the match now (#166, #190): the Players table shows it */
  leaderChanged(): void;
  /** hosting moved (#190): a desync card's host buttons go with it */
  ownerChanged(): void;
  showDesync(tick: number): void;
  desyncDetail(r: DesyncReport): void;
  /** the host's word on a desync, which may come before the halt does */
  desyncNoted(tick: number, text: string): void;
  /** the match is out of our hands: no menu is open any more */
  dropMenu(): void;
  confirmNet(c: { title: string; text: string; yes: string; no?: string }, on: () => void, back?: () => void): void;
}

export class RoomLifecycle {
  /** the room the networked match came from (#162) */
  room: Room | null = null;
  /** the multiplayer module, once loaded (a room or a match implies it is) */
  mp: Mp | null = null;
  /** an Easy bot had our seat (#164): its return is worth a word */
  ownBot = false;
  /** no word from the host; the match waits while a new one is found (#166) */
  stalled = false;
  /** we lost touch with every other player (#191): the match stands still, saved (`saveFailed`: or not, storage refused) */
  lostTouch = false;
  saveFailed = false;
  /** we picked the room's match up from our save, and nobody is back yet (#191): saved again now and then, until someone is */
  private resumeKeep: ReturnType<typeof setInterval> | null = null;
  /** a Tactical room's code (loadCode): on its way, or it didn't come */
  private code: 'loading' | 'failed' | null = null;
  /** the last match the host started for us, while we load what it needs (guestGo) */
  private start: StartInfo | null = null;
  /** the match's own UI: the pause menu and the desync card (inMatch.ts, #332) */
  readonly ui: InMatchUi;

  constructor(
    private readonly app: AppContext,
    private readonly shell: RoomShell,
  ) {
    this.ui = new InMatchUi(app, this);
  }

  /** with `?lag=`, a skirmish runs over a NetSession behind a simulated link */
  async startLagged(setup: MatchSetup, scenario?: string): Promise<void> {
    const mp = (this.mp = await loadMp());
    const { localMatch } = await mp.loadLocal();
    const seat = setup.players.find((p) => p.human)?.faction ?? 0;
    // the session builds its world before startGame could load what it needs
    if (lacksPlaytest(setup.rules)) await partFor(setup.rules).get();
    this.app.startGame(setup, { scenario, match: localMatch(setup, seat, lagLink()!) });
  }

  async showMultiplayer(): Promise<void> {
    const mp = (this.mp = await loadMp());
    this.app.setModal(
      mp.multiplayerMenu({
        saved: (await allMatches()).map((m) => ({
          label: `Room ${m.room.slice(0, 4)} · ${formatTime(m.tick)} in · saved ${new Date(m.savedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}`,
          open: () => void this.openRoom(m.room, m.secret, false),
          del: () => void deleteMatch(m.room).then(() => this.showMultiplayer()),
        })),
        host: () => void this.openRoom(roomCode(10), roomCode(16), true),
        join: (link) => {
          const r = parseRoom(link);
          if (r) void this.openRoom(r.id, r.secret, false);
        },
        back: () => this.app.setModal(null),
      }),
    );
  }

  /** Join the room in the URL's hash, unless already in it. */
  joinFromHash(): void {
    const r = parseRoom(location.hash);
    if (!r || this.room?.id === r.id) return;
    if (this.app.state.game) {
      this.app.endGame();
      this.shell.startDemo();
      this.app.setScreen(null);
    }
    void this.openRoom(r.id, r.secret, false);
  }

  /**
   * The room's transport. Over WebRTC, ask our Worker for relay (TURN)
   * credentials first (#163); without them only direct connections work.
   */
  private async openTransport(mp: Mp, id: string, secret: string, view: LobbyView): Promise<Transport> {
    if (new URLSearchParams(location.search).get('net') === 'local') return mp.broadcastTransport(id);
    const relay = relayOnly();
    const turn = await mp.fetchTurn(id);
    if (relay && !turn) throw new Error('Hide my IP is on, but the relay can’t be reached right now, so you can’t connect. Turn it off in Settings, or try again later.');
    return mp.webrtcTransport({
      room: id,
      secret,
      ice: { turn: turn ?? undefined, relayOnly: relay },
      onError: () =>
        view.status(
          turn ? 'A player was found but couldn’t connect, even through the relay. Check your connection and try again.' : 'A player was found but couldn’t connect directly, and the relay isn’t available. One of your networks may be blocking it.',
          true,
        ),
    });
  }

  /** Host a room, or join one: the lobby screen, then the transport, then the lobby on it. */
  private async openRoom(id: string, secret: string, host: boolean): Promise<void> {
    this.closeRoom();
    const raw = host ? null : loadHosted(id);
    // a match from this room we saved when everyone lost touch (#191): our seat by its token, from any tab.
    // Not when we'll host it (a reload of a room we ran), and alongside loading the multiplayer code
    const hosting = host || hostsAgain(raw);
    const [mp, found] = await Promise.all([loadMp(), hosting ? null : loadMatch(id)]);
    this.mp = mp;
    // this tab ran this room before a reload, and nobody took it over: run it again (#184)
    const hosted = raw ? mp.parseLobby(raw) : null;
    if (hosted?.phase === 'lobby' || hosted?.phase === 'starting') host = true;
    const save = host ? null : found;
    if (save) setSeatToken(id, save.token);
    const token = save?.token || seatToken(id);
    const hash = `#room=${id}.${secret}`;
    history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
    const link = `${location.origin}${location.pathname}${location.search}${hash}`;
    const last = mp.loadCharacter();
    const choices = mp.characterChoices(last ? 3 : 4, last ? [last.name] : []);
    if (last) choices.unshift(last);
    const room: Room = { id, secret, host, link, choices, save, token, view: null as unknown as LobbyView, router: null, lobby: null, seen: null, linkPoll: null };
    const view = (room.view = this.roomView(mp, room));
    this.room = room;
    this.app.setModal(view.el);
    view.render(null, '', false);
    view.status(host ? 'Opening the room…' : 'Connecting to the room…');
    let t: Transport;
    try {
      t = await this.openTransport(mp, id, secret, view);
    } catch (e) {
      view.fail('Couldn’t connect', e instanceof Error && e.message.startsWith('Hide my IP') ? e.message : 'Couldn’t open the room. Check your connection and try again.', true);
      return;
    }
    if (this.room !== room) return t.close(); // left while it opened
    const router = new mp.Router(t);
    room.router = router;
    mp.netNote(`== room ${id} as ${mp.short(t.self)}${host ? ' (host)' : ''}${hosted ? ' (reclaimed after a reload)' : ''}, told before: ${loadTold(id).map(mp.short).join(' ') || 'none'}`);
    const clock = () => performance.now();
    if (host) {
      room.lobby = this.wireHostLobby(
        new mp.HostLobby(router.view(mp.LOBBY_KINDS), {
          build: BUILD,
          char: choices[0].seed,
          name: mp.loadName(),
          prefs: loadPrefs(),
          echoes: loadEchoes(),
          seed: hosted?.seed ?? randomSeed(),
          clock,
          mobile: isMobile(),
          cell: onCellData(),
          ownToken: token,
          roomKey: `${id}.${secret}`,
          takeOver: hosted ? { state: hosted, connected: [], reclaim: true } : undefined,
        }),
      );
      if (hosted) room.lobby.announce();
      room.seen = structuredClone(room.lobby.state);
      view.status('Send the link to your friends. They appear here as they join.');
    } else {
      room.lobby = this.wireGuestLobby(new mp.GuestLobby(router.view(mp.LOBBY_KINDS), { build: BUILD, char: choices[0].seed, name: mp.loadName(), mobile: isMobile(), cell: onCellData(), token, told: loadTold(id), clock }));
      view.status('Looking for the host…');
    }
    room.linkPoll = setInterval(() => this.pollLinks(room), 3000);
    this.renderRoom();
  }

  /** How our link to each player in the room is doing (#184): ping, and whether it's through the relay. */
  private pollLinks(room: Room): void {
    const t = room.router?.transport;
    const s = room.lobby?.state;
    if (this.room !== room || this.app.state.game || !t?.linkInfo || !s) return;
    const peers = s.rows.flatMap((r) => (r.k === 'human' && r.peer !== t.self ? [r.peer] : []));
    void Promise.all(peers.map(async (p) => [p, await t.linkInfo!(p).catch(() => ({}))] as const)).then((got) => {
      if (this.room === room) room.view.links(new Map(got));
    });
  }

  /** Who came and went since the screen last looked (#184): a note and a sound for each. */
  private rosterNews(st: LobbyState): void {
    const r = this.room, mp = this.mp;
    if (!r || !mp) return;
    const prev = r.seen;
    r.seen = structuredClone(st);
    if (this.app.state.game) return; // mid-match, the match says who's away
    const self = r.router?.transport.self;
    const { joined, left } = mp.rosterChanges(prev, st);
    for (const seat of joined) {
      const row = st.rows[seat];
      if (row.k !== 'human' || row.peer === self) continue;
      r.view.notice(`${mp.playerName(st, row)} joined`, FACTION_HEX[seat]);
      this.app.sfx.joined();
    }
    for (const l of left) {
      r.view.notice(`${l.name} left`, FACTION_HEX[l.seat]);
      this.app.sfx.left();
    }
  }

  /** The room's screen: with the host's controls when we run the room. */
  private roomView(mp: Mp, room: Room): LobbyView {
    const hostLobby = () => (room.lobby instanceof mp.HostLobby ? room.lobby : null);
    return mp.lobbyScreen(room.link, room.choices, {
      leave: () => this.leaveRoom(),
      retry: () => void this.openRoom(room.id, room.secret, room.host),
      tick: (n) => this.app.sfx.countTick(n),
      ready: (on) => (room.lobby instanceof mp.GuestLobby ? room.lobby.mark(on) : undefined),
      name: (text) => {
        const name = mp.cleanName(text);
        mp.saveName(name);
        const l = room.lobby;
        if (l instanceof mp.HostLobby) l.nameOwn(name);
        else l?.rename(name);
      },
      pick: (seat, team, char) => {
        mp.saveCharacter(mp.playerCharacter(char));
        const l = room.lobby;
        if (l instanceof mp.HostLobby) l.pickOwn(seat, team, char);
        else l?.pick(seat, team, char);
      },
      host: room.host
        ? {
            map: (patch) => hostLobby()?.setMap(patch),
            teamFormat: (n) => hostLobby()?.setTeamFormat(n),
            shuffle: () => hostLobby()?.shuffleTeams(),
            setTeam: (seat, team) => hostLobby()?.setTeam(seat, team),
            moveBot: (from, to) => hostLobby()?.moveBot(from, to),
            mode: (mode) => hostLobby()?.setMode(mode),
            holder: (seat) => hostLobby()?.setHolder(seat),
            waves: (level) => hostLobby()?.setWaves(level),
            botSecs: (secs) => hostLobby()?.setBotSecs(secs),
            seed: (text) => hostLobby()?.setSeed(text),
            row: (seat, row) => hostLobby()?.setRow(seat, row),
            kick: (seat) => hostLobby()?.kick(seat),
            start: () => hostLobby()?.start(),
            cancel: () => hostLobby()?.cancelStart(),
            lock: (on) => hostLobby()?.setLocked(on),
            fillBots: () => hostLobby()?.fillBots(),
            randomMap: (on) => hostLobby()?.setRandomMap(on),
            runner: (peer) => hostLobby()?.setRunner(peer),
            names: (on) => hostLobby()?.setCustomNames(on),
            echoes: (on) => {
              saveEchoes(on);
              hostLobby()?.setEchoes(on);
            },
            rules: (r) => hostLobby()?.setRules(r),
          }
        : undefined,
    });
  }

  private wireHostLobby(lobby: HostLobby): HostLobby {
    lobby.onChange = (st) => {
      this.rosterNews(st);
      this.renderRoom();
      this.peersChanged();
      // kept for a reload (#184); a match moves hosting its own way
      if (this.room) saveHosted(this.room.id, st.phase === 'playing' ? null : st);
    };
    lobby.onGo = (go) => this.hostGo(go);
    // a guest reloaded mid-match and proved their seat: it answers to their new connection (#164)
    lobby.onRejoin = (seat, peer) => this.app.state.match?.rebind(seat, peer);
    // a rejoining player talks to whoever runs the match (#190)
    lobby.runnerOf = () => this.app.state.match?.runnerPeer ?? null;
    // two of us picked the match up from our saves at once (#191): one keeps it
    lobby.onRival = (_peer, yieldToIt) => {
      if (yieldToIt) this.yieldRoom();
    };
    return lobby;
  }

  private wireGuestLobby(lobby: GuestLobby): GuestLobby {
    const status = (text: string, error = false) => this.room?.view.status(text, error);
    lobby.onChange = (st) => {
      this.peersChanged();
      // in: say so, once (#184)
      const self = this.room?.router?.transport.self;
      const wasIn = !!this.room?.seen?.rows.some((r) => r.k === 'human' && r.peer === self);
      if (!wasIn && st.rows.some((r) => r.k === 'human' && r.peer === self)) this.app.sfx.joined();
      this.rosterNews(st);
      // back in the lobby while the match was still on: the host ended it (#183)
      const ended = st.phase === 'lobby' && !!this.app.state.match && !this.app.state.game?.world.over;
      status(ended ? 'The host ended the match.' : st.phase === 'playing' ? 'The match is starting…' : '');
      this.renderRoom();
      // the host brought everyone back after a match
      if (st.phase === 'lobby' && this.app.state.match) this.backToRoom();
    };
    lobby.onRefused = (why) => {
      // mid-match: this tab's seat moved to another tab (#164), or the host removed us
      if (this.app.state.match && this.mp) {
        this.app.input.enabled = false;
        this.app.setModal(this.mp.messageCard('You left this match', why, [{ label: 'Menu', primary: true, on: () => this.leaveRoom() }]));
        return;
      }
      // a version mismatch won't go away by trying again
      this.room?.view.fail(/removed you/.test(why) ? 'Removed from the room' : 'Couldn’t join', why, !/different version|removed you/.test(why));
    };
    // in a match, the match itself watches the host (and finds a new one, #166)
    lobby.onNoHost = (why) => {
      this.mp?.netNote(`!! no host (${why}): ${lobby.debug()}`);
      if (this.app.state.match) return;
      // nobody runs the match we saved (#191): ours to pick up
      if (this.room?.save) return this.offerResume();
      this.roomLost(why);
    };
    lobby.onHostLink = (state) => {
      if (this.app.state.match) return;
      if (state === 'lost') status('Lost connection to the host. Reconnecting…', true);
      else status(lobby.state?.phase === 'playing' ? 'The match is starting…' : '');
    };
    lobby.onStart = (st) => this.guestGo(st);
    // who has our token (#202), for a reload to go straight to them
    lobby.onTold = (peer) => {
      if (this.room) addTold(this.room.id, peer);
    };
    // the host left the room before a match, and passed it on (#184)
    lobby.onPass = (to, mine, tokens) => {
      if (mine) return this.becomeLobbyHost(tokens);
      const row = lobby.state?.rows.find((r) => r.k === 'human' && r.peer === to);
      if (row?.k === 'human' && this.mp && lobby.state) this.room?.view.notice(`${this.mp.playerName(lobby.state, row)} is hosting the room now`);
    };
    return lobby;
  }

  /** The host left the room before a match, and it's ours to run now (#184): its state, everyone still in it, its seat tokens. */
  private becomeLobbyHost(tokens: string[]): void {
    const r = this.room, mp = this.mp;
    if (!r?.router || !mp || r.host || !(r.lobby instanceof mp.GuestLobby) || !r.lobby.state) return;
    const old = r.lobby;
    const st = old.state!;
    old.close();
    const self = r.router.transport.self;
    const connected = st.rows.flatMap((row) => (row.k === 'human' && row.peer !== self && row.peer !== st.host ? [row.peer] : []));
    const lobby = this.takeOverRoom(r, mp, { char: this.ownChar(st), seed: st.seed, takeOver: { state: st, connected, tokens } });
    r.seen = structuredClone(lobby.state);
    if (!this.app.state.game) this.app.setModal(r.view.el);
    lobby.announce();
    r.view.notice('You’re hosting the room now');
    r.view.status('The host left, so the room is yours to run.');
    this.renderRoom();
  }

  /**
   * We hosted the room, and another player hosts the match now (#166): we
   * were cut off and it moved on without us. The room goes with the match:
   * follow the new host's lobby, so there's never two.
   */
  private becomeRoomGuest(leader: string): void {
    const r = this.room, mp = this.mp;
    if (!r?.router || !mp || !r.host || !(r.lobby instanceof mp.HostLobby)) return;
    const old = r.lobby;
    old.close();
    r.host = false;
    r.view.destroy();
    r.view = this.roomView(mp, r);
    const lobby = this.wireGuestLobby(new mp.GuestLobby(r.router.view(mp.LOBBY_KINDS), { build: BUILD, char: this.ownChar(old.state), name: mp.loadName(), mobile: isMobile(), cell: onCellData(), token: r.token, told: loadTold(r.id), clock: () => performance.now() }));
    lobby.follow(leader);
    lobby.state = { ...old.state, host: leader };
    r.lobby = lobby;
  }

  /** The character we play in this room: our row's, else the one we came in with. */
  private ownChar(s: LobbyState | null): number {
    const self = this.room?.router?.transport.self;
    const row = s?.rows.find((r) => r.k === 'human' && r.peer === self);
    return row?.k === 'human' ? row.char : (this.room?.choices[0].seed ?? 0);
  }

  /** Nobody hosts the match we saved (#191): pick it up from our save, or go. */
  private offerResume(): void {
    const save = this.room?.save, mp = this.mp;
    if (!save || !mp) return;
    // saved by an older version (#389): say so now, not after Resume
    if (mp.olderSave(save)) return this.cantResume(this.room!.id, true);
    const ago = Math.max(1, Math.round((Date.now() - save.savedAt) / 60_000));
    const when = ago < 60 ? `${ago} min ago` : new Date(save.savedAt).toLocaleString();
    this.app.setModal(
      mp.messageCard(
        'Nobody’s hosting this match',
        `You saved it ${when}, ${formatTime(save.tick)} in. Pick it up from your save and you host it: the others get their seats back by opening the same link.`,
        [
          { label: 'Back to menu', on: () => this.leaveRoom() },
          { label: 'Resume the match', primary: true, on: () => this.resumeSaved() },
        ],
      ),
    );
  }

  /**
   * Run the room's match again from our save (#191): the room as we last saw
   * it, the match from where it stood. Checked first, so a save that can't
   * be picked up never leaves the room half torn down. The save stays until
   * someone is back: if this page goes too, it can be picked up again.
   */
  private resumeSaved(): void {
    const r = this.room, mp = this.mp, save = r?.save;
    if (!r?.router || !mp || !save || !(r.lobby instanceof mp.GuestLobby)) return;
    // a saved Tactical match needs its code (#456) before its world is built
    if (lacksPlaytest(save.setup.rules)) {
      return void partFor(save.setup.rules).get().then(
        () => this.room === r && this.resumeSaved(),
        () => this.room === r && this.app.setModal(loadFailedCard(() => this.leaveRoom())),
      );
    }
    // a host turned up meanwhile (another player picked it up): theirs it is, we rejoin it
    if (r.lobby.host) return;
    if (!mp.canResume(save, `${r.id}.${r.secret}`)) return this.cantResume(r.id);
    r.lobby.close();
    r.save = null;
    try {
      const own = save.lobby.rows[save.seat];
      const lobby = this.takeOverRoom(r, mp, { char: own?.k === 'human' ? own.char : r.choices[0].seed, seed: save.lobby.seed, takeOver: { state: save.lobby, connected: [], setup: save.setup, resume: true } });
      lobby.announce();
      r.seen = structuredClone(lobby.state);
      const match = mp.NetMatch.resume(r.router.view(mp.MATCH_KINDS), save);
      this.app.startGame(save.setup, { seat: save.seat, match });
    } catch (e) {
      console.warn('couldn’t resume the match', e);
      return this.cantResume(r.id);
    }
    // saved again now and then while we wait, so a crash loses little; the first player back ends it
    this.resumeKeep = setInterval(() => this.saveRoomMatch(), 30_000);
  }

  /** The save can't be picked up (#191): say so, and offer to forget it. */
  private cantResume(room: string, older = false): void {
    const mp = this.mp;
    this.closeRoom();
    if (!mp) return this.app.showMenu();
    const why = older
      ? 'It was saved by an older version of the game, which this one can’t pick up.'
      : 'It doesn’t match your seat in that room, so the others couldn’t rejoin you. This happens when the browser wouldn’t keep your seat for the room.';
    this.app.setModal(
      mp.messageCard('This save can’t be picked up', why, [
        { label: 'Back to menu', on: () => this.app.showMenu() },
        { label: 'Delete it', primary: true, on: () => void deleteMatch(room).then(() => this.app.showMenu()) },
      ]),
    );
  }

  /** A player is back in the match we picked up (#191): no need for the save any more. */
  private resumeDone(): void {
    if (this.resumeKeep) clearInterval(this.resumeKeep);
    this.resumeKeep = null;
    if (this.room) void deleteMatch(this.room.id);
  }

  /** Two of us picked this match up at once (#191): the other keeps it; we rejoin theirs, from our save, by our token. */
  private yieldRoom(): void {
    const r = this.room;
    if (!r) return;
    if (this.resumeKeep) clearInterval(this.resumeKeep);
    this.resumeKeep = null;
    const { id, secret } = r;
    // save where we stand first, so the rejoin finds a save and our token
    void this.saveRoomMatch().then(() => {
      this.app.endGame();
      this.closeRoom();
      void this.openRoom(id, secret, false);
    });
  }

  /** The room's match, saved as it stands (#191). False when storage refused it. */
  private async saveRoomMatch(): Promise<boolean> {
    const r = this.room, m = this.app.state.match;
    const lobby = r?.lobby?.state;
    if (!r || !m || !lobby) return false;
    return saveMatch({ ...m.exportSave(), room: r.id, secret: r.secret, savedAt: Date.now(), token: r.token, lobby: structuredClone(lobby) });
  }

  /** We lost touch with everyone (#191): save the match where it stands; someone's back: the save goes. */
  private lostAll(on: boolean): void {
    this.lostTouch = on;
    this.saveFailed = false;
    const r = this.room;
    if (!r || !this.app.state.match) return;
    if (!on) return void deleteMatch(r.id);
    void this.saveRoomMatch().then((ok) => (this.saveFailed = !ok));
  }

  /** The room's rows changed mid-match (a rejoin under a new peer id): the match's list of who could host follows (#166). */
  private peersChanged(): void {
    const s = this.room?.lobby?.state;
    if (this.app.state.match && this.app.state.game && s?.phase === 'playing') this.app.state.match.updatePeers(this.mp!.matchPeers(s, this.app.state.game.setup));
  }

  /**
   * Hosting passed to us mid-match (#166): the room comes too. Its state as
   * we last saw it, run from here; its rows carry every seat's seal, so a
   * player who reloads gets their seat back from us (#192).
   */
  private becomeRoomHost(): void {
    const r = this.room, mp = this.mp, m = this.app.state.match;
    if (!r?.router || !mp || !m || r.host || !(r.lobby instanceof mp.GuestLobby) || !r.lobby.state) return;
    const old = r.lobby;
    old.close();
    const lobby = this.takeOverRoom(r, mp, { char: this.ownChar(old.state), seed: old.state!.seed, takeOver: { state: old.state!, connected: m.livePeers(), setup: m.session.setup } });
    lobby.announce();
  }

  /**
   * We run the room from here on (#184, #166, #191): a host lobby taken over
   * from `takeOver`, with our token and the room's key, and a host's screen.
   * The caller has closed the lobby before it, and announces this one.
   */
  private takeOverRoom(r: Room, mp: Mp, o: { char: number; seed: string; takeOver: NonNullable<HostLobbyOptions['takeOver']> }): HostLobby {
    r.host = true;
    r.view.destroy();
    r.view = this.roomView(mp, r);
    const lobby = new mp.HostLobby(r.router!.view(mp.LOBBY_KINDS), {
      build: BUILD,
      char: o.char,
      prefs: loadPrefs(),
      seed: o.seed,
      clock: () => performance.now(),
      mobile: isMobile(),
      cell: onCellData(),
      ownToken: r.token,
      roomKey: `${r.id}.${r.secret}`,
      takeOver: o.takeOver,
    });
    r.lobby = this.wireHostLobby(lobby);
    return lobby;
  }

  private renderRoom(): void {
    const r = this.room;
    if (!r?.lobby || !r.router) return;
    const l = r.lobby;
    const rules = l.state ? matchRules(roomRules(l.state), l.state.mode) : undefined, lacking = lacksPlaytest(rules);
    if (lacking) this.loadCode(r, partFor(rules));
    else if (this.code === 'failed') {
      // back to Rush: the room can play after all
      this.code = null;
      r.view.status('');
    }
    r.view.render(l.state, r.router.transport.self, r.host && !lacking && (l as HostLobby).canStart());
  }

  /**
   * The code a room's match needs (#456), loaded while everyone waits: the
   * host's Start stays off until it is here, so a countdown never ends on a
   * host who can't play the match. A Rush room loads the varied maps only.
   */
  private loadCode(r: Room, part: Lazy<unknown>): void {
    if (this.code === 'loading') return;
    const failed = this.code === 'failed';
    this.code = 'loading';
    part.get().then(
      () => {
        this.code = null;
        if (failed) this.room?.view.status('');
        this.renderRoom();
      },
      () => {
        this.code = 'failed';
        if (this.room === r) r.view.status(NO_CODE, true);
      },
    );
  }

  /** The host's lobby says go: every guest is ready. */
  private hostGo(go: HostGo): void {
    const r = this.room;
    if (!r?.router || !this.mp) return;
    this.app.startGame(go.setup, { seat: go.hostSeat, match: this.mp.NetMatch.host(r.router.view(this.mp.MATCH_KINDS), go) });
  }

  private guestGo(s: StartInfo): void {
    const r = this.room;
    const mp = this.mp;
    if (!r?.router || r.host || !mp) return;
    // A Tactical match's code (#456), if it hasn't come yet: the session builds its world before startGame could load it.
    // Without it, a reload gets the page this seat back (#164).
    // By the time it comes the host may have ended this match, or started another: then this start is void.
    this.start = s;
    if (lacksPlaytest(s.setup.rules)) {
      const still = () => this.room === r && this.start === s && r.lobby?.state?.phase !== 'lobby';
      return void partFor(s.setup.rules).get().then(() => still() && this.guestGo(s), () => still() && r.view.status(NO_CODE, true));
    }
    // back after a reload (#164): the match is under way, a snapshot of it is on its way
    const resume = s.tick > 0;
    try {
      const st = (r.lobby as GuestLobby).state;
      // every human seat, to take over hosting if it comes to that (#166)
      const peers = st ? mp.matchPeers(st, s.setup) : [];
      // the host may not be who runs the match (#190)
      const owner = st ? mp.seatOf(st, st.host) : undefined;
      // the host's "Runs the match" choice (#190): whoever runs it later honours it too
      const pinned = st?.runner ? mp.seatOf(st, st.runner) : -1;
      const match = mp.NetMatch.guest(r.router.view(mp.MATCH_KINDS), s.setup, s.seat, s.runner ?? s.host, {
        resume,
        peers,
        botMs: (st?.botSecs ?? 60) * 1000,
        owner,
        // no lobby yet: the host by peer, found once the list of players has them
        ownerPeer: owner === undefined ? s.host : undefined,
        runnerSeat: pinned >= 0 ? pinned : undefined,
      });
      // back in a match we'd saved (#191): once its world is ours, the save is done with
      if (resume && r.save) {
        const id = r.id;
        match.session.onAdopt = () => {
          r.save = null;
          void deleteMatch(id);
        };
      }
      this.app.startGame(s.setup, { seat: s.seat, match });
    } catch {
      r.view.status('The host sent a match this version can’t play.', true);
      return;
    }
    if (!resume) (r.lobby as GuestLobby).ready();
  }

  /** After a match: back to the room's lobby (the host brings everyone). */
  backToRoom(sameMap = false): void {
    const r = this.room;
    if (!r) return this.app.showMenu();
    if (!r.host) this.mp?.netNote('== back in the room: the host brought us');
    if (r.host) (r.lobby as HostLobby | null)?.backToLobby({ sameMap });
    this.app.endGame();
    // nothing runs behind the room (#184): the menu starts the demo again when we leave it
    this.app.setScreen(null);
    this.app.setModal(r.view.el);
    this.renderRoom();
  }

  /**
   * A room's end-screen buttons: Back to lobby is the host's (#233: it moves
   * with hosting). A guest waits, and leaving asks first (#292).
   */
  endNet(room: Room): { buttons: { label: string; primary?: boolean; on: () => void }[]; note?: string; wait?: boolean } {
    const spec = endNetSpec(room.host);
    const leave = () => this.ui.confirmNet(leaveConfirm('end'), () => this.leaveRoom(), () => this.app.state.endEl && this.app.setModal(this.app.state.endEl));
    return { ...spec, buttons: spec.buttons.map((b) => ({ ...b, on: b.id === 'lobby' ? () => this.backToRoom() : leave })) };
  }

  /** Who sits in a seat: in a room, the name they show as (#405), else the match's name for it (a colour, or a side with side colours on, #410). */
  seatName(seat: number): string {
    const st = this.room?.lobby?.state;
    const row = st?.rows[seat];
    return row?.k === 'human' && this.mp ? this.mp.playerName(st!, row)! : MATCH_NAMES[seat];
  }

  /** The host left, never answered, or its link dropped for good. */
  private roomLost(why: 'none' | 'left' | 'lost'): void {
    const r = this.room;
    if (!r) return;
    if (this.app.state.game && this.app.state.match) {
      this.app.input.enabled = false;
      this.ui.dropMenu();
      this.app.setModal(
        this.mp!.messageCard(
          why === 'left' ? 'The host left' : 'Lost the host',
          `${why === 'lost' ? 'The connection to the host dropped and didn’t come back. ' : ''}The match can’t go on without the host, who runs it for everyone.`,
          [{ label: 'Menu', primary: true, on: () => this.leaveRoom() }],
        ),
      );
      return;
    }
    if (why === 'left') r.view.fail('The host left', 'The host closed the room. Ask them to open a new one and send you the link.');
    else if (why === 'lost') r.view.fail('Lost the host', 'The connection to the host dropped and didn’t come back. Check your connection and try again.', true);
    else r.view.fail('No one is hosting', 'Nobody answered on this link. Check that it’s the latest one, or ask the host to open the room again.', true);
  }

  /** Leave the room for good, and go back to the menu. */
  leaveRoom(): void {
    const r = this.room, mp = this.mp;
    let linger = 0;
    if (r) {
      saveHosted(r.id, null); // leaving on purpose: a reload doesn't bring the room back
      // the host leaving before a match: the next player runs the room (#184); give the word a moment to get out
      if (!this.app.state.match && r.host && mp && r.lobby instanceof mp.HostLobby && r.lobby.handOff()) linger = 150;
    }
    this.closeRoom(linger);
    this.app.showMenu();
  }

  closeRoom(linger = 0): void {
    const r = this.room;
    if (!r) return;
    this.mp?.netNote(`== left room ${r.id}${r.lobby && 'debug' in r.lobby ? `: ${r.lobby.debug()}` : ''}`);
    this.room = null;
    if (r.linkPoll) clearInterval(r.linkPoll);
    // the room's timers end with it, whatever the caller does next (#317)
    if (this.resumeKeep) clearInterval(this.resumeKeep);
    this.resumeKeep = null;
    r.view.destroy();
    this.app.state.match?.close();
    this.app.state.match = null;
    this.shell.syncAwake();
    if (linger > 0) {
      setTimeout(() => {
        r.lobby?.close();
        r.router?.close();
      }, linger);
    } else {
      r.lobby?.close();
      r.router?.close();
    }
    if (parseRoom(location.hash)) history.replaceState(null, '', `${location.pathname}${location.search}`);
  }

  // ---- hooks the shell calls ------------------------------------------------

  /** A networked match started (#162): wire its events. */
  matchStarted(): void {
    const match = this.app.state.match;
    if (match) {
      match.events = {
        onSeat: (seat, state) => {
          if (seat === this.app.state.game?.human) {
            if (state === 'human' && this.ownBot) this.app.state.hud?.toast('You’re back in control', '#8aa0b8');
            this.ownBot = state === 'bot';
            return;
          }
          // a player back in a match we picked up from our save (#191)
          if (state === 'human' && this.resumeKeep) this.resumeDone();
          const who = this.seatName(seat);
          if (state === 'away') this.app.state.hud?.toast(`${who} lost connection`, '#8aa0b8');
          else if (state === 'bot') this.app.state.hud?.toast(`${who} dropped: an Easy bot took over`, '#ffb627');
          else this.app.state.hud?.toast(`${who} is back`, '#8aa0b8');
        },
        onPause: (p) => this.ui.netPaused(p),
        // another player runs the match now (#166, #190): a performance detail, the Players table shows it
        onLeader: () => this.ui.leaderChanged(),
        // the host left: someone new is host (#190), and the room goes with them
        onOwner: (seat, peer) => {
          const me = peer === this.room?.router?.transport.self;
          this.app.state.hud?.toast(me ? 'You’re hosting now' : `${this.seatName(seat)} is now hosting`, '#8aa0b8');
          if (me) this.becomeRoomHost();
          else if (this.room?.host) this.becomeRoomGuest(peer);
          else (this.room?.lobby as GuestLobby | null)?.follow(peer);
          // on the end screen (#233): "Back to lobby" goes with hosting; only its buttons change, whatever is open over it stays
          if (this.app.state.endEl && this.room) endButtons(this.app.state.endEl, this.endNet(this.room));
          // halted by a desync: the card's host buttons (resync, resume) go with hosting
          this.ui.ownerChanged();
        },
        onStall: (stalled) => (this.stalled = stalled),
        onLost: (on) => this.lostAll(on),
        onDesync: (t) => this.ui.showDesync(t),
        onDesyncReport: (r) => this.ui.desyncDetail(r),
        // the host's word can come before our halt turn does: keep it for the card
        onDesyncNote: (t, text) => this.ui.desyncNoted(t, text),
      };
    }
    // dev (#165): `?desync=<tick>` nudges this tab's world at that tick, to see a desync end to end
    const nudgeAt = Number(new URLSearchParams(location.search).get('desync'));
    if (match && this.mp && nudgeAt > 0) {
      const nudge = this.mp.nudgeWorld;
      match.session.beforeStep = (t, w) => void (t === nudgeAt && nudge(w));
    }
  }

  /** The match is torn down: the room's in-match state goes with it. */
  endGame(): void {
    this.ownBot = false;
    this.stalled = false;
    this.lostTouch = false;
    if (this.resumeKeep) clearInterval(this.resumeKeep);
    this.resumeKeep = null;
  }

  /** Each frame: the room's lobby keeps time. */
  update(): void {
    this.room?.lobby?.update();
  }

  /** The browser is about to freeze the page (Page Lifecycle, #193): whoever ranks next runs the match from here. */
  freeze(): void {
    const match = this.app.state.match;
    if (match?.runner && !this.app.state.game?.world.over) match.handOffNow();
  }

  /** Closing the page while hosting: hand hosting to the next player first (#166). */
  pageHide(): void {
    const match = this.app.state.match;
    if (match?.runner && !this.app.state.game?.world.over) match.handOff();
    // in the room before a match: the next player runs it (#184); with nobody to take it, a reload runs it again
    else if (!match && this.room?.host && this.mp && this.room.lobby instanceof this.mp.HostLobby && this.room.lobby.handOff()) saveHosted(this.room.id, null);
  }

  /** The match is over: nothing left to pick up (#191). */
  matchOver(): void {
    if (this.room && this.app.state.match) void deleteMatch(this.room.id);
  }

  /** The end-screen hook: a room match's end screen, with the room's buttons. False when the match wasn't a room's. */
  showEnd(g: GameView, won: boolean): boolean {
    if (!(this.app.state.match && this.room)) return false;
    const room = this.room;
    const names: Record<number, string> = {};
    room.lobby?.state?.rows.forEach((_, i) => (names[i] = this.seatName(i)));
    this.app.state.endEl = endScreen(g.world, g.human, won, { rematch: () => undefined, newMap: () => undefined, quit: () => this.leaveRoom() }, { names, ...this.endNet(room) });
    this.app.setModal(this.app.state.endEl);
    return true;
  }

  /**
   * The room traffic this page saw (#216), oldest first, with where finding
   * the host stands now. In the console: `copy(swarm.netLog())`.
   */
  netLog(): string {
    return netLog(this.room, this.mp);
  }
}
