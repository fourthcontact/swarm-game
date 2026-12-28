/**
 * How rock is drawn, and rifts with it (#456): ledges, facets, or plain, the way it was before.
 * Looks only, chosen in Settings, per device. The shaders and their detail
 * texture are a chunk of their own (rockLook.ts): rock is plain until it has
 * loaded, and stays plain if it can't.
 */
import { readKey, writeKey } from '../common/storage';
import type { Renderer } from './renderer';
import type { Rock } from './rockLook';

export type RockStyle = 'ledges' | 'facets' | 'plain';
export const ROCK_STYLES: RockStyle[] = ['ledges', 'facets', 'plain'];

const KEY = 'swarm.rock';

let style = ((v) => ROCK_STYLES.find((s) => s === v) ?? 'ledges')(readKey(KEY));
let to: Renderer | null = null;
let art: Promise<Rock> | null = null;

function show(): void {
  if (!to || (style === 'plain' && !art)) return;
  const r = to;
  art ??= import('./rockLook').then((m) => m.makeRock(r));
  art.then((a) => (a.style = style)).catch(() => (art = null));
}

/** Draw `r`'s rock in the chosen style from here on. */
export function useRocks(r: Renderer): void {
  to = r;
  show();
}

export const rockStyle = (): RockStyle => style;

export function setRockStyle(s: RockStyle): void {
  style = s;
  writeKey(KEY, s);
  show();
}
