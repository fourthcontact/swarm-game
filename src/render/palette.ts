/**
 * The match's display palette (#410 trial): what colour each faction is drawn
 * in during a match, and what it's called in text. Normally the player
 * colours and their names. With side colours on, in a team match, there are
 * just three: you, your allies and your enemies, in colours picked to stay
 * apart with the common kinds of colour blindness. On big maps the twelve
 * player colours have close pairs, so it can be hard to tell whose dots are
 * whose.
 *
 * Display only: the sim never reads it. Lobby, menus and the campaign screens
 * keep using FACTION_HEX; only in-match drawing and the HUD go through here.
 */
import { colorsVersion, FACTION_HEX, FACTION_NAMES, FACTION_RGB, type RGB } from '../content/factions';
import { NEUTRAL } from '../sim/constants';

/**
 * Violet, aqua and coral: enemies warm, allies cool. They differ in lightness
 * as well as hue, so they stay apart under protanopia, deuteranopia and
 * tritanopia, and they keep clear of colours that already mean something:
 * the Bloom's pink-red wild swarms, key-nest gold, neutral grey and boon
 * violet. Your violet is dark enough that selected dots (mixed toward white)
 * still stand out. tests/render/palette.test.ts checks all of this.
 * The colour blindness setting may swap in a trio of its own.
 */
export const SIDE_HEX = { you: '#b956fb', ally: '#2efae5', enemy: '#e19270' };
export type SideKey = keyof typeof SIDE_HEX;

/** The colours and names in use now, by faction id: drawing and HUD code read these each frame. */
export const MATCH_RGB: RGB[] = FACTION_RGB.map((c) => [...c] as RGB);
export const MATCH_HEX: string[] = [...FACTION_HEX];
export const MATCH_NAMES: string[] = [...FACTION_NAMES];

/** A room's names for its seats (#405), set for a room match; null otherwise. */
let roomNames: ((faction: number) => string) | null = null;

/** Name players by the room's names (typed or bots' own) for this match, or by the match names (null). */
export function setRoomNames(names: ((faction: number) => string) | null): void {
  roomNames = names;
}

/**
 * A faction's name in any in-match text (toasts, the team list, tags, the end
 * screen): the room's name for the seat, else its colour, or its side with
 * side colours on (#410). One source, so text never names a player two ways.
 */
export function nameOf(f: number): string {
  return roomNames ? roomNames(f) : MATCH_NAMES[f];
}

/** Your name in text is already "You" (side colours, outside a room), so no "(you)" after it. */
export function namedYou(): boolean {
  return sidesShown && !roomNames;
}

/** Bumped whenever the colours change, so HUD parts built once can rebuild. */
export let paletteVersion = 0;
/** Side colours are showing: text names sides, not colours. */
export let sidesShown = false;

/** The teams from your seat: yours first (`mine`), each with its letter and members in order. */
export interface SideTeams {
  groups: readonly { letter: string; mine: boolean; members: readonly number[] }[];
}

/**
 * Each faction's side colour and side name: "You", "Ally 1"…, and "Enemy 1"…
 * (with one enemy team) or "Enemy B1"… (with several). Factions not in
 * `teams` keep their player colour and name; neutral always does.
 */
export function sidePalette(teams: SideTeams, human: number): { hex: string[]; names: string[] } {
  const hex: string[] = [...FACTION_HEX];
  const names: string[] = [...FACTION_NAMES];
  const enemyTeams = teams.groups.filter((g) => !g.mine).length;
  for (const g of teams.groups) {
    let k = 0;
    for (const f of g.members) {
      if (f === NEUTRAL) continue;
      if (f === human) {
        hex[f] = SIDE_HEX.you;
        names[f] = 'You';
      } else if (g.mine) {
        hex[f] = SIDE_HEX.ally;
        names[f] = `Ally ${++k}`;
      } else {
        hex[f] = SIDE_HEX.enemy;
        names[f] = `Enemy ${enemyTeams > 1 ? g.letter : ''}${++k}`;
      }
    }
  }
  return { hex, names };
}

/** Point the match palette at these colours and names. */
function paint(hex: readonly string[], names: readonly string[], sides: boolean): void {
  hex.forEach((h, f) => {
    MATCH_HEX[f] = h;
    const v = parseInt(h.slice(1), 16);
    const c = MATCH_RGB[f];
    c[0] = (v >> 16) & 255;
    c[1] = (v >> 8) & 255;
    c[2] = v & 255;
  });
  names.forEach((n, f) => (MATCH_NAMES[f] = n));
  sidesShown = sides;
  paletteVersion++;
}

/** Side colours for this match, from your seat. */
export function paintSides(teams: SideTeams, human: number): void {
  const p = sidePalette(teams, human);
  paint(p.hex, p.names, true);
}

let painted = colorsVersion;
let paintedAs: readonly number[] | null = null;

/**
 * Back to the player colours; nothing to do (and nothing allocated) when they
 * already show. `as`: whose colour each faction takes, when not its own.
 */
export function paintPlayers(as: readonly number[] | null = null): void {
  if (!sidesShown && painted === colorsVersion && paintedAs === as) return;
  painted = colorsVersion;
  paintedAs = as;
  if (as) paint(FACTION_HEX.map((h, f) => FACTION_HEX[as[f]] ?? h), FACTION_NAMES.map((n, f) => FACTION_NAMES[as[f]] ?? n), false);
  else paint(FACTION_HEX, FACTION_NAMES, false);
}
