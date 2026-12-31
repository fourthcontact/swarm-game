/** The light over the map (#456): a far star that rises and sets as the match goes, or held still. */
import { TICK_HZ } from '../sim/constants';

export const SKIES = [{ id: 'turn', name: 'Turning' }, { id: 'night', name: 'Night' }, { id: 'dawn', name: 'Dawn' }, { id: 'day', name: 'High' }, { id: 'dusk', name: 'Dusk' }];
/** one turn, in seconds of match time */
const TURN = 300;
/** where in the turn each held light sits */
const AT: Record<string, number> = { night: 0, dawn: 0.29, day: 0.5, dusk: 0.71 };
let held = 'turn';
export const sky = (): string => held;
export const setSky = (id: string): void => void (held = id);

export interface Light {
  /** 0 night .. 1 the star high */
  day: number;
  star: [number, number, number];
  /** where shadows fall on the screen: never far from the bottom right, as rock is drawn lit from the top left */
  angle: number;
}

const RISING = [1.75, 1.0, 0.56], HIGH = [0.9, 1, 1.16], SETTING = [1.55, 0.72, 1.05];

/** By the match clock, so a looped stretch has the same light every time round. */
export function lightAt(tick: number): Light {
  const p = held === 'turn' ? (tick / TICK_HZ / TURN + 0.12) % 1 : AT[held];
  const day = Math.max(0, 0.5 - 0.62 * Math.cos(p * 2 * Math.PI)) / 1.12, side = p < 0.5 ? RISING : SETTING, k = Math.max(0, Math.min(1, (day - 0.45) / 0.5));
  return { day, star: [0, 1, 2].map((q) => side[q] + (HIGH[q] - side[q]) * k) as Light['star'], angle: Math.PI / 4 + (p - 0.5) * 1.3 };
}
