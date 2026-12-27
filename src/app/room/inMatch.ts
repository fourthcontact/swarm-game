/**
 * A room match's own UI (#162, moved out of main.ts in #332): the pause menu
 * (only the host stops the match), the players table, the desync card
 * (#165), the banner while paused, rejoining or watching, and leaving,
 * ending or restarting the match. The room itself is `RoomLifecycle`'s.
 */

import type { GameView } from '../../game/view';
import { downloadJson } from '../../game/replay/store';
import { ordinal } from '../../game/standing';
import { MATCH_HEX } from '../../render/palette';
import type { DesyncReport } from '../../net/lockstep/desync';
import type { HostLobby } from '../../net/lobby';
import { TICK_HZ } from '../../sim/constants';
import { formatTime } from '../../ui/common/format';
import { esc } from '../../ui/common/dom';
import { DELAY_BAD_MS, DELAY_WARN_MS } from '../../ui/hud';
import { canResign, resign, resignText, RESIGN_LABEL } from '../../ui/hud/resign';
import { leaveConfirm, LEAVE_ROOM, netMenuSpec, type NetMenuId } from '../../ui/lobby/roomExit';
import { pauseMenu } from '../../ui/menu';
import { teamLayout, teamsList } from '../../ui/hud/teams';
import { SpectateBar } from '../../ui/hud/spectate';
import type { AppContext } from '../context';
import type { MatchUi, RoomLifecycle } from './lifecycle';

export class InMatchUi implements MatchUi {
  /** the pause menu in a networked match: opened by us, or because the host paused */
  private netMenu: 'user' | 'pause' | null = null;
  private netNote: HTMLElement | null = null;
  /** the pause menu's player table, and the latency report it last showed (#161) */
  private netPlayers: HTMLElement | null = null;
  private shownLat: unknown = null;
  /** the resume countdown's last second shown, for its tick (#198) */
  private resumeShown = -1;
  /** the desync card (#165), while the match is halted for one */
  private desyncView: { el: HTMLDivElement; detail: (text: string) => void; canResync: (on: boolean) => void } | null = null;
  /** the host's word on the last desync, which may come before the halt does */
  private desyncNote: { tick: number; text: string } | null = null;
  /** follow, emote and mute while out and watching (#406): made on first use, in the HUD it was made for */
  private spec: SpectateBar | null = null;

  constructor(
    private readonly app: AppContext,
    private readonly net: RoomLifecycle,
  ) {}

  toggleNetMenu(): void {
    const g = this.app.state.game;
    const m = this.app.state.match;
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
    const mp = this.net.mp, m = this.app.state.match, g = this.app.state.game;
    if (!mp || !m || !g) return;
    this.netMenu = null;
    this.netNote = null;
    this.netPlayers = null;
    this.app.input.enabled = false;
    this.app.input.reset();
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
    this.app.setModal(card.el);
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
    this.app.setModal(null);
    this.app.input.enabled = true;
  }

  /** Everything needed to see this desync again, as a file (#165). Anyone's has the whole match, unless they rejoined from a snapshot (#316). */
  private downloadDesync(tick: number): void {
    const mp = this.net.mp, m = this.app.state.match, g = this.app.state.game;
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
    const m = this.app.state.match;
    const st = m?.session.status;
    if (!m || !g.session.paused || this.netMenu || this.desyncView || (st?.paused && st.by < 0)) {
      this.resumeShown = -1;
      return null;
    }
    if (st?.paused && st.resumeIn >= 0) {
      const n = Math.max(1, Math.ceil((st.resumeIn - (performance.now() - st.at)) / 1000));
      if (n !== this.resumeShown) this.app.sfx.countTick(n);
      this.resumeShown = n;
      return `Resuming in ${n}…`;
    }
    this.resumeShown = -1;
    return m.host ? 'Resuming…' : 'The host paused the match.';
  }

