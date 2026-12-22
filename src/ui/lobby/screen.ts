/**
 * The room lobby (#162). Rendering only: `src/net/lobby/` owns the state,
 * `app/room/lifecycle.ts` wires the two.
 */

import { rulesSeg } from '../common/rulesSeg';
import type { RulesetName } from '../../sim/rules';
import { type Character } from '../../game/character';
import { MATCH_MODE_BLURB, MATCH_MODE_LABEL, randomSeed, WAVE_NAMES } from '../../game/matchSetup';
import qrcode from 'qrcode-generator';
import { BOT_SECS, COUNTDOWN_MS, echoesPossible, playerName, ROOM_MODES, roomProblem, roomRules, seatCount, seated, smallestTeam, teamFormats, type BotSecs, type LobbyState, type RoomMode, type SeatRow } from '../../net/lobby';
import type { LinkInfo } from '../../net/transport/transport';
import type { Personality } from '../../sim/ai/bot/config';
import { relayOnly } from '../../net/transport/ice';
import { mapFields, type MapChoice } from '../menu/setup';
import { editable, firstOpen, netHtml, paintPortraits, panelHtml, rosterHtml, slotsHtml, type PanelPart, type SeatCtx } from './roster';
import { settingsHtml, summaryLine } from './summary';

import { el, esc } from '../common/dom';
import { timers } from '../common/timers';

export interface LobbyHandlers {
  leave: () => void;
  /** your seat (colour), team and character */
  pick: (seat: number, team: number, char: number) => void;
  /** the name you typed (#405), '' for your character's */
  name: (text: string) => void;
  /** a guest: ready for the next match, or not (#184) */
  ready?: (on: boolean) => void;
  /** after a failed join: try the same link again */
  retry?: () => void;
  /** Start's countdown ticked: 3, 2, 1, then 0 for go (#184) */
  tick?: (n: number) => void;
  host?: {
    map: (patch: Partial<MapChoice>) => void;
    /** free-for-all (0) or that many teams, dealt out (#392) */
    teamFormat: (n: number) => void;
    /** deal the teams again at random (#392) */
    shuffle: () => void;
    /** put a seat on a team, a guest's too (#392) */
    setTeam: (seat: number, team: number) => void;
    /** a bot to another colour (#392) */
    moveBot: (from: number, to: number) => void;
    /** the match type (#222) */
    mode: (mode: RoomMode) => void;
    /** Stronghold: this bot's seat holds the citadel */
    holder: (seat: number) => void;
    /** Hold the line: the waves' level (#228) */
    waves: (level: number) => void;
    /** how long a dropped player's seat idles before an Easy bot takes it (#164) */
    botSecs: (s: BotSecs) => void;
    seed: (text: string) => void;
    row: (seat: number, row: Exclude<SeatRow, { k: 'human' }>) => void;
    kick: (seat: number) => void;
    start: () => void;
    /** stop Start's countdown (#184) */
    cancel: () => void;
    /** "Everyone's here" (true), or let newcomers in again (#184) */
    lock: (on: boolean) => void;
    fillBots: () => void;
    /** Quick match: a new random map at each Start (#184) */
    randomMap: (on: boolean) => void;
    /** "Runs the match" (#190): a player by peer id, or null for Auto */
    runner: (peer: string | null) => void;
    /** Custom names on or off (#405) */
    names: (on: boolean) => void;
    /** Echoes on or off (#443) */
    echoes: (on: boolean) => void;
    /** the ruleset (#520) */
    rules: (r: RulesetName) => void;
  };
}

export interface LobbyView {
  el: HTMLDivElement;
  render: (s: LobbyState | null, me: string, canStart: boolean) => void;
  /** a line under the title: connecting, waiting… (`error` makes it stand out) */
  status: (text: string, error?: boolean) => void;
  /** the room couldn't be joined, or is gone: a card over the screen, with Try again (when it may help) and Back */
  fail: (title: string, text: string, retry?: boolean) => void;
  /** a short note that fades: "Gloamfang joined" (#184) */
  notice: (text: string, color?: string) => void;
  /** how our links to the others are doing, by peer (#184) */
  links: (info: ReadonlyMap<string, LinkInfo>) => void;
  /** the screen is dropped: stop its countdown and toast timers (#317) */
  destroy: () => void;
}

/** Phones only (#392): the players first, the settings a tap away. Wide screens show both. */
type Tab = 'players' | 'settings';

