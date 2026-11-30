import type { LobbyState } from '../../net/lobby';

/**
 * What a tab keeps about the rooms it's in, in sessionStorage, and the room
 * link itself. Moved out of main.ts unchanged (#319, #328) so tests can load
 * saved entries through it.
 */

const ROOM_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789';
/** A random room id or secret of `n` characters, with no look-alike letters. */
export const roomCode = (n: number): string => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => ROOM_CHARS[b % ROOM_CHARS.length]).join('');

/** `#room=<id>.<secret>` anywhere in a link or hash */
export function parseRoom(s: string): { id: string; secret: string } | null {
  const m = /#room=([a-z0-9]{6,32})\.([a-z0-9]{8,64})/.exec(s.trim());
  return m ? { id: m[1], secret: m[2] } : null;
}

/** Our seat token for a room from a saved match (#191): the seat to get back, from a new tab too. */
export function setSeatToken(room: string, token: string): void {
  try {
    sessionStorage.setItem(`swarm-seat:${room}`, token);
  } catch {
    /* no storage: seatToken makes a new one, and we join as a new player */
  }
}

/**
 * This tab's seat token for a room (#164): kept in sessionStorage, so a
 * reload (same tab) gets its seat back mid-match; a new tab is a new player.
 * The host keeps it private; it never reaches other players.
 */
export function seatToken(room: string): string {
  const key = `swarm-seat:${room}`;
  try {
    const have = sessionStorage.getItem(key);
    if (have && /^[0-9a-f]{32}$/.test(have)) return have;
  } catch {
    /* no storage: a reload will be a new player */
  }
  const t = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  try {
    sessionStorage.setItem(key, t);
  } catch {
    /* as above */
  }
  return t;
}

/**
 * The peers this tab told its seat token in a room (#202): after a reload,
 * one of them that comes up gets it straight away, with no question first.
 * They know it already, so nothing new leaks.
 */
const toldKey = (room: string) => `swarm-told:${room}`;
export function loadTold(room: string): string[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(toldKey(room)) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-16) : [];
  } catch {
    return [];
  }
}
export function addTold(room: string, peer: string): void {
  try {
    sessionStorage.setItem(toldKey(room), JSON.stringify([...loadTold(room).filter((p) => p !== peer), peer].slice(-16)));
  } catch {
    /* no storage: a reload asks first */
  }
}

/**
 * The room this tab hosts, as it last was before a match (#184): a reload
 * finds it here and runs the room again, unless hosting was passed on.
 */
const hostedKey = (room: string) => `swarm-hosted:${room}`;
export function saveHosted(room: string, state: LobbyState | null): void {
  try {
    if (state) sessionStorage.setItem(hostedKey(room), JSON.stringify(state));
    else sessionStorage.removeItem(hostedKey(room));
  } catch {
    /* no storage: a reload joins as a player */
  }
}
export function loadHosted(room: string): string | null {
  try {
    return sessionStorage.getItem(hostedKey(room));
  } catch {
    return null;
  }
}

/**
 * A hosted room saved before its match started: this tab runs it again.
 * Read from the raw text, before the multiplayer code (and parseLobby) has loaded.
 */
export const hostsAgain = (raw: string | null): boolean => /"phase":"(lobby|starting)"/.test(raw ?? '');
