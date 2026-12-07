/**
 * The room's roster (#184): the players in the order they sat down, grouped
 * by team in a team game (#392), and the panel that edits one of them.
 * Rows hold no selects: a colour, character, bot or team is changed in the
 * panel, so nothing is cut off on a narrow roster, and a menu never closes
 * under the player when the room re-renders.
 */

import { creatureCanvas } from '../../art/creature';
import { FACTION_HEX, FACTION_NAMES } from '../../content/factions';
import { characterCreature, playerCharacter, type Character } from '../../game/character';
import { holderSeat, MAX_PLAYER_NAME, nameKey, playerName, rosterOrder, seatCount, seated, teamsOf, type LobbyState, type SeatRow } from '../../net/lobby';
import type { LinkInfo } from '../../net/transport/transport';
import { DIFFICULTY_NAMES, DIFFICULTY_ORDER, PERSONALITIES } from '../../sim/ai/bot/config';

import { esc } from '../common/dom';
import { PERSONALITY_LABEL, teamLetter } from '../common/labels';

/** What a seat row depends on besides the row itself. */
export interface SeatCtx {
  state: LobbyState;
  /** our peer id */
  me: string;
  isHost: boolean;
  links: ReadonlyMap<string, LinkInfo>;
  /** we have a seat: we can change our colour and team */
  seated: boolean;
}

/** A player's round trip and relay tag, or '' before we know either. */
export function netHtml(links: ReadonlyMap<string, LinkInfo>, peer: string): string {
  const l = links.get(peer);
  if (!l || (l.rtt === undefined && l.relay === undefined)) return '';
  const ms = l.rtt === undefined ? '' : `${l.rtt} ms`;
  const cls = l.rtt === undefined ? '' : l.rtt < 120 ? 'good' : l.rtt < 250 ? 'ok' : 'bad';
  return `<span class="${cls}" title="Round trip from you${l.relay ? ', through the relay' : ''}">${ms}</span>${l.relay ? ' <i class="relay" title="Through the relay">relay</i>' : ''}`;
}

/** The lobby's editable pieces of a row (#392): which the panel may show for it. */
export type PanelPart = 'colour' | 'char' | 'bot' | 'team' | 'acts';

/** What we may change on row `i`: our own colour, character and team; the host anything on a bot, and a guest's team. */
export function editable(c: SeatCtx, i: number): PanelPart[] {
  const { state: s, me, isHost } = c;
  const r = s.rows[i];
  if (s.phase !== 'lobby' || !seated(r)) return [];
  const mine = r.k === 'human' && r.peer === me;
  const parts: PanelPart[] = [];
  if (mine || (isHost && r.k === 'bot')) parts.push('colour');
  if (mine) parts.push('char');
  if (isHost && r.k === 'bot') parts.push('bot');
  if (s.teams && (mine || isHost)) parts.push('team');
  if (isHost && !mine) parts.push('acts');
  return parts;
}

/** A bot's settings in a few words: "Normal · Rusher". */
export const botLabel = (r: Extract<SeatRow, { k: 'bot' }>) => `${DIFFICULTY_NAMES[r.difficulty]} · ${PERSONALITY_LABEL[r.personality]}`;

/**
 * One seat's row: colour, portrait and name, status, then what we can change.
 * Fixed columns, so nothing shrinks to a letter (#392).
 */
