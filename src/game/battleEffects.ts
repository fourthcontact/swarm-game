/**
 * Battle effects (#456): everything, or a cheap version that looks nearly the
 * same. Looks only, per device. Auto, until it's picked: Low in the mobile
 * layout, where Full drops frames, else Full. Apart from Resolution, so a phone can
 * stay sharp. Offered with the coloured ground (render/groundColors.ts), only
 * while a look can draw it.
 */
import { readKey, writeKey } from '../common/storage';
import { isMobile } from '../ui/common/mobile';

export type EffectsLevel = 'full' | 'low';
export type EffectsPick = 'auto' | EffectsLevel;
export const EFFECTS: readonly EffectsPick[] = ['auto', 'full', 'low'];

const KEY = 'swarm.effects';
let picked = EFFECTS.find((e) => e === readKey(KEY)) ?? 'auto';

/** held at one level, whatever is picked: by the address, or while a look is being timed */
export const effectsTrial: { level: EffectsLevel | null } = { level: null };

export const effectsPick = (): EffectsPick => picked;
export const effectsLevel = (): EffectsLevel => effectsTrial.level ?? (picked === 'auto' ? (isMobile() ? 'low' : 'full') : picked);
export function setEffects(e: EffectsPick): void {
  picked = e;
  effectsTrial.level = null;
  writeKey(KEY, e);
}
