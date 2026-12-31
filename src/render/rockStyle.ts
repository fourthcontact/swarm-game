/**
 * How rock is drawn (#456): ledges, facets, or plain, the way it was before; and
 * rifts: lava, or classic, the way they were. Looks only, chosen in Settings,
 * per device. The shaders and their detail texture are a chunk of their own
 * (rockLook.ts): both are the old way until it has loaded, and stay so if it can't.
 */
import { readKey, writeKey } from '../common/storage';
import type { Renderer } from './renderer';
import type { Rock } from './rockLook';

export type RockStyle = 'ledges' | 'facets' | 'plain';
export const ROCK_STYLES: RockStyle[] = ['ledges', 'facets', 'plain'];

export type RiftStyle = 'lava' | 'classic';
export const RIFT_STYLES: RiftStyle[] = ['lava', 'classic'];

const KEY = 'swarm.rock', RIFT_KEY = 'swarm.rift';

let style = ((v) => ROCK_STYLES.find((s) => s === v) ?? 'ledges')(readKey(KEY));
let rift = ((v) => RIFT_STYLES.find((s) => s === v) ?? 'lava')(readKey(RIFT_KEY));
let to: Renderer | null = null;
let art: Promise<Rock> | null = null;

function show(): void {
  if (!to || (style === 'plain' && rift === 'classic' && !art)) return;
  const r = to;
  art ??= import('./rockLook').then((m) => m.makeRock(r));
  art.then((a) => a.show(style, rift)).catch(() => (art = null));
}

/** Draw `r`'s rock and rifts in the chosen styles from here on. */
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

export const riftStyle = (): RiftStyle => rift;

export function setRiftStyle(s: RiftStyle): void {
  rift = s;
  writeKey(RIFT_KEY, s);
  show();
}
