/**
 * Who gets which ground pattern (#456): the more alike two colours look, the less
 * alike their patterns. Up to six players never share one; past that, the
 * repeats go to the colours furthest apart.
 */
import { apart, labOf, rgbOf, type Sight } from './sight';

/** plain, stripes, dots, stripes leaning the other way, grid, checks: drawn by src/looks/dye.ts */
export const WEAVES = 6;
/** How alike two patterns look: 1 the same, 0 nothing alike. */
const ALIKE: Record<string, number> = { '1,3': 0.35, '2,4': 0.2, '4,5': 0.2, '2,5': 0.15 };
const alike = (a: number, b: number): number => (a === b ? 1 : ALIKE[a < b ? `${a},${b}` : `${b},${a}`] ?? 0);

/** A pattern, 0..5, for each of these colours, as these eyes see them. The same colours always get the same ones. */
export function dealWeaves(hex: readonly string[], sights: readonly Sight[]): number[] {
  const labs = sights.map((s) => hex.map((h) => labOf(rgbOf(h), s)));
  // how much it hurts if these two wear the same: steep, so the closest pairs decide
  const risk = hex.map((_, i) => hex.map((_, j) => Math.exp(-Math.min(...labs.map((l) => apart(l[i], l[j]))) / 4)));
  const out = hex.map((_, i) => i % WEAVES);
  const cost = (i: number, w: number, but: number) => out.reduce((sum, v, k) => (k === i || k === but ? sum : sum + risk[i][k] * alike(w, v)), 0);
  // swap two at a time while that helps, or take a pattern fewer players wear
  for (let pass = 0, better = true; better && pass < 20; pass++) {
    better = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = out[i], b = out[j];
        if (cost(i, b, j) + cost(j, a, i) < cost(i, a, j) + cost(j, b, i) - 1e-9) (out[i] = b), (out[j] = a), (better = true);
      }
      for (let v = 0; v < WEAVES; v++) {
        const wear = (p: number) => out.filter((q) => q === p).length;
        if (wear(v) < wear(out[i]) && cost(i, v, -1) < cost(i, out[i], -1) - 1e-9) (out[i] = v), (better = true);
      }
    }
  }
  return out;
}
