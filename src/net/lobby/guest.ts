import { decodeMsg, encodeMsg } from '../wire/codec';
import { netNote, short } from '../lockstep/netlog';
import { PROTOCOL_VERSION, type Msg } from '../wire/protocol';
import { parseStartSetup } from '../startSetup';
import type { Transport } from '../transport/transport';
import { cleanName } from './names';
import { parseLobby, seatOf, type LobbyState, type StartInfo } from './state';

// ---- guest ------------------------------------------------------------------

export interface GuestLobbyOptions {
  build: string;
  char: number;
  /** the name this player typed last time (#405), if any: the host shows it when the room allows */
  name?: string;
  mobile: boolean;
  /** on mobile data, where the browser says (#190) */
  cell?: boolean;
  /** this room's seat token, kept across reloads (sessionStorage), to get the seat back mid-match (#164) */
  token: string;
  clock: () => number;
  /** how long to wait for a host before giving up */
  hostMs?: number;
  /**
   * peers we told our token in this room before (#202), across a reload: they
   * know it already, so one of them that comes up gets it straight away, with
   * no question first
   */
  told?: readonly string[];
  /** how long to hear answers to "who hosts?" after the last link came up (#208); `ASK_MS` */
  askMs?: number;
}

/**
 * How long a page that doesn't know who hosts listens to the answers before
 * it decides (#208), from the last new peer that came up. Links come up one
 * by one, so "everyone has answered" could be just the first peer, and that
 * may be the one lying. A claim someone else backs is decided after this; a
 * claim only the claimer makes (just the host and us, or a liar whose link
 * came up first) waits `LONE_ASKS` times as long, for honest players behind
 * slower links; after `CAP_ASKS` from the first question, new peers no
 * longer hold the decision back.
 */
export const ASK_MS = 500;
export const LONE_ASKS = 4;
const CAP_ASKS = 12;

export class GuestLobby {
  state: LobbyState | null = null;
  /** the peer running this room, once it has answered */
  host: string | null = null;
  onChange: ((s: LobbyState) => void) | null = null;
  onRefused: ((reason: string) => void) | null = null;
  onStart: ((s: StartInfo) => void) | null = null;
  /** the host never answered, left, or its link dropped and didn't come back */
  onNoHost: ((why: 'none' | 'left' | 'lost') => void) | null = null;
  /** the link to the host dropped (it may reconnect), or came back */
  onHostLink: ((state: 'lost' | 'back') => void) | null = null;
  /**
   * The host left the room before a match and passed it on (#184): to us
   * (`tokens`: the seat tokens it knew; run the room from `state` now), or to
   * another player, whose lobby we follow from here.
   */
  onPass: ((to: string, mine: boolean, tokens: string[]) => void) | null = null;
  private dropped = false;
  /** the name we asked for (#405): the host hears it again with each hello, so one lost on the way is made good */
  private name: string;
  private readonly t: Transport;
  private readonly o: GuestLobbyOptions;
  private readonly since: number;
  private gaveUp = false;
  /** who has our seat token (#202): the host we introduced ourselves to; nobody else ever gets it */
  private introducedTo: string | null = null;
  /** every peer that has our token (#202): `told`, and whoever we tell */
  private readonly told: Set<string>;
  /** we told a peer our token (#202): the app keeps the list across a reload */
  onTold: ((peer: string) => void) | null = null;
  /** "who hosts?" (#208): each answerer, and whom it named, while we don't know */
  private readonly votes = new Map<string, string>();
  /** everyone who has answered since we started asking, gone or not: a majority is of them all */
  private readonly heard = new Set<string>();
  /** the peers we asked, to ask again when the answers don't agree */
  private readonly asked = new Set<string>();
  /** peers that turned us away before we knew who hosts: if most name one of them, that's the answer */
  private readonly refusals = new Map<string, string>();
  /** every peer that has come up: a link coming back isn't a new voice to wait for */
  private readonly seen = new Set<string>();
  /** the last new peer, or the last time we asked again: the answers are counted from here */
  private quietSince: number;
  /** our first question, -1 before it: new peers stop holding the decision back `CAP_ASKS` after */
  private firstAsk = -1;
  /** the host left (its link went away): we don't vouch for it to newcomers */
  private hostGone = false;
  /** the last room taken, as it came, and from whom: a resend of it changes nothing (#214) */
  private heardJson = '';
  private heardFrom = '';
  /** the last peer whose room we ignored, and whom we followed then, for the net log (#233) */
  private ignored = '';

