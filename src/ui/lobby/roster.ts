/**
 * The room's roster (#184): one row per colour, and the players' portraits.
 * Pulled out of `lobbyScreen` in #340; it rebuilds these rows on each render.
 */

import { creatureCanvas } from '../../art/creature';
import { FACTION_HEX, FACTION_NAMES } from '../../content/factions';
import { characterCreature, playerCharacter } from '../../game/character';
import { holderSeat, seatCount, type LobbyState, type SeatRow } from '../../net/lobby';
import type { LinkInfo } from '../../net/transport';
import { DIFFICULTY_NAMES, PERSONALITIES } from '../../sim/ai/bot';
import { difficultyOptions } from '../screens';

import { esc } from '../common/dom';
import { PERSONALITY_LABEL, teamLetter } from '../common/labels';


/** What a seat row depends on besides the row itself. */
export interface SeatCtx {
  state: LobbyState;
  /** our peer id */
  me: string;
  isHost: boolean;
  links: ReadonlyMap<string, LinkInfo>;
  /** we have a seat: open colours offer "Play this colour" */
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

/** The team picker, when the room plays in teams. */
export function teamSelect(state: LobbyState, r: SeatRow, editable: boolean): string {
  return state.teams
    ? `<select data-a="team"${editable ? '' : ' disabled'}>${Array.from({ length: Math.max(seatCount(state), r.team + 1) }, (_, t) => `<option value="${t}"${t === r.team ? ' selected' : ''}>Team ${teamLetter(t)}</option>`).join('')}</select>`
    : '';
}

/** One colour's row: who plays it, their tags and link, and what we can do with it. */
export function seatHtml(c: SeatCtx, r: SeatRow, i: number): string {
  const { state, me, isHost } = c;
  const mine = r.k === 'human' && r.peer === me;
  const open = state.phase === 'lobby';
  const sw = `<i class="sw on" style="--c:${FACTION_HEX[i]}" title="${FACTION_NAMES[i]}"></i>`;
  let who = '';
  let actions = '';
  let side = '';
  if (r.k === 'human') {
    const ch = playerCharacter(r.char);
    const tags = [mine ? 'you' : '', r.peer === state.host ? 'host' : ''].filter(Boolean).join(', ');
    who = `<span class="portrait" data-p="${i}"></span><b>${esc(ch.name)}</b>${tags ? ` <small>(${tags})</small>` : ''}`;
    side = `${r.peer !== state.host ? `<span class="rdy${r.ready ? ' on' : ''}" title="${r.ready ? 'Ready' : 'Not ready yet'}">${r.ready ? '✓ Ready' : ''}</span>` : ''}<span class="net" data-net="${esc(r.peer)}">${mine ? '' : netHtml(c.links, r.peer)}</span>`;
    if (isHost && !mine && open) actions = '<button class="small" data-a="kick" title="Remove from the room">Remove</button>';
  } else if (r.k === 'bot') {
    who = isHost
      ? `<span class="bot-tag">Bot</span><select data-a="diff">${difficultyOptions(r.difficulty)}</select>
           <select data-a="pers">${(['random', ...PERSONALITIES] as const).map((p) => `<option value="${p}"${p === r.personality ? ' selected' : ''}>${PERSONALITY_LABEL[p]}</option>`).join('')}</select>`
      : `<span class="bot-tag">Bot</span> ${DIFFICULTY_NAMES[r.difficulty]} · ${PERSONALITY_LABEL[r.personality]}`;
    // Stronghold (#222): a crown on the bot holding the citadel; the host can hand it to another bot
    if (state.mode === 'stronghold') {
      const holds = holderSeat(state) === i;
      side = isHost && open ? `<button class="small icon crown${holds ? ' on' : ''}" data-a="holder" title="${holds ? 'Holds the stronghold' : 'Hold the stronghold'}">♛</button>` : holds ? '<span class="crown on" title="Holds the stronghold">♛</span>' : '';
    }
    if (isHost && open) actions = '<button class="small" data-a="open" title="Remove the bot">✕</button>';
  } else if (r.k === 'open') {
    who = `<span class="hint" title="${state.locked ? 'Empty: the room is closed' : 'A player who joins sits here'}">${state.locked ? 'Empty' : 'Open'}</span>`;
    if (open) actions = `${c.seated ? '<button class="small" data-a="sit" title="Switch to this colour">Play this colour</button>' : ''}${isHost ? `${state.mode === 'hold' ? '' : '<button class="small" data-a="bot">+ Bot</button>'}<button class="small" data-a="close">Close</button>` : ''}`;
  } else {
    who = '<span class="hint">Closed</span>';
    if (isHost && open) actions = '<button class="small" data-a="open">Open</button>';
  }
  const teamEditable = open && (mine || (isHost && r.k !== 'human'));
  return `<div class="seat${mine ? ' me' : ''} ${r.k}" data-seat="${i}">${sw}<span class="who">${who}</span>${side}${teamSelect(state, r, teamEditable)}<span class="acts">${actions}</span></div>`;
}

/** Draw each player's creature into its row's portrait slot, in that seat's colour. */
export function paintPortraits(seats: HTMLElement, rows: readonly SeatRow[]): void {
  seats.querySelectorAll<HTMLElement>('[data-p]').forEach((slot) => {
    const r = rows[Number(slot.dataset.p)];
    if (r.k === 'human') slot.replaceChildren(creatureCanvas(characterCreature(playerCharacter(r.char), Number(slot.dataset.p)), 28));
  });
}
