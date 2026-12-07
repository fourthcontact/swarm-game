import { playerCharacter } from '../../game/character';
import type { SeatRow } from './state';

/**
 * Names players type for themselves (#405). A name is only ever cleaned here,
 * by whoever sends it and again by the host, so every peer shows the same
 * text and a guest can refuse a room with a name the host didn't clean.
 */

/** Longest name, in characters: fits a roster row, a HUD chip's title and the end screen. */
export const MAX_PLAYER_NAME = 16;
/** combining marks kept on one letter, decomposed: enough for any script, not a tower of them */
const MAX_MARKS = 2;

/**
 * `raw` as a name: no control, format or zero-width characters (they
 * hide text or reorder it), runs of space as one, trimmed, at most
 * `MAX_PLAYER_NAME` characters, NFC. Cleaning it again changes nothing. ''
 * when nothing is left.
 */
export function cleanName(raw: string): string {
  if (typeof raw !== 'string') return '';
  const flat = raw
    .normalize('NFD')
    // line breaks and tabs part words; every other control, format character (zero-width, bidi overrides),
    // private use, unpaired surrogate and unassigned code point goes
    .replace(/[\t\n\v\f\r\u0085\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Cn}]/gu, '')
    .replace(/\p{Zs}+/gu, ' ')
    .replace(new RegExp(`(\\p{M}{${MAX_MARKS}})\\p{M}+`, 'gu'), '$1')
    .normalize('NFC')
    .trim();
  return Array.from(flat).slice(0, MAX_PLAYER_NAME).join('').trim();
}

/** A name as `cleanName` leaves it: what a room may carry. */
export const isCleanName = (s: unknown): s is string => typeof s === 'string' && s !== '' && cleanName(s) === s;

/** Two names that read the same: case and accents aside. */
const key = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('en');

/**
 * `name`, or with " 2", " 3"… when someone in `taken` reads the same, cut
 * so it stays within `MAX_PLAYER_NAME`.
 */
export function uniqueName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map(key));
  if (!used.has(key(name))) return name;
  const chars = Array.from(name);
  for (let n = 2; ; n++) {
    const tail = ` ${n}`;
    const out = chars.slice(0, MAX_PLAYER_NAME - tail.length).join('').trim() + tail;
    if (!used.has(key(out))) return out;
  }
}

/**
 * What the room calls a seat's player: the name they typed, when the room
 * allows custom names, else their character's. Null for a seat nobody plays.
 */
export function rowName(r: SeatRow, custom: boolean | undefined): string | null {
  if (r.k !== 'human') return null;
  return custom && r.name ? r.name : playerCharacter(r.char).name;
}

/** `rowName` for a room's row: its own setting decides. */
export const playerName = (s: { names?: boolean }, r: SeatRow) => rowName(r, s.names);
