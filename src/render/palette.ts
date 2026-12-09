/**
 * The match's display palette (#410 trial): what colour each faction is drawn
 * in during a match. Normally the player colours. With side colours on, there
 * are just three: you, your allies and your enemies, in colours picked to stay
 * apart with the common kinds of colour blindness. On big maps the twelve
 * player colours have close pairs, so it can be hard to tell whose dots are
 * whose.
 *
 * Display only: the sim never reads it. Lobby, menus and the campaign screens
 * keep using FACTION_HEX; only in-match drawing and the HUD go through here.
 */
import { FACTION_HEX, FACTION_RGB, type RGB } from '../content/factions';
import { NEUTRAL } from '../sim/constants';

/**
 * Yellow, sky blue and magenta, close to Paul Tol's "vibrant" scheme. They
 * differ in lightness as well as hue, so they stay apart under protanopia,
 * deuteranopia and tritanopia (tests/render/palette.test.ts checks this). No
 * enemy red: rifts and danger flags are red.
 */
export const SIDE_HEX = { you: '#fff35c', ally: '#33bbee', enemy: '#ee3377' } as const;
export type SideKey = keyof typeof SIDE_HEX;

/** The colours in use now, by faction id: drawing code reads these each frame. */
export const MATCH_RGB: RGB[] = FACTION_RGB.map((c) => [...c] as RGB);
export const MATCH_HEX: string[] = [...FACTION_HEX];

/** Bumped whenever the colours change, so HUD parts built once can rebuild. */
export let paletteVersion = 0;

/**
 * Each faction's colour as hex. Off, or with no seat of yours (`human` < 0),
 * it's the player colours. Neutral always stays grey.
 */
export function sidePalette(teamOf: ArrayLike<number>, human: number, on: boolean): string[] {
  return FACTION_HEX.map((h, f) => {
    if (!on || human < 0 || f === NEUTRAL) return h;
    return f === human ? SIDE_HEX.you : teamOf[f] === teamOf[human] ? SIDE_HEX.ally : SIDE_HEX.enemy;
  });
}

let key = '';

/** Point MATCH_RGB and MATCH_HEX at this match's colours; cheap when nothing changed. */
export function paintMatch(teamOf: ArrayLike<number>, human: number, on: boolean): void {
  const k = `${on ? 1 : 0}|${human}|${Array.prototype.join.call(teamOf, ',')}`;
  if (k === key) return;
  key = k;
  sidePalette(teamOf, human, on).forEach((h, f) => {
    MATCH_HEX[f] = h;
    const v = parseInt(h.slice(1), 16);
    const c = MATCH_RGB[f];
    c[0] = (v >> 16) & 255;
    c[1] = (v >> 8) & 255;
    c[2] = v & 255;
  });
  paletteVersion++;
}
