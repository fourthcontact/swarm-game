/**
 * Battle effects (#456): how much of Glow (src/looks/) a match gets. Full, a
 * cheap version that looks nearly the same, or Off: the plain ground, shots and
 * sounds. Per device. Auto, until it's picked: Low in the mobile layout, where Full
 * drops frames, else Full. Apart from Resolution, so a phone can stay sharp.
 */
import { readKey, writeKey } from '../common/storage';
import { isMobile } from '../ui/common/mobile';

export type EffectsLevel = 'full' | 'low' | 'off';
export type EffectsPick = 'auto' | EffectsLevel;
export const EFFECTS: readonly EffectsPick[] = ['auto', 'full', 'low', 'off'];

const KEY = 'swarm.effects';
let picked = EFFECTS.find((e) => e === readKey(KEY)) ?? 'auto';

/** held at one level, whatever is picked: by the address, or while frames are being timed */
export const effectsTrial: { level: EffectsLevel | null } = { level: null };

export const effectsPick = (): EffectsPick => picked;
export const effectsLevel = (): EffectsLevel => effectsTrial.level ?? (picked === 'auto' ? (isMobile() ? 'low' : 'full') : picked);
export function setEffects(e: EffectsPick): void {
  picked = e;
  effectsTrial.level = null;
  writeKey(KEY, e);
}
/** Something only the effects can draw was just switched on: they can't stay off. */
export function wakeEffects(): void {
  if (picked === 'off') setEffects('auto');
}