  /** The line that stays on screen while you watch after your defeat (#183). */
  updateBanner(g: GameView): void {
    const h = this.app.state.hud;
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
    const m = this.app.state.match;
    if (!m?.runner || this.app.state.game?.world.over) return this.net.leaveRoom();
    if (m.handOff()) {
      this.app.input.enabled = false;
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
    const m = this.app.state.match;
    // running it with nobody able to take over: leaveMatch asks its own question ("Leave and end it"), so don't ask twice
    if (m?.runner && !this.app.state.game?.world.over && m.livePeers().length > 0 && m.successorSeat() < 0) return this.leaveMatch();
    const next = m?.host ? this.nextHostSeat() : -1;
    const back = where === 'match' ? undefined : () => this.closeNetMenu();
    this.confirmNet(leaveConfirm(where, next >= 0 ? this.net.seatName(next) : undefined), () => this.leaveMatch(), back);
  }

  /** Who'd be host if we left now (#190): whoever runs the match, or if that's us, who'd run it next. */
  private nextHostSeat(): number {
    const m = this.app.state.match;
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
    if (!this.net.mp || !this.app.state.game) return;
    // back to the same kind of menu: a guest's 'pause' menu still closes itself when the host resumes (#292)
    const kind = this.netMenu ?? 'user';
    back ??= () => this.openNetMenu(kind === 'pause' && this.app.state.game?.session.paused ? 'pause' : 'user');
    // over the end screen there's no menu to go back to (#292): nothing to mark as open
    if (!this.app.state.endShown) this.netMenu = 'user';
    this.netNote = null;
    this.netPlayers = null;
    this.app.input.enabled = false;
    this.app.setModal(
      this.net.mp.messageCard(c.title, c.text, [
        { label: c.yes, primary: true, on },
        { label: c.no ?? 'Back', on: back },
      ]),
    );
  }

  private openNetMenu(kind: 'user' | 'pause'): void {
    const g = this.app.state.game!;
    const host = !!this.app.state.match?.host;
    const pauses = host && !g.spectating;
    this.netMenu = kind;
    this.app.input.enabled = false;
    this.app.input.reset();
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
      audio: this.app.sfx,
      session: g.session,
      teams: teamLayout(g.world, g.human).team ? teamsList(g.world, g.human, this.app.state.hud?.names) : undefined,
      players: '<div class="players"></div>',
    });
    this.netNote = m.querySelector('.note');
    this.netPlayers = m.querySelector('.players');
    this.shownLat = null;
    this.app.setModal(m);
    this.updateNetNote();
  }

  private closeNetMenu(): void {
    this.netMenu = null;
    this.netNote = null;
    this.netPlayers = null;
    this.app.setModal(null);
    this.app.input.enabled = true;
  }

  /** The host paused or resumed: guests' menus follow. */
  netPaused(paused: boolean): void {
    if (!this.app.state.game || this.app.state.match?.host) return;
    if (paused && !this.netMenu) this.openNetMenu('pause');
    else if (!paused && this.netMenu === 'pause') this.closeNetMenu();
  }

  private updateNetNote(): void {
    const n = this.netNote;
    const g = this.app.state.game;
    if (!n || !g) return;
    const host = !!this.app.state.match?.host;
    const st = this.app.state.match?.session.status ?? null;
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
    const lat = this.app.state.match?.session.lat;
    if (this.netPlayers && lat && lat !== this.shownLat) {
      this.shownLat = lat;
      this.netPlayers.innerHTML = this.playersHtml();
    }
  }

  /** Everyone in the match: who, connected or not, round trip and how long their orders take (#161). */
  private playersHtml(): string {
    const lat = this.app.state.match?.session.lat ?? [];
    if (!lat.length) return '<p class="hint">Measuring…</p>';
    const me = this.app.state.game?.human;
    // the host, and who runs the match when that's someone else (#190): round trips are to them
    const owner = this.app.state.match?.ownerSeat ?? -1;
    const runs = this.app.state.match?.leaderSeat ?? -1;
    const role = (seat: number) =>
      (seat === owner ? ' <small class="role">host</small>' : '') + (seat === runs && runs !== owner ? ' <small class="role" title="Their browser keeps the match’s clock: they’re best placed to keep everyone’s delay down.">runs the match</small>' : '');
    const rows = lat.map((r) => {
      const tag = r.state === 'away' ? ' <small>away</small>' : r.state === 'bot' ? ' <small>bot playing</small>' : r.state === 'spectating' ? ' <small>watching</small>' : '';
      const cls = r.delay >= DELAY_BAD_MS ? 'bad' : r.delay >= DELAY_WARN_MS ? 'warn' : '';
      // what the delay is made of (#198): the network, the turn it's scheduled for, evening out PvP, smoothing out jitter
      const tick = 1000 / TICK_HZ;
      const ms = (ticks: number) => Math.round(ticks * tick);
      const parts = `${r.rtt} ms network + ${ms(r.d - r.hold)} ms scheduling + ${ms(r.buffer)} ms smoothing${r.hold ? ` + ${ms(r.hold)} ms evening out (PvP)` : ''}`;
      return `<tr><td><i style="background:${MATCH_HEX[r.seat]}"></i>${esc(this.net.seatName(r.seat))}${r.seat === me ? ' (you)' : ''}${role(r.seat)}${tag}</td><td>${r.rtt} ms</td><td class="${cls}" title="${parts}">${r.delay} ms</td></tr>`;
    });
    // phones can't hover: say what our own delay is made of under the table
    const mine = lat.find((r) => r.seat === me);
    const tick = 1000 / TICK_HZ;
    const why = mine
      ? `<p class="hint lat-why">Your orders: ${mine.rtt} ms network, ${Math.round((mine.d - mine.hold) * tick)} ms scheduling, ${Math.round(mine.buffer * tick)} ms smoothing${mine.hold ? `, ${Math.round(mine.hold * tick)} ms evening out with a slower rival` : ''}.</p>`
      : '';
    return `<table class="lat"><thead><tr><th></th><th title="To whoever runs the match">Round trip</th><th>Order delay</th></tr></thead><tbody>${rows.join('')}</tbody></table>${why}`;
  }

  // ---- MatchUi: what the room lifecycle asks of the in-match UI ------------

  leaderChanged(): void {
    if (this.netPlayers) this.netPlayers.innerHTML = this.playersHtml();
  }

  ownerChanged(): void {
    const halted = this.app.state.match?.session.halted ?? -1;
    if (this.desyncView && halted >= 0) this.showDesync(halted);
  }

  desyncNoted(tick: number, text: string): void {
    this.desyncNote = { tick, text };
    this.desyncView?.detail(`First difference: ${text}`);
  }

  dropMenu(): void {
    this.netMenu = null;
  }

  // ---- hooks the shell calls ------------------------------------------------

  /** Each frame, before the HUD: the host resumed, so guests' pause menus give way to the countdown over the map (#198); an open menu keeps its note current. */
  updateMenu(): void {
    if (this.netMenu === 'pause' && (this.app.state.match?.session.status?.resumeIn ?? -1) >= 0) this.closeNetMenu();
    if (this.netMenu) this.updateNetNote();
  }

  /** Each frame, after the HUD: the banner, and the desync card goes once turns flow again (#165). */
  frame(g: GameView): void {
    this.updateBanner(g);
    this.updateSpectate(g);
    // resynced or resumed: turns flow again, so the card goes (#165)
    if (this.desyncView && !g.session.paused) this.closeDesync();
  }

  /** The spectator's bar (#406), in this match's HUD, from the first time you watch. */
  private updateSpectate(g: GameView): void {
    const h = this.app.state.hud;
    if (!h || (!this.spec && !g.spectating)) return;
    if (this.spec?.el.parentElement !== h.el) {
      this.spec?.dispose();
      this.spec = new SpectateBar(h.el, this.app.camera, this.app.renderer);
      h.watchBar = this.spec.el;
    }
    this.spec.update(g);
  }

  /** The match is torn down: no menu or card is left open. */
  endGame(): void {
    this.spec?.dispose();
    this.spec = null;
    this.desyncView = null;
    this.desyncNote = null;
    this.netMenu = null;
    this.netNote = null;
    this.netPlayers = null;
  }
}
