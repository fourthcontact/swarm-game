/**
 * How colours look with colour blindness (#456), and how far apart two of them
 * are then. The settings page warns with it and the tests check the ready-made
 * colours with it.
 */
export type Sight = 'normal' | 'protan' | 'deutan' | 'tritan';

/** Full-strength simulations (Machado, Oliveira & Fernandes 2009), on linear light, by row. */
export const SEEN: Record<Sight, readonly number[]> = {
  normal: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};

export const rgbOf = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** A colour (0..255) in Lab, as `sight` sees it. */
export function labOf(rgb: readonly number[], sight: Sight): number[] {
  const m = SEEN[sight];
  const l = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const [r, g, b] = [0, 3, 6].map((i) => Math.min(1, Math.max(0, m[i] * l[0] + m[i + 1] * l[1] + m[i + 2] * l[2])));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** CIEDE2000 between two Lab colours: about 2 is just visible side by side, 10 is clearly another colour. */
export function apart(p: readonly number[], q: readonly number[]): number {
  const rad = Math.PI / 180, c7 = (c: number) => Math.sqrt(c ** 7 / (c ** 7 + 25 ** 7));
  const g = 1.5 - 0.5 * c7((Math.hypot(p[1], p[2]) + Math.hypot(q[1], q[2])) / 2);
  const [a1, a2] = [p[1] * g, q[1] * g], c1 = Math.hypot(a1, p[2]), c2 = Math.hypot(a2, q[2]);
  const hue = (a: number, b: number) => (Math.atan2(b, a) / rad + 360) % 360;
  const h1 = hue(a1, p[2]), h2 = hue(a2, q[2]), grey = c1 * c2 === 0;
  const turn = h2 - h1, dh = grey ? 0 : turn > 180 ? turn - 360 : turn < -180 ? turn + 360 : turn;
  const L = (p[0] + q[0]) / 2, C = (c1 + c2) / 2, H = grey ? h1 + h2 : h1 + dh / 2;
  const cos = (k: number, off: number) => Math.cos((k * H + off) * rad);
  const t = 1 - 0.17 * cos(1, -30) + 0.24 * cos(2, 0) + 0.32 * cos(3, 6) - 0.2 * cos(4, -63);
  const l = (q[0] - p[0]) / (1 + (0.015 * (L - 50) ** 2) / Math.sqrt(20 + (L - 50) ** 2));
  const c = (c2 - c1) / (1 + 0.045 * C), h = (2 * Math.sqrt(c1 * c2) * Math.sin((dh / 2) * rad)) / (1 + 0.015 * C * t);
  const around = (((H % 360) + 360) % 360 - 275) / 25;
  return Math.sqrt(l * l + c * c + h * h - 2 * c7(C) * Math.sin(60 * Math.exp(-around * around) * rad) * c * h);
}

/** The least `apart` of two colours over these ways of seeing. */
export const apartFor = (a: string, b: string, sights: readonly Sight[]): number =>
  Math.min(...sights.map((s) => apart(labOf(rgbOf(a), s), labOf(rgbOf(b), s))));