export function seatHtml(c: SeatCtx, r: SeatRow, i: number): string {
  const { state, me, isHost } = c;
  const mine = r.k === 'human' && r.peer === me;
  const parts = editable(c, i);
  const can = (p: PanelPart) => parts.includes(p);
  const sw = can('colour') ? `<button class="sw on" style="--c:${FACTION_HEX[i]}" data-a="colour" title="${FACTION_NAMES[i]}: change colour" aria-label="Colour: ${FACTION_NAMES[i]}"></button>` : `<i class="sw on" style="--c:${FACTION_HEX[i]}" title="${FACTION_NAMES[i]}"></i>`;
  let who = '';
  let status = '';
  // your own name is a field while the room allows custom names (#405): your character's shows until you type
  const field = mine && !!state.names && state.phase === 'lobby';
  if (r.k === 'human') {
    const ch = playerCharacter(r.char);
    const tags = [mine ? 'you' : '', r.peer === state.host ? 'host' : ''].filter(Boolean).join(', ');
    const face = `<span class="portrait" data-p="${i}"></span>`;
    const name = field
        ? `<input class="pname" data-a="name" value="${esc(r.name ?? '')}" placeholder="${esc(ch.name)}" maxlength="${MAX_PLAYER_NAME * 2}" aria-label="Your name" spellcheck="false" autocomplete="off" enterkeyhint="done">`
        : `<b>${esc(playerName(state, r)!)}</b>`;
    who = `${can('char') ? `<button class="face" data-a="char" title="Change character">${face}</button>` : face}${name}${tags ? ` <small>(${tags})</small>` : ''}`;
    status = `${r.peer !== state.host ? `<span class="rdy${r.ready ? ' on' : ''}" title="${r.ready ? 'Ready' : 'Not ready yet'}">${r.ready ? '✓ Ready' : ''}</span>` : ''}<span class="net" data-net="${esc(r.peer)}">${mine ? '' : netHtml(c.links, r.peer)}</span>`;
  } else if (r.k === 'bot') {
    who = `<span class="bot-tag">Bot</span>${can('bot') ? `<button class="small bot-set" data-a="bot">${botLabel(r)} <span aria-hidden="true">▾</span></button>` : `<span class="bot-set">${botLabel(r)}</span>`}`;
    // Stronghold (#222): a crown on the bot holding the citadel; the host can hand it to another bot
    if (state.mode === 'stronghold') {
      const holds = holderSeat(state) === i;
      status = isHost && state.phase === 'lobby' ? `<button class="small icon crown${holds ? ' on' : ''}" data-a="holder" title="${holds ? 'Holds the stronghold' : 'Hold the stronghold'}">♛</button>` : holds ? '<span class="crown on" title="Holds the stronghold">♛</span>' : '';
    }
  }
  const more = can('team') || can('acts') ? `<button class="small icon more" data-a="more" title="More" aria-label="More">⋯</button>` : '';
  // the row holding your name field isn't draggable: a drag there selects text (#405)
  const drag = isHost && state.teams && state.phase === 'lobby' && !field ? ' draggable="true"' : '';
  return `<div class="seat${mine ? ' me' : ''} ${r.k}" data-seat="${i}"${drag}>${sw}<span class="who">${who}</span><span class="status">${status}</span>${more}</div>`;
}

/** A team's header (#392): its letter and size, Join for a player on another team, + Bot for the host. */
function teamHead(c: SeatCtx, t: number, n: number): string {
  const { state: s, me, isHost } = c;
  const open = s.phase === 'lobby';
  const mine = s.rows.findIndex((r) => r.k === 'human' && r.peer === me);
  const join = open && c.seated && mine >= 0 && s.rows[mine].team !== t ? `<button class="small" data-a="join" data-team="${t}">Join</button>` : '';
  const bot = open && isHost && s.mode !== 'hold' && hasOpen(s) ? `<button class="small" data-a="addbot" data-team="${t}">+ Bot</button>` : '';
  return `<div class="team-head"><b>Team ${teamLetter(t)}</b><span class="n">${n}</span><span class="grow"></span>${join}${bot}</div>`;
}

/** an open seat the room offers: where a new bot sits */
export const firstOpen = (s: LobbyState) => s.rows.findIndex((r, i) => r.k === 'open' && i < seatCount(s));
const hasOpen = (s: LobbyState) => firstOpen(s) >= 0;

/**
 * The seated players, in the order they sat down (#392). In a team game,
 * a group per team: the room's format shows every team, empty ones too.
 */
export function rosterHtml(c: SeatCtx): string {
  const s = c.state;
  const order = rosterOrder(s);
  if (!s.teams) return `<div class="filled">${order.map((i) => seatHtml(c, s.rows[i], i)).join('')}</div>`;
  const n = teamsOf(s);
  const groups: string[] = [];
  for (let t = 0; t < n; t++) {
    const rows = order.filter((i) => s.rows[i].team === t);
    // a room from before #392 has a team per seat: only the ones in use
    if (!rows.length && !s.teamCount) continue;
    groups.push(`<div class="team" data-team="${t}">${teamHead(c, t, rows.length)}<div class="filled">${rows.map((i) => seatHtml(c, s.rows[i], i)).join('')}</div></div>`);
  }
  return groups.join('');
}

/**
 * The room's empty seats in one line (#392): how many are open and closed,
 * and for the host, steps to open or close one and add a bot. No row per
 * seat: colours are picked on the player's row.
 */
export function slotsHtml(c: SeatCtx): string {
  const s = c.state;
  const offered = seatCount(s);
  const open = s.rows.filter((r, i) => r.k === 'open' && i < offered).length;
  const closed = s.rows.filter((r, i) => r.k === 'closed' && i < offered).length;
  const lobby = s.phase === 'lobby';
  const text = `${open} open${closed ? ` · ${closed} closed` : ''}`;
  if (!c.isHost) return `<div class="slots"><span class="hint">${text}</span></div>`;
  const step = `<span class="stepper"><button class="small icon" data-a="slot-" title="Close a seat"${lobby && open ? '' : ' disabled'}>−</button><span class="hint">${text}</span><button class="small icon" data-a="slot+" title="Open a seat"${lobby && closed ? '' : ' disabled'}>+</button></span>`;
  const bot = s.mode !== 'hold' && !s.teams ? `<button class="small" data-a="addbot"${lobby && open ? '' : ' disabled'}>+ Bot</button>` : '';
  return `<div class="slots">${step}<span class="grow"></span>${bot}</div>`;
}

