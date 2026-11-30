/**
 * The perf overlay (#118, #328): `?debug` shows fps and sim time (`` ` ``
 * toggles it), and `?audiodebug` or `?debug` adds the audio health lines, so a
 * crackle heard can be matched to its cause.
 */

import type { AudioEngine } from '../../audio/engine';

export class PerfOverlay {
  /** the fps line; `?debug`, the `` ` `` key or `?bench` turn it on */
  show = new URLSearchParams(location.search).has('debug');
  private readonly audio = ['audiodebug', 'debug'].some((k) => new URLSearchParams(location.search).has(k));
  private frames = 0;
  private fpsAcc = 0;
  private fps = 0;
  private audioAcc = 0;
  private audioText = '';
  private worstFrame = 0;
  private worstSim = 0;
  /** the last audio glitch seen, so a crackle heard can be matched to it */
  private glitch: { at: number; what: string } | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly sfx: AudioEngine,
  ) {}

  /** At the top of a frame: `t` from requestAnimationFrame, `last` the previous frame's (0 on the first). */
  begin(t: number, last: number, dt: number): void {
    if (last) this.worstFrame = Math.max(this.worstFrame, t - last);
    this.frames++;
    this.fpsAcc += dt;
    if (this.fpsAcc >= 0.5) {
      this.fps = this.frames / this.fpsAcc;
      this.frames = 0;
      this.fpsAcc = 0;
    }
  }

  /** At the end of a frame, with the session that stepped and its world. */
  end(dt: number, sess: { lastStepMs: number } | null | undefined, w: { count: number; beamCount: number } | undefined): void {
    if (sess) this.worstSim = Math.max(this.worstSim, sess.lastStepMs);
    if (this.show || this.audio) {
      this.el.style.display = 'block';
      let text = `${this.fps.toFixed(0)} fps · sim ${sess?.lastStepMs.toFixed(2) ?? '-'} ms · units ${w?.count ?? 0} · beams ${w?.beamCount ?? 0}`;
      if (this.audio) {
        // A few times a second: cheap on phones, and the worst values per window.
        this.audioAcc += dt;
        if (this.audioAcc >= 0.25 || !this.audioText) {
          this.audioText = this.audioLine(this.audioAcc);
          this.audioAcc = 0;
          this.worstFrame = this.worstSim = 0;
        }
        text += '\n' + this.audioText;
      }
      this.el.textContent = text;
    } else this.el.style.display = 'none';
  }

  /** The `?audiodebug` lines: frame and sim worst, voices, music scheduler, context. */
  private audioLine(secs: number): string {
    const a = this.sfx.stats();
    const ms = (s: number) => (s * 1000).toFixed(0);
    const m = a.music;
    const music = m
      ? `music: lookahead ${ms(m.lookahead)} ms · timer gap ≤${m.worstGap.toFixed(0)} ms · headroom ≥${Number.isFinite(m.minHeadroom) ? ms(m.minHeadroom) : '-'} ms · skips ${m.skips}`
      : 'music: off';
    const u = a.underruns;
    // Remember the latest glitch, so a crackle heard can be matched to its cause.
    const now = performance.now();
    if (u && u.events > 0) this.glitch = { at: now, what: `audio thread underrun ×${u.events} (${u.ms.toFixed(0)} ms)` };
    if (m && (m.late > 0 || m.skips > 0))
      this.glitch = { at: now, what: `music timer late (gap ${m.worstGap.toFixed(0)} ms): ${m.skips ? 'skipped ahead' : `${m.late} steps dropped`}` };
    const ago = this.glitch ? `${((now - this.glitch.at) / 1000).toFixed(1)} s ago: ${this.glitch.what}` : 'none yet';
    return [
      `frame ≤${this.worstFrame.toFixed(0)} ms · sim ≤${this.worstSim.toFixed(1)} ms`,
      `voices ${a.voices}/${a.softCap}/${a.hardCap} · dropped ${(a.dropped / Math.max(secs, 0.001)).toFixed(0)}/s`,
      music,
      `underruns ${u ? `${u.events} (${u.ms.toFixed(0)} ms)` : 'n/a in this browser'} · late steps ${m?.late ?? '-'}`,
      `last glitch: ${ago}`,
      `ctx ${a.state} · ${a.sampleRate} Hz · base ${ms(a.baseLatency)} ms · out ${ms(a.outputLatency)} ms`,
      `quality ${a.quality} (${a.level}) · latency ${a.latencyHint}${a.off.length ? ` · off: ${a.off.join(',')}` : ''}`,
    ].join('\n');
  }
}
