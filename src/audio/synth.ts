/** Small pieces the effects and the score both use (#351). */

/** A pitch `semi` semitones above `base` (A3 unless given), in Hz. */
export const hz = (semi: number, base = 220): number => base * Math.pow(2, semi / 12);

/** `secs` of mono white noise. Each call rolls its own samples. */
export function whiteNoise(ctx: AudioContext, secs: number): AudioBuffer {
  const len = ctx.sampleRate * secs;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