/**
 * The panel that edits row `i` (#392): only the parts asked for, of those we
 * may change. A popover beside the row on desktop, a sheet on phones.
 */
export function panelHtml(c: SeatCtx, i: number, want: PanelPart[], chars: Character[]): string {
  const s = c.state;
  const r = s.rows[i];
  const parts = editable(c, i).filter((p) => want.includes(p));
  const out: string[] = [];
  const title = r.k === 'human' ? esc(playerName(s, r)!) : r.k === 'bot' ? 'Bot' : '';
  out.push(`<div class="pop-head"><i class="sw on" style="--c:${FACTION_HEX[i]}"></i><b>${title}</b><span class="grow"></span><button class="small icon" data-a="pop-close" aria-label="Close">✕</button></div>`);
  if (parts.includes('colour')) {
    const offered = seatCount(s);
    const sw = Array.from({ length: offered }, (_, k) => {
      const t = s.rows[k];
      const here = k === i;
      const free = t.k === 'open';
      return `<button class="sw on${here ? ' cur' : ''}${!here && !free ? ' taken' : ''}" style="--c:${FACTION_HEX[k]}" data-a="to-colour" data-v="${k}" title="${FACTION_NAMES[k]}${!here && !free ? ': taken' : ''}"${!here && !free ? ' disabled' : ''}></button>`;
    }).join('');
    out.push(`<div class="pop-sec"><label>Colour</label><div class="swatches">${sw}</div></div>`);
  }
  if (parts.includes('char') && r.k === 'human') {
    // every name the others may show as, typed or their character's (#405): the host refuses a character that reads like one
    const taken = new Set(s.rows.flatMap((o, k) => (k === i || o.k !== 'human' ? [] : [playerCharacter(o.char).name, ...(o.name ? [o.name] : [])].map(nameKey))));
    const list = chars.some((ch) => ch.seed === r.char) ? chars : [playerCharacter(r.char), ...chars];
    out.push(
      `<div class="pop-sec"><label>Character</label><div class="chars">${list
        .map((ch) => `<button class="char${ch.seed === r.char ? ' on' : ''}${taken.has(nameKey(ch.name)) ? ' taken' : ''}" data-a="to-char" data-v="${ch.seed}" title="${taken.has(nameKey(ch.name)) ? 'Someone in the room has this name' : esc(ch.word)}"${taken.has(nameKey(ch.name)) ? ' disabled' : ''}><span class="portrait" data-cp="${ch.seed}"></span><b>${esc(ch.name)}</b><small>${esc(ch.word)}</small></button>`)
        .join('')}</div></div>`,
    );
  }
  if (parts.includes('bot') && r.k === 'bot') {
    out.push(`<div class="pop-sec"><label>Difficulty</label><div class="seg wrap">${DIFFICULTY_ORDER.map((d) => `<button data-a="to-diff" data-v="${d}"${d === r.difficulty ? ' class="on"' : ''}>${DIFFICULTY_NAMES[d]}</button>`).join('')}</div></div>`);
    out.push(`<div class="pop-sec"><label>Style</label><div class="seg wrap">${(['random', ...PERSONALITIES] as const).map((p) => `<button data-a="to-pers" data-v="${p}"${p === r.personality ? ' class="on"' : ''}>${PERSONALITY_LABEL[p]}</button>`).join('')}</div></div>`);
  }
  if (parts.includes('team')) {
    out.push(`<div class="pop-sec"><label>Team</label><div class="seg wrap">${Array.from({ length: teamsOf(s) }, (_, t) => `<button data-a="to-team" data-v="${t}"${t === r.team ? ' class="on"' : ''}>${teamLetter(t)}</button>`).join('')}</div></div>`);
  }
  if (parts.includes('acts')) {
    out.push(`<div class="pop-sec acts">${r.k === 'human' ? '<button data-a="kick">Remove from the room</button>' : '<button data-a="unbot">Remove bot</button>'}</div>`);
  }
  return out.join('');
}

/** Draw each player's creature into its portrait slot, in that seat's colour; and the panel's character choices, in `color`. */
export function paintPortraits(root: HTMLElement, rows: readonly SeatRow[], color = 0): void {
  root.querySelectorAll<HTMLElement>('[data-p]').forEach((slot) => {
    const r = rows[Number(slot.dataset.p)];
    if (r?.k === 'human') slot.replaceChildren(creatureCanvas(characterCreature(playerCharacter(r.char), Number(slot.dataset.p)), 28));
  });
  root.querySelectorAll<HTMLElement>('[data-cp]').forEach((slot) => slot.replaceChildren(creatureCanvas(characterCreature(playerCharacter(Number(slot.dataset.cp)), color), 40)));
}