  constructor(t: Transport, o: GuestLobbyOptions) {
    this.t = t;
    this.o = o;
    this.since = o.clock();
    this.told = new Set(o.told ?? []);
    this.name = cleanName(o.name ?? '');
    this.quietSince = this.since;
    t.onPeer = (peer, up) => {
      // a new peer may be the host: ask who is, without our token (#202); the players' answers decide who gets it
      // (#208). One we told before knows it already: straight to it. The host reconnecting in the lobby gets told
      // again who we are (it may have freed our seat)
      if (up && !this.host) {
        const now = o.clock();
        if (this.firstAsk < 0) this.firstAsk = now;
        // only a new voice restarts the wait: a link that flaps doesn't, nor does anyone once we've waited long enough
        if (!this.seen.has(peer) && now - this.firstAsk < this.askMs * CAP_ASKS) this.quietSince = now;
        if (this.told.has(peer)) this.sayHello(peer, true);
        else {
          this.asked.add(peer);
          this.sayHello(peer, false);
        }
      } else if (up && peer === this.host) {
        this.hostGone = false;
        if (this.state?.phase === 'lobby') this.sayHello(peer, true);
      }
      if (up) this.seen.add(peer);
      // a voter whose link drops keeps its vote: honest players dropping mustn't leave the rest a majority
      if (!up) this.asked.delete(peer);
      if (!up && peer === this.host) {
        this.hostGone = true;
        this.onNoHost?.(this.dropped ? 'lost' : 'left');
      }
    };
    t.onLink = (peer, state) => {
      if (peer !== this.host) return;
      this.dropped = state !== 'back';
      if (state === 'back') this.hostGone = false;
      if (state !== 'gone') this.onHostLink?.(state);
    };
    t.onMessage = (peer, bytes) => {
      const m = decodeMsg(bytes);
      if (m) this.receive(peer, m);
    };
  }

  get mySeat(): number {
    return this.state ? seatOf(this.state, this.t.self) : -1;
  }

  /** Where finding the host stands, for the net log (#216). Peer ids cut to 6 characters. */
  debug(): string {
    const p = (x: string | null) => (x ? x.slice(0, 6) : '-');
    const votes = [...this.votes].map(([a, b]) => `${p(a)}→${p(b)}`).join(' ') || 'none';
    return `host ${p(this.host)}, told ${p(this.introducedTo)}, seat ${this.mySeat}, phase ${this.state?.phase ?? '-'}, votes ${votes}, heard ${this.heard.size}, gaveUp ${this.gaveUp}, hostGone ${this.hostGone}, dropped ${this.dropped}, open ${Math.round(this.o.clock() - this.since)} ms`;
  }

  pick(seat: number, team: number, char: number): void {
    if (this.host) this.send(this.host, { k: 'pick', seat, team, char: char >>> 0 });
  }

  /** Another player runs the room now (#166): their lobby states, from here on. They have us in it already. */
  follow(host: string): void {
    this.host = host;
    this.dropped = false;
    this.hostGone = false;
  }

  /**
   * Who we are (#162). With our seat token only to the peer that runs the
   * room (#202): a page that doesn't know who that is yet asks everyone
   * without it, and introduces itself to the peer most of them name (#208).
   */
  private sayHello(peer: string, withToken: boolean): void {
    const o = this.o;
    if (withToken) {
      this.introducedTo = peer;
      if (!this.told.has(peer)) {
        this.told.add(peer);
        this.onTold?.(peer);
      }
    }
    // our name only goes with our token, to the host: a peer we're only asking needs neither
    const who = withToken ? { token: o.token, ...(this.name ? { name: this.name } : {}) } : { token: '', query: true as const };
    this.send(peer, { k: 'hello', proto: PROTOCOL_VERSION, build: o.build, mobile: o.mobile, char: o.char >>> 0, ...who, ...(o.cell ? { cell: true } : {}) });
  }

  /** The name to show (#405), '' for our character's: the host cleans it and keeps it unique. */
  rename(name: string): void {
    this.name = cleanName(name);
    if (this.host) this.send(this.host, { k: 'name', name: this.name });
  }

  /** Ready for the next match, or not (#184): the host sees it in the roster. */
  mark(ready: boolean): void {
    if (this.host) this.send(this.host, { k: 'mark', ready });
  }

  /** the match from `start` is built: send turns */
  ready(): void {
    if (this.host) this.send(this.host, { k: 'ready' });
  }

  update(): void {
    if (this.decide() === 'split') {
      // the answers don't agree (a tie, or a host nobody else names), and we've heard them out: ask again (#208)
      this.votes.clear();
      this.quietSince = this.o.clock();
      for (const p of this.asked) this.sayHello(p, false);
    }
    if (!this.host && !this.gaveUp && this.o.clock() - this.since > (this.o.hostMs ?? 15000)) {
      this.gaveUp = true;
      this.forgetVotes();
      this.onNoHost?.('none');
    }
  }

  private get askMs(): number {
    return this.o.askMs ?? ASK_MS;
  }

