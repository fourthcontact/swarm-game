/**
 * Player colors, then Neutral last (its id is NEUTRAL). The first six are the
 * originals; 6..11 seat Giant maps' 7th to 12th players (#389).
 */
const SEAT_HEX = [
  '#2de2e6', '#ff3cac', '#b4ff39', '#ffb627', '#a07bff', '#ff6b4a',
  '#4a7dff', '#fff05a', '#1fd67a', '#ffa3d6', '#dfe8ff', '#e8213f',
  '#8a90a6',
] as const;
/** What a colour is called in a room, on every peer, whatever this device draws it as. */
export const SEAT_NAMES = [
  'Cyan', 'Magenta', 'Lime', 'Amber', 'Violet', 'Coral',
  'Blue', 'Yellow', 'Emerald', 'Pink', 'Ice', 'Crimson',
  'Neutral',
] as const;

export type RGB = [number, number, number];

function parse(hex: string): RGB {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** The colours and names this device uses, changed in place by the colour blindness setting (game/colorBlind.ts): read them when drawing, don't keep them. */
export const FACTION_HEX: string[] = [...SEAT_HEX];
export const FACTION_NAMES: string[] = [...SEAT_NAMES];
export const FACTION_RGB: RGB[] = FACTION_HEX.map(parse);
/** Goes up whenever they change: part of the key for anything drawn once and kept. */
export let colorsVersion = 0;

/** Draw the players in these colours (the neutral stays as it is), or in the usual ones (null). */
export function setFactionColors(set: readonly (readonly [hex: string, name: string])[] | null): void {
  SEAT_HEX.forEach((h, f) => {
    [FACTION_HEX[f], FACTION_NAMES[f]] = set?.[f] ?? [h, SEAT_NAMES[f]];
    parse(FACTION_HEX[f]).forEach((v, k) => (FACTION_RGB[f][k] = v));
  });
  colorsVersion++;
}

export function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export const WHITE: RGB = [255, 255, 255];
