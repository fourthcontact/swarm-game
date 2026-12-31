/**
 * Colour blindness (#456): player colours that stay apart for one kind of it,
 * and patterns in the ground each player holds. Looks only, per device. The
 * colours go into content/factions.ts, so the lobby, the menus, the campaign and
 * the match all show a player the same.
 */
import { readKey, writeKey } from '../common/storage';
import { setFactionColors } from '../content/factions';
import { groundColors, setGroundColors } from '../render/groundColors';
import { SIDE_HEX } from '../render/palette';
import type { Sight } from '../render/sight';

export type ColorBlind = 'off' | 'rg' | 'by';
export const COLOR_BLIND: readonly ColorBlind[] = ['off', 'rg', 'by'];
/** What each kind sees. Red-green covers both of its forms, so nobody has to know which is theirs. */
export const SIGHTS_OF: Record<Exclude<ColorBlind, 'off'>, readonly Sight[]> = { rg: ['protan', 'deutan'], by: ['tritan'] };
/** Whose eyes to judge colours by now. */
export const sights = (): readonly Sight[] => (kind === 'off' ? ['normal'] : SIGHTS_OF[kind]);
/** The colours that all stay apart: the first six. More than that don't, for anyone's eyes with colour blindness. */
export const BEST = 6;

export type Named = readonly [hex: string, name: string];
/**
 * By faction id. Searched for the largest least distance between the first six,
 * kept clear of the wild swarms, key gold, neutral grey, and white (selected
 * dots), and each with some blue or yellow left in it, or it looks grey. Even ids lean cool and odd ones warm, for the team families in
 * teamColors.ts. tests/render/colorBlind.test.ts has the limits.
 */
export const SETS: Record<Exclude<ColorBlind, 'off'>, readonly Named[]> = {
  rg: [
    ['#a5e1a5', 'Mint'], ['#ffff28', 'Yellow'], ['#c3c3ff', 'Lilac'], ['#c3a500', 'Gold'], ['#874be1', 'Violet'], ['#a5694b', 'Brown'],
    ['#6969a5', 'Slate'], ['#ffffa5', 'Cream'], ['#c369ff', 'Orchid'], ['#c3874b', 'Copper'], ['#a587c3', 'Mauve'], ['#a56900', 'Bronze'],
  ],
  by: [
    ['#0087a5', 'Teal'], ['#ffa5ff', 'Pink'], ['#a5ff28', 'Lime'], ['#c300c3', 'Purple'], ['#878728', 'Olive'], ['#e10000', 'Red'],
    ['#8769ff', 'Violet'], ['#c3a500', 'Gold'], ['#28c387', 'Emerald'], ['#ff8700', 'Orange'], ['#a5c3ff', 'Sky'], ['#a56900', 'Bronze'],
  ],
};
/** You, allies, enemies. The usual three were already picked for red-green (#410); blue-yellow has a clearer trio. */
const SIDES = { usual: { ...SIDE_HEX }, by: { you: '#874be1', ally: '#4be100', enemy: '#ff0000' } };

const KEY = 'swarm.colorBlind', PICKS = 'swarm.colorBlindPicks', PATTERNS = 'swarm.groundPatterns';
let kind = COLOR_BLIND.find((k) => k === readKey(KEY)) ?? 'off';
let patterns = readKey(PATTERNS) === '1';

type Picks = Partial<Record<ColorBlind, Record<number, Named>>>;
/** The colours the player chose themselves, by kind and faction id. */
let picks: Picks = load();

function load(): Picks {
  const out: Picks = {};
  try {
    const raw = JSON.parse(readKey(PICKS) ?? '{}') as Record<string, Record<string, unknown>>;
    for (const k of ['rg', 'by'] as const)
      for (let f = 0; f < BEST; f++) {
        const p = raw?.[k]?.[f];
        if (Array.isArray(p) && /^#[0-9a-f]{6}$/.test(String(p[0])) && /^[\w ]{1,20}$/.test(String(p[1]))) (out[k] ??= {})[f] = [String(p[0]), String(p[1])];
      }
  } catch {
    // not ours, or damaged: the ready-made colours
  }
  return out;
}

export const colorBlind = (): ColorBlind => kind;
/** (they need the ground coloured) */
export const groundPatterns = (): boolean => patterns && groundColors();
export const picked = (): boolean => !!picks[kind];

/** The colours in use for the kind chosen, by faction id; null when it's off. */
export function colorSet(): readonly Named[] | null {
  return kind === 'off' ? null : SETS[kind].map((c, f) => picks[kind]?.[f] ?? c);
}

function apply(): void {
  Object.assign(SIDE_HEX, kind === 'by' ? SIDES.by : SIDES.usual);
  setFactionColors(colorSet());
}

export function setColorBlind(k: ColorBlind): void {
  kind = k;
  writeKey(KEY, k);
  apply();
}

/** The player's own colour for one of the first six, or all of them back as they came (null). */
export function pickColor(f: number, c: Named | null): void {
  if (kind === 'off') return;
  if (c) (picks[kind] ??= {})[f] = c;
  else delete picks[kind];
  writeKey(PICKS, JSON.stringify(picks));
  apply();
}

export function setGroundPatterns(on: boolean): void {
  patterns = on;
  if (on) setGroundColors(true);
  writeKey(PATTERNS, on ? '1' : '0');
}

/**
 * Whose colour each faction takes in a match of these players: with six or
 * fewer, a colour past the first six (picked by hand in a lobby) swaps with one
 * nobody has, so all of them stay apart. null: everyone keeps their own.
 */
export function spread(ids: readonly number[]): number[] | null {
  if (kind === 'off' || ids.length > BEST || ids.every((f) => f < BEST)) return null;
  const as = Array.from({ length: 12 }, (_, f) => f);
  const free = as.slice(0, BEST).filter((f) => !ids.includes(f));
  for (const f of ids) if (f >= BEST) {
    const to = free.shift()!;
    as[f] = to;
    as[to] = f;
  }
  return as;
}

if (kind !== 'off') apply();