/** The invite link as a QR code: dark modules as one SVG path, drawn in the text colour. */
function qrSvg(text: string): string {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 2} ${y + 2}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 4} ${n + 4}" role="img" aria-label="QR code of the invite link" shape-rendering="crispEdges"><rect width="${n + 4}" height="${n + 4}" fill="#fff"/><path d="${d}" fill="#05060d"/></svg>`;
}

/** narrow screens get the panel as a sheet from the bottom, and the tabs */
const narrow = () => document.body.classList.contains('mobile') || matchMedia('(max-width: 899px)').matches;

/**
 * The room (#184, laid out again in #392): the player list is the main
 * column; the settings sit beside it in sections (Game, Map, Room). On
 * phones they're two tabs, Players first. A summary of what's being played
 * is in the header everywhere, and Start (or Ready) in the bar at the bottom.
 */
export function lobbyScreen(link: string, choices: Character[], h: LobbyHandlers): LobbyView {
  const isHost = !!h.host;
  const canShare = 'share' in navigator;
  const m = el(`
    <div class="screen lobby-screen opaque" data-tab="players">
      <div class="lobby-bg" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>
      <header class="lobby-head">
        <div class="lobby-title"><h2>${isHost ? 'Your room' : 'Joining a room'}</h2><span class="pill in" hidden>You’re in</span><span class="lobby-sum"></span></div>
        <div class="head-acts"><button class="small" data-a="invite">${canShare ? 'Invite' : 'Copy invite'}</button><button class="small" data-a="leave">Leave</button></div>
        <p class="status hint"></p>
      </header>
      <nav class="lobby-tabs" role="tablist">
        <button data-tab="players" class="on">Players <b class="count"></b></button>
        <button data-tab="settings">Settings</button>
      </nav>
      <div class="connecting" role="status"><i class="spin" aria-hidden="true"></i><p class="cstatus">Connecting to the room…</p><p class="hint">This can take a few seconds.</p></div>
      <div class="lobby-body">
        <main class="roster" data-pane="players">
          <div class="roster-head"><h3>Players <span class="count"></span></h3><span class="grow"></span>${isHost ? '<button class="small" data-a="shuffle" hidden>Shuffle teams</button>' : ''}</div>
          <div class="seats"></div>
          <div class="slots-line"></div>
          ${isHost ? `<div class="roster-foot"><button data-a="lock"></button><button data-a="fill">Fill with bots</button></div>` : ''}
        </main>
        <aside class="settings" data-pane="settings">
          <section class="sect game">
            <h3>Game</h3>
            <div class="field">
              <label>Match type</label>
              <div class="seg wrap" data-a="matchmode">${ROOM_MODES.map((t) => `<button data-v="${t}" title="${esc(MATCH_MODE_BLURB[t])}">${MATCH_MODE_LABEL[t]}</button>`).join('')}</div>
            </div>
            <div class="field">
              <label>Rules</label>
              <div class="rules-seg"></div>
            </div>
            <div class="field teamfmt">
              <label>Teams</label>
              <div class="seg wrap" data-a="teamfmt"></div>
            </div>
            <div class="field waves">
              <label>Waves</label>
              <div class="seg" data-a="waves">${WAVE_NAMES.map((t, i) => `<button data-v="${i}">${t}</button>`).join('')}</div>
            </div>
            <label class="check echoes"><input type="checkbox" data-a="echoes"> Echoes <small class="hint">players who are out steer supply drops</small></label>
          </section>
          <section class="sect map">
            <h3>Map</h3>
            <label class="check quick"><input type="checkbox" data-a="random"> Quick match <small class="hint">a new random map each start</small></label>
            <div class="mapfields"></div>
            <div class="field">
              <label>Seed</label>
              <div class="row"><input class="seed" spellcheck="false"><button class="small icon" data-a="dice" title="Random seed">⟳</button></div>
            </div>
          </section>
          <section class="sect guest-view"></section>
          <details class="sect room">
            <summary><h3>Room</h3><small class="lockline"></small></summary>
            <div class="field invite">
              <label>Invite link</label>
              <div class="invite-row">
                ${isHost ? '<div class="qr"></div>' : ''}
                <div class="invite-link">
                  <input class="link" readonly spellcheck="false">
                  <div class="row"><button class="small" data-a="copy">Copy link</button>${canShare ? '<button class="small" data-a="share">Share</button>' : ''}</div>
                  ${relayOnly() ? '<p class="hint">Your IP stays hidden (relay only).</p>' : ''}
                </div>
              </div>
            </div>
            ${
              isHost
                ? `<div class="field">
              <label>If a player drops</label>
              <select data-a="botsecs">${BOT_SECS.map((s) => `<option value="${s}">Easy bot after ${s < 60 ? `${s} s` : `${s / 60} min`}</option>`).join('')}</select>
            </div>
            <div class="field">
              <label>Runs the match</label>
              <select data-a="runner" title="Whose browser keeps the match’s clock. You keep pause, restart and the room either way."></select>
            </div>
            <label class="check"><input type="checkbox" data-a="names"> Custom names</label>`
                : ''
            }
          </details>
        </aside>
      </div>
      <footer class="lobby-bar">
        <span class="hint barnote"></span>
        ${isHost ? '<button class="primary" data-a="start" disabled>Start match</button>' : '<button data-a="ready" disabled>I’m ready</button>'}
      </footer>
      <div class="pop" role="dialog" hidden></div>
      <div class="toasts"></div>
      <div class="countdown" hidden><b></b><small>Get ready</small></div>
      <div class="lobby-fail" hidden><div class="card"><h2></h2><p></p><div class="row end"><button data-a="back">Back to menu</button><button class="primary" data-a="retry">Try again</button></div></div></div>
    </div>`);
  const $ = <T extends Element = HTMLElement>(q: string) => m.querySelector(q) as T;
  const status = $<HTMLParagraphElement>('.status');
  const linkInput = $<HTMLInputElement>('.link');
  const seats = $<HTMLDivElement>('.seats');
  const slots = $<HTMLDivElement>('.slots-line');
  const pop = $<HTMLDivElement>('.pop');
  const seedInput = $<HTMLInputElement>('.seed');
  const randomBox = $<HTMLInputElement>('[data-a=random]');
  const botBox = m.querySelector('[data-a=botsecs]') as HTMLSelectElement | null;
  const runnerBox = m.querySelector('[data-a=runner]') as HTMLSelectElement | null;
  const namesBox = m.querySelector('[data-a=names]') as HTMLInputElement | null;
  const echoesBox = m.querySelector('[data-a=echoes]') as HTMLInputElement | null;
  const roomBox = $<HTMLDetailsElement>('details.room');
  const toasts = $<HTMLDivElement>('.toasts');
  const countdown = $<HTMLDivElement>('.countdown');
  const fail = $<HTMLDivElement>('.lobby-fail');
  const fields = mapFields((patch) => h.host?.map(patch));
  $('.mapfields').replaceWith(fields.el);
  // a guest reads the host's settings as a list (#392); the controls are the host's
  if (!isHost) m.querySelectorAll('.sect.game, .sect.map').forEach((s) => s.remove());
  else $('.guest-view').remove();
  linkInput.value = link;
  try {
    m.querySelector('.qr')?.insertAdjacentHTML('beforeend', qrSvg(link));
  } catch {
    m.querySelector('.qr')?.remove(); // too long for a code: the link and Share do
  }

  let state: LobbyState | null = null;
  let me = '';
  let links: ReadonlyMap<string, LinkInfo> = new Map();
  const myRow = () => (state ? state.rows.findIndex((r) => r.k === 'human' && r.peer === me) : -1);
  const myTeam = () => {
    const i = myRow();
    return i >= 0 ? state!.rows[i].team : 0;
  };
  const myChar = () => {
    const r = state?.rows[myRow()];
    return r?.k === 'human' ? r.char : choices[0].seed;
  };
  const ctx = (): SeatCtx => ({ state: state!, me, isHost, links, seated: myRow() >= 0 });

  // ---- tabs: phones only (CSS hides them on wide screens)
  const setTab = (t: Tab) => {
    m.dataset.tab = t;
    m.querySelectorAll<HTMLElement>('.lobby-tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    if (t === 'players') m.querySelector('.lobby-tabs .count')?.classList.remove('bump');
  };
  $('.lobby-tabs').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-tab]') as HTMLElement | null;
    if (b) setTab(b.dataset.tab as Tab);
  });

  /** toast timers, cleared by destroy (#317) */
  const toastTimers = timers();
  const toast = (text: string, color = 'var(--accent)') => {
    const t = document.createElement('div');
    t.className = 'toast';
    t.style.setProperty('--c', color);
    t.textContent = text;
    toasts.prepend(t);
    while (toasts.children.length > 4) toasts.lastElementChild!.remove();
    toastTimers.later(() => t.classList.add('out'), 2600);
    toastTimers.later(() => t.remove(), 3200);
  };

  // ---- invite: the header's button shares (phones) or copies; the Room section has the link and the code
  /** the Room section opens by itself until the invite is out: then it folds, and stays as the player leaves it */
  let roomAuto = true;
  roomBox.addEventListener('toggle', () => {
    if (roomBox.open !== wantRoomOpen()) roomAuto = false;
  });
  const copyLink = async (): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(link);
      return true;
    } catch {
      linkInput.select();
      return false;
    }
  };
  const invited = () => {
    if (roomAuto) {
      roomAuto = false;
      roomBox.open = false;
    }
  };
  $('[data-a=invite]').addEventListener('click', async () => {
    if (canShare) {
      await navigator.share?.({ title: 'SWARM', text: 'Join my SWARM match', url: link }).catch(() => undefined);
      return invited();
    }
    if (await copyLink()) {
      toast('Invite link copied');
      invited();
    } else {
      roomBox.open = true;
      setTab('settings');
    }
  });
  $('[data-a=copy]').addEventListener('click', async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    b.textContent = (await copyLink()) ? 'Copied' : 'Select & copy';
    setTimeout(() => (b.textContent = 'Copy link'), 1500);
  });
  m.querySelector('[data-a=share]')?.addEventListener('click', () => {
    void navigator.share?.({ title: 'SWARM', text: 'Join my SWARM match', url: link }).catch(() => undefined);
  });

  // ---- the panel (#392): edits one row, beside it on desktop, a sheet on phones
  let panel: { seat: number; parts: PanelPart[]; kind: SeatRow['k'] } | null = null;
  const closePanel = () => {
    panel = null;
    pop.hidden = true;
    pop.innerHTML = '';
    m.classList.remove('sheet-open');
  };
  const drawPanel = () => {
    if (!panel || !state) return;
    pop.innerHTML = panelHtml(ctx(), panel.seat, panel.parts, choices);
    paintPortraits(pop, state.rows, panel.seat);
  };
  const openPanel = (seat: number, parts: PanelPart[], anchor: HTMLElement) => {
    if (!state || !parts.length) return;
    panel = { seat, parts, kind: state.rows[seat].k };
    drawPanel();
    pop.hidden = false;
    const sheet = narrow();
    m.classList.toggle('sheet-open', sheet);
    pop.classList.toggle('sheet', sheet);
    if (sheet) {
      pop.style.left = pop.style.top = '';
      return;
    }
    // beside the row, kept on screen
    const box = m.getBoundingClientRect(), a = anchor.getBoundingClientRect();
    const w = pop.offsetWidth, hgt = pop.offsetHeight;
    pop.style.left = `${Math.max(8, Math.min(a.left - box.left, box.width - w - 8))}px`;
    const below = a.bottom - box.top + 6;
    pop.style.top = `${below + hgt > box.height - 8 ? Math.max(8, a.top - box.top - hgt - 6) : below}px`;
    (pop.querySelector('button:not([disabled])') as HTMLElement | null)?.focus({ preventScroll: true });
  };
  m.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panel) closePanel();
  });
  // a click outside the panel closes it; one on the row that opened it is the row's to handle
  m.addEventListener('pointerdown', (e) => {
    if (panel && !pop.contains(e.target as Node) && !(e.target as HTMLElement).closest('[data-a=colour],[data-a=char],[data-a=bot],[data-a=more]')) closePanel();
  });
  pop.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!b || b.disabled || !panel || !state) return;
    const i = panel.seat;
    const r = state.rows[i];
    const v = b.dataset.v ?? '';
    switch (b.dataset.a) {
      case 'pop-close':
        return closePanel();
      case 'to-colour':
        if (Number(v) !== i) r.k === 'bot' ? h.host?.moveBot(i, Number(v)) : h.pick(Number(v), myTeam(), myChar());
        return closePanel();
      case 'to-char':
        h.pick(i, myTeam(), Number(v));
        return closePanel();
      case 'to-diff':
        if (r.k === 'bot') h.host?.row(i, { ...r, difficulty: Number(v) });
        return;
      case 'to-pers':
        if (r.k === 'bot') h.host?.row(i, { ...r, personality: v as Personality | 'random' });
        return;
      case 'to-team':
        if (r.k === 'human' && r.peer === me) h.pick(i, Number(v), r.char);
        else h.host?.setTeam(i, Number(v));
        return closePanel();
      case 'kick':
        h.host?.kick(i);
        return closePanel();
      case 'unbot':
        h.host?.row(i, { k: 'open', team: r.team });
        return closePanel();
    }
  });

  // ---- seats
  /** a new bot: in the first open seat, on `team` or the smallest one */
  const addBot = (team?: number) => {
    if (!state) return;
    const at = firstOpen(state);
    if (at >= 0) h.host?.row(at, { k: 'bot', team: team ?? smallestTeam(state), difficulty: 1, personality: 'random' });
  };
  const roster = $('.roster');
  roster.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
    const rowEl = (e.target as HTMLElement).closest('[data-seat]') as HTMLElement | null;
    if (!state) return;
    const a = t?.dataset.a;
    // typing your name (#405): the row's tap opens nothing
    if (a === 'name') return;
    if (a === 'join') return h.pick(myRow(), Number(t!.dataset.team), myChar());
    if (a === 'addbot') return addBot(t!.dataset.team === undefined ? undefined : Number(t!.dataset.team));
    if (a === 'shuffle') return h.host?.shuffle();
    if (a === 'slot-' || a === 'slot+') {
      // close the last open seat, or open the first closed one
      const offered = seatCount(state);
      const rows = state.rows.map((r, i) => ({ r, i })).filter((x) => x.i < offered);
      const target = a === 'slot-' ? rows.filter((x) => x.r.k === 'open').pop() : rows.find((x) => x.r.k === 'closed');
      if (target) h.host?.row(target.i, { k: a === 'slot-' ? 'closed' : 'open', team: target.r.team });
      return;
    }
    if (!rowEl) return;
    const i = Number(rowEl.dataset.seat);
    if (a === 'holder') return h.host?.holder(i);
    const parts = editable(ctx(), i);
    // a phone: a tap anywhere on a row opens everything we can change on it
    if (narrow() && !a?.startsWith('to-')) return openPanel(i, parts, rowEl);
    if (a === 'colour') openPanel(i, ['colour'], t!);
    else if (a === 'char') openPanel(i, ['char'], t!);
    else if (a === 'bot') openPanel(i, ['bot'], t!);
    else if (a === 'more') openPanel(i, ['team', 'acts'], t!);
  });
  // your name (#405): sent when it's done, Enter or leaving the field; Escape puts it back. Not on 'change':
  // a re-render while you type puts your text in a new field, from code, and that field would never fire it
  seats.addEventListener('focusout', (e) => {
    const t = e.target as HTMLInputElement;
    // the field taken away by a re-render isn't you leaving it
    if (t.dataset.a === 'name' && !redrawing && t.isConnected && t.value !== t.defaultValue) h.name(t.value);
  });
  seats.addEventListener('keydown', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.a !== 'name') return;
    if (e.key === 'Enter') t.blur();
    else if (e.key === 'Escape') {
      t.value = t.defaultValue;
      t.blur();
    }
  });
  // the host drags a seat onto another team (#392)
  roster.addEventListener('dragstart', (e) => {
    const row = (e.target as HTMLElement).closest('[data-seat]') as HTMLElement | null;
    if (row && e.dataTransfer) e.dataTransfer.setData('text/x-seat', row.dataset.seat!);
  });
  roster.addEventListener('dragover', (e) => {
    const team = (e.target as HTMLElement).closest('.team');
    if (team && e.dataTransfer?.types.includes('text/x-seat')) {
      e.preventDefault();
      roster.querySelectorAll('.team.drop').forEach((x) => x !== team && x.classList.remove('drop'));
      team.classList.add('drop');
    }
  });
  roster.addEventListener('dragleave', (e) => {
    const team = (e.target as HTMLElement).closest('.team');
    if (team && !team.contains(e.relatedTarget as Node)) team.classList.remove('drop');
  });
  roster.addEventListener('drop', (e) => {
    const team = (e.target as HTMLElement).closest('.team') as HTMLElement | null;
    const seat = e.dataTransfer?.getData('text/x-seat');
    roster.querySelectorAll('.team.drop').forEach((x) => x.classList.remove('drop'));
    if (!team || !seat) return;
    e.preventDefault();
    h.host?.setTeam(Number(seat), Number(team.dataset.team));
  });

  // ---- host controls
  m.querySelector('[data-a=teamfmt]')?.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b && !b.disabled && b.dataset.v) h.host?.teamFormat(Number(b.dataset.v));
  });
  m.querySelector('[data-a=matchmode]')?.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b && !b.disabled && b.dataset.v) h.host?.mode(b.dataset.v as RoomMode);
  });
  m.querySelector('[data-a=waves]')?.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b && !b.disabled && b.dataset.v) h.host?.waves(Number(b.dataset.v));
  });
  randomBox.addEventListener('change', () => h.host?.randomMap(randomBox.checked));
  botBox?.addEventListener('change', () => h.host?.botSecs(Number(botBox.value) as BotSecs));
  runnerBox?.addEventListener('change', () => h.host?.runner(runnerBox.value || null));
  namesBox?.addEventListener('change', () => h.host?.names(namesBox.checked));
  echoesBox?.addEventListener('change', () => h.host?.echoes(echoesBox.checked));
  const rules = rulesSeg('rush', (r) => h.host?.rules(r));
  // a guest has no Game section (#392): without the check their room screen threw here (#520)
  m.querySelector('.rules-seg')?.replaceWith(rules.el);
  seedInput.addEventListener('change', () => h.host?.seed(seedInput.value));
  m.querySelector('[data-a=dice]')?.addEventListener('click', () => {
    seedInput.value = randomSeed();
    h.host?.seed(seedInput.value);
  });
  m.querySelector('[data-a=start]')?.addEventListener('click', () => (state?.phase === 'starting' ? h.host?.cancel() : h.host?.start()));
  m.querySelector('[data-a=lock]')?.addEventListener('click', () => h.host?.lock(!state?.locked));
  m.querySelector('[data-a=fill]')?.addEventListener('click', () => h.host?.fillBots());
  m.querySelector('[data-a=ready]')?.addEventListener('click', () => {
    const r = state?.rows[myRow()];
    if (r?.k === 'human') h.ready?.(!r.ready);
  });
  $('[data-a=leave]').addEventListener('click', h.leave);
  fail.querySelector('[data-a=back]')!.addEventListener('click', h.leave);
  fail.querySelector('[data-a=retry]')!.addEventListener('click', () => h.retry?.());

  /** the Room section's own wish: open for a host until someone joins */
  const wantRoomOpen = () => isHost && !!state && state.rows.filter((r) => r.k === 'human').length < 2;

  // ---- the countdown: 3, 2, 1 from when this screen saw Start, by our own clock
  let counting: ReturnType<typeof setInterval> | null = null;
  const stopCount = () => {
    if (counting) clearInterval(counting);
    counting = null;
    countdown.hidden = true;
  };
  const startCount = () => {
    if (counting) return;
    closePanel();
    const from = performance.now();
    let shown = -1;
    const show = () => {
      const n = Math.max(0, Math.ceil((COUNTDOWN_MS - (performance.now() - from)) / 1000));
      if (n === shown) return;
      shown = n;
      countdown.querySelector('b')!.textContent = n > 0 ? String(n) : 'Go';
      countdown.querySelector('b')!.classList.remove('pop');
      void (countdown.querySelector('b') as HTMLElement).offsetWidth;
      countdown.querySelector('b')!.classList.add('pop');
      h.tick?.(n);
    };
    countdown.hidden = false;
    show();
    counting = setInterval(show, 100);
  };

  /** the bottom bar and the roster's footer: what can be done now, and why not */
  const renderBar = (canStart: boolean) => {
    const s = state;
    const note = $('.barnote');
    const startBtn = m.querySelector('[data-a=start]') as HTMLButtonElement | null;
    const readyBtn = m.querySelector('[data-a=ready]') as HTMLButtonElement | null;
    if (!s) {
      if (startBtn) startBtn.disabled = true;
      if (readyBtn) readyBtn.disabled = true;
      note.textContent = '';
      return;
    }
    const guests = s.rows.filter((r): r is Extract<SeatRow, { k: 'human' }> => r.k === 'human' && r.peer !== s.host);
    const ready = guests.filter((r) => r.ready).length;
    const sides = s.rows.filter(seated).length;
    if (startBtn) {
      const starting = s.phase === 'starting';
      startBtn.disabled = !starting && !canStart;
      startBtn.textContent = starting ? 'Cancel' : 'Start match';
      startBtn.classList.toggle('primary', !starting);
      const problem = roomProblem(s);
      note.textContent = starting ? 'Starting…' : sides < 2 ? (s.mode === 'hold' ? 'Add a player to start' : 'Add a player or a bot to start') : problem ? problem : guests.length ? `${ready}/${guests.length} ready` : 'Just you and bots';
    }
    if (readyBtn) {
      const r = s.rows[myRow()];
      const on = r?.k === 'human' && !!r.ready;
      readyBtn.disabled = s.phase !== 'lobby' || myRow() < 0;
      readyBtn.textContent = on ? '✓ Ready' : 'I’m ready';
      readyBtn.classList.toggle('primary', !on);
      readyBtn.classList.toggle('on', on);
      note.textContent = s.phase === 'starting' ? 'Starting…' : on ? 'Waiting for the host' : '';
    }
    const lock = m.querySelector('[data-a=lock]') as HTMLButtonElement | null;
    if (lock) {
      lock.textContent = s.locked ? 'Reopen room' : 'Everyone’s here';
      lock.title = s.locked ? 'Let new players join again' : 'Close the room to new players';
      lock.disabled = s.phase !== 'lobby';
      const fill = $<HTMLButtonElement>('[data-a=fill]');
      // Hold the line has no bots (#228)
      fill.hidden = s.mode === 'hold' || firstOpen(s) < 0;
      fill.disabled = s.phase !== 'lobby';
    }
    $('.lockline').textContent = s.locked ? 'closed to new players' : '';
    m.classList.toggle('locked', s.locked);
  };

  let lastJson = '';
  /** the roster is being redrawn: the name field going away isn't you leaving it (#405) */
  let redrawing = false;
  const render = (s: LobbyState | null, self: string, canStart: boolean) => {
    me = self;
    const json = JSON.stringify(s);
    state = s;
    renderBar(canStart);
    if (json === lastJson) return;
    lastJson = json;
    m.classList.toggle('waiting', !s);
    if (!s) return;
    if (!isHost) {
      const host = s.rows.find((r) => r.k === 'human' && r.peer === s.host);
      $('h2').textContent = host?.k === 'human' ? `${playerName(s, host)}’s room` : 'The room';
      $('.pill.in').hidden = myRow() < 0;
    }
    $('.lobby-sum').textContent = summaryLine(s);
    // seats 7 to 12 are offered on a Giant map only (#389)
    const offered = seatCount(s);
    const sides = s.rows.filter(seated).length;
    const seatsHere = s.rows.filter((r, i) => seated(r) || (r.k === 'open' && i < offered)).length;
    m.querySelectorAll('.count').forEach((c) => (c.textContent = `${sides}/${seatsHere}`));
    const c = ctx();
    // the room changed while you type your name (#405): the new row gets what you typed, and the caret
    const typing = seats.querySelector<HTMLInputElement>('input[data-a=name]');
    const kept = typing && document.activeElement === typing ? { v: typing.value, a: typing.selectionStart, b: typing.selectionEnd } : null;
    redrawing = true;
    seats.innerHTML = rosterHtml(c);
    redrawing = false;
    const field = seats.querySelector<HTMLInputElement>('input[data-a=name]');
    if (kept && field) {
      field.value = kept.v;
      field.focus({ preventScroll: true });
      field.setSelectionRange(kept.a, kept.b);
    }
    seats.classList.toggle('teams', s.teams);
    slots.innerHTML = slotsHtml(c);
    paintPortraits(seats, s.rows);
    // the panel follows the room: redrawn as it changes, gone when its row is
    if (panel) {
      const r = s.rows[panel.seat];
      if (s.phase !== 'lobby' || r.k !== panel.kind || !editable(c, panel.seat).length) closePanel();
      else drawPanel();
    }
    const shuffle = m.querySelector('[data-a=shuffle]') as HTMLButtonElement | null;
    if (shuffle) shuffle.hidden = !s.teams || s.phase !== 'lobby' || sides < 3;
    if (roomAuto && roomBox.open !== wantRoomOpen()) {
      roomBox.open = wantRoomOpen();
      // a guest joining folds it for good: from here, it's the host's to open
      if (!wantRoomOpen()) roomAuto = false;
    }
    if (!isHost) {
      $('.guest-view').innerHTML = `<h3>Game</h3>${settingsHtml(s)}`;
    } else {
      renderHostSettings(s);
    }
    if (s.phase === 'starting') startCount();
    else stopCount();
  };

  /** the host's controls, set to the room */
  const renderHostSettings = (s: LobbyState) => {
    const open = s.phase === 'lobby';
    // Quick match rolls the map at Start: the fields show it, but there's nothing to choose
    // a stronghold or a defender's walls are a fortress: no cave rock, which could seal its gates (#222);
    // Hold the line's waves come from the swarm spawns, so its events are never off (#228)
    const fixed = s.mode === 'stronghold' || s.mode === 'hold' ? { caves: 'off' as const, ...(s.mode === 'hold' && s.map.events === 'off' ? { events: 'calm' as const } : {}) } : {};
    fields.render(s.map, !open || s.randomMap, fixed);
    randomBox.checked = s.randomMap;
    randomBox.disabled = !open;
    m.classList.toggle('random-map', s.randomMap);
    seedInput.readOnly = s.randomMap || !open;
    m.querySelectorAll<HTMLButtonElement>('[data-a=matchmode] button').forEach((b) => {
      b.classList.toggle('on', b.dataset.v === s.mode);
      b.disabled = !open && b.dataset.v !== s.mode;
    });
    // the team format (#392): free-for-all, or 2 to 6 teams; Hold the line is everyone together
    const fmt = $('[data-a=teamfmt]');
    const cur = s.teams ? (s.teamCount ?? -1) : 0;
    fmt.innerHTML = [0, ...teamFormats(s)].map((n) => `<button data-v="${n}"${n === cur ? ' class="on"' : ''}${!open && n !== cur ? ' disabled' : ''} title="${n === 0 ? 'Free for all' : `${n} teams`}">${n === 0 ? 'FFA' : `${n} teams`}</button>`).join('');
    ($('.teamfmt') as HTMLElement).hidden = s.mode === 'hold';
    ($('.waves') as HTMLElement).hidden = s.mode !== 'hold';
    m.querySelectorAll<HTMLButtonElement>('[data-a=waves] button').forEach((b) => {
      const on = Number(b.dataset.v) === (s.waves ?? 1);
      b.classList.toggle('on', on);
      b.disabled = !open && !on;
    });
    rules.set(roomRules(s));
    rules.el.querySelectorAll('button').forEach((b) => (b.disabled = !open && b.dataset.v !== roomRules(s)));
    if (botBox && document.activeElement !== botBox) botBox.value = String(s.botSecs);
    if (namesBox) namesBox.checked = !!s.names;
    // Echoes (#443) need map events, and aren't for co-op
    if (echoesBox) {
      const can = echoesPossible(s);
      echoesBox.checked = can && !!s.echoes;
      echoesBox.disabled = !open || !can;
      ($('.check.echoes') as HTMLElement).hidden = s.mode === 'hold';
    }
    if (runnerBox && document.activeElement !== runnerBox) {
      // Auto, then each player in the room
      const opts = [`<option value="">Auto: the best-connected player</option>`];
      for (const r of s.rows) if (r.k === 'human') opts.push(`<option value="${esc(r.peer)}">${esc(playerName(s, r)!)}${r.peer === me ? ' (you)' : ''}</option>`);
      runnerBox.innerHTML = opts.join('');
      runnerBox.value = s.runner && s.rows.some((r) => r.k === 'human' && r.peer === s.runner) ? s.runner : '';
    }
    // a field you can't type in shows the host's seed even while focused: skipped now, it would stay stale (#215)
    if (seedInput.readOnly || document.activeElement !== seedInput) seedInput.value = s.seed;
  };

  return {
    el: m,
    render,
    status: (text, error = false) => {
      // before we're in, the connecting card says it big; after, the line under the title
      if (!state && text && !error) $('.cstatus').textContent = text;
      status.textContent = text;
      status.hidden = !text;
      status.classList.toggle('error', error);
    },
    fail: (title, text, retry = false) => {
      stopCount();
      closePanel();
      fail.querySelector('h2')!.textContent = title;
      fail.querySelector('p')!.textContent = text;
      (fail.querySelector('[data-a=retry]') as HTMLElement).hidden = !retry || !h.retry;
      fail.hidden = false;
    },
    notice: (text, color = 'var(--accent)') => {
      toast(text, color);
      // a phone on another tab: the roster tab's count says so
      if (m.dataset.tab !== 'players') m.querySelector('.lobby-tabs .count')?.classList.add('bump');
    },
    links: (info) => {
      links = info;
      seats.querySelectorAll<HTMLElement>('[data-net]').forEach((n) => {
        if (n.dataset.net !== me) n.innerHTML = netHtml(links, n.dataset.net!);
      });
    },
    destroy: () => {
      stopCount();
      toastTimers.clear();
    },
  };
}
