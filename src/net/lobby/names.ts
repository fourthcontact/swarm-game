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

/**
 * Characters no name may hold, on any browser: controls, zero-width and
 * joiner characters, bidi marks and overrides, the BOM, tag characters
 * (invisible text). Listed, not by
 * Unicode category, because categories change between Unicode versions.
 */
const NEVER = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\u{e0000}-\u{e007f}]/u;

/**
 * A name a room may carry (#405), as a guest checks it. Looser than
 * `cleanName`, on purpose: the host cleans with its own browser's Unicode
 * tables, and a guest with older ones mustn't refuse the whole room over a
 * new emoji. So: only rules that read the same everywhere.
 */
export const isRoomName = (s: unknown): s is string =>
  typeof s === 'string' && s !== '' && s.trim() === s && !NEVER.test(s) && !/\s\s/u.test(s) && Array.from(s).length <= MAX_PLAYER_NAME;

/** What two names that read the same have in common: case and accents aside. */
export const nameKey = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('en');

/**
 * `name`, or with " 2", " 3"… when someone in `taken` reads the same, cut
 * so it stays within `MAX_PLAYER_NAME`.
 */
export function uniqueName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map(nameKey));
  if (!used.has(nameKey(name))) return name;
  const chars = Array.from(name);
  for (let n = 2; ; n++) {
    const tail = ` ${n}`;
    const out = chars.slice(0, MAX_PLAYER_NAME - tail.length).join('').trim() + tail;
    if (!used.has(nameKey(out))) return out;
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