  /**
   * Whom most players name as host (#208), once we've heard them out: the
   * peer that a strict majority of everyone who answered names, and that
   * names itself. It gets our token, and nobody else; or, if it turned us
   * away, we're turned away. `split`: heard out, and no such peer.
   */
  private decide(): 'host' | 'wait' | 'split' {
    if (this.host) return 'host';
    if (this.votes.size === 0) return 'wait';
    const quiet = this.o.clock() - this.quietSince;
    const count = new Map<string, number>();
    for (const x of this.votes.values()) count.set(x, (count.get(x) ?? 0) + 1);
    const won = [...count].find(([x, n]) => n * 2 > this.heard.size && this.votes.get(x) === x);
    if (!won) return quiet >= this.askMs * LONE_ASKS ? 'split' : 'wait';
    // backed by someone else, or only by itself: a lone claim waits longer for the others to speak up
    const [host, n] = won;
    if (quiet < this.askMs * (n >= 2 ? 1 : LONE_ASKS)) return 'wait';
    const refused = this.refusals.get(host);
    this.host = host;
    this.forgetVotes();
    if (refused !== undefined) this.onRefused?.(refused);
    else this.sayHello(host, true);
    return 'host';
  }

  private forgetVotes(): void {
    this.votes.clear();
    this.heard.clear();
    this.asked.clear();
    this.refusals.clear();
  }

  /** `from` says `named` hosts this room (#208) */
  private vote(from: string, named: string): void {
    if (this.host || this.gaveUp) return;
    this.votes.set(from, named);
    this.heard.add(from);
    this.decide();
  }

  private receive(peer: string, m: Msg): void {
    // someone asks who hosts (#208): a seated player says whom it follows. Guests seat nobody
    if (m.k === 'hello') {
      // only for a host we're in touch with: not one whose link is down, or that's gone
      if (m.query && this.host && !this.dropped && !this.hostGone && this.mySeat >= 0) this.send(peer, { k: 'host', peer: this.host });
      return;
    }
    if (this.host && peer !== this.host) {
      // a room from a peer we don't follow (#233): two pages think they host. Once per peer and host, not every resend
      const key = `${peer}>${this.host}`;
      if (m.k === 'lobby' && this.ignored !== key) {
        this.ignored = key;
        netNote(`!! ignored a room from ${short(peer)}: we follow ${short(this.host)}`);
      }
      return;
    }
    switch (m.k) {
      case 'lobby': {
        const s = parseLobby(m.state);
        if (!s || s.host !== peer) return;
        // before we know who hosts, only a peer we gave our token can be it; anyone else's room, even one that
        // seats us, is its claim to host, and the others' answers decide (#208)
        if (!this.host && this.introducedTo !== peer) return this.vote(peer, peer);
        const inIt = seatOf(s, this.t.self) >= 0;
        // a host we follow that doesn't have us yet: it gets our token, and we're not in its room until it seats us (#202)
        if (!inIt && this.introducedTo !== peer) return this.sayHello(peer, true);
        this.host = peer;
        if (inIt) this.introducedTo = peer;
        // the host sends the room again now and then (#214): the same room again, from the same host, is no news
        const same = this.heardJson === m.state && this.heardFrom === peer;
        this.heardJson = m.state;
        this.heardFrom = peer;
        this.state = s;
        if (!same) this.onChange?.(s);
        return;
      }
      case 'host':
        // an answer to our question (#202): who that player says hosts (#208)
        return this.vote(peer, m.peer);
      case 'refuse':
        // turned away before we know who hosts: that peer's claim to host, and its reason, if most agree (#208)
        if (!this.host && this.introducedTo !== peer) {
          this.refusals.set(peer, m.reason);
          return this.vote(peer, peer);
        }
        this.host ??= peer;
        this.onRefused?.(m.reason);
        return;
      case 'pass': {
        if (!this.host || peer !== this.host || this.state?.phase === 'playing') return;
        let tokens: string[] = [];
        try {
          const t = m.tokens ? (JSON.parse(m.tokens) as unknown) : [];
          if (Array.isArray(t)) tokens = t.filter((x): x is string => typeof x === 'string' && x.length <= 64);
        } catch {
          /* no tokens, then */
        }
        if (m.to === this.t.self) return this.onPass?.(m.to, true, tokens);
        // follow the new host, and say hello: it answers with the room as it runs it
        this.follow(m.to);
        this.sayHello(m.to, true);
        this.onPass?.(m.to, false, []);
        return;
      }
      case 'start': {
        if (!this.host) return;
        // checked, not trusted (#317): a host that sends a bad setup gets no game
        const setup = parseStartSetup(m.setup, m.seat);
        if (!setup) return netNote(`guest: a bad setup from ${short(peer)}, no game`);
        this.onStart?.({ setup, seat: m.seat, host: peer, tick: m.tick, ...(m.runner ? { runner: m.runner } : {}) });
        return;
      }
      default:
        return;
    }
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
