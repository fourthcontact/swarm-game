/**
 * Generative, adaptive score. Each match plays one theme (key, mode, tempo,
 * progressions: see themes.ts) in its style (meter, groove, voicing,
 * instrument settings, melody rhythms: see styles.ts). Battle blips use the
 * same theme's notes, so music and effects never clash.
 *
 * Layers fade in and out with an intensity value:
 *   pad (always) -> arpeggio (activity) -> bass (fighting) -> drums (heavy
 *   fighting / escalation); a sparse lead melody plays when things are calm.
 * The chord progression switches mood at chord boundaries: calm, tense
 * (your nests under attack) and drive (escalation).
 */

import type { AudioPart } from '../quality';
import { Sequencer, stepOf, type MusicState, type SchedulerStats } from './sequencer';
import { styleOf } from './styles';
import { CLASSIC, type Theme } from './themes';

export type { MusicMode, MusicState, SchedulerStats } from './sequencer';

/** Paused mid-match: music (and the ambience drone) go dull and quiet. */
export const PAUSE = { cutoff: 260, level: 0.45 };

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The score's graph and levels. The notes come from the sequencer (sequencer.ts). */
export class Music {
  private out: GainNode;
  private filter: BiquadFilterNode;
  /** the lead's reverb send, muffled and dimmed with the dry signal */
  private leadFilter: BiquadFilterNode;
  private leadOut: GainNode;
  private layers: Record<'pad' | 'arp' | 'bass' | 'drums' | 'lead', GainNode>;
  private padFilter: BiquadFilterNode;
  private seq: Sequencer;

  /** time since the levels were last applied, when `automation` is switched off */
  private sinceApply = Infinity;

  constructor(
    private readonly ctx: AudioContext,
    bus: AudioNode,
    reverb: AudioNode,
    /** parts switched off by `?audiooff=`, to bisect a device's glitches */
    private readonly off: ReadonlySet<AudioPart> = new Set(),
  ) {
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 20000;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.filter.connect(this.out).connect(bus);
    const send = ctx.createGain();
    send.gain.value = 0.35;
    this.out.connect(send).connect(reverb);

    const layer = () => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.filter);
      return g;
    };
    this.layers = { pad: layer(), arp: layer(), bass: layer(), drums: layer(), lead: layer() };

    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 900;
    this.padFilter.Q.value = 0.8;
    this.padFilter.connect(this.layers.pad);

    // Arp gets an echo; its time and feedback come from the style.
    const style = styleOf(CLASSIC.style);
    const echo = ctx.createDelay(2);
    echo.delayTime.value = stepOf(CLASSIC) * style.arp.echo;
    const fb = ctx.createGain();
    fb.gain.value = style.arp.feedback;
    const echoTone = ctx.createBiquadFilter();
    echoTone.type = 'lowpass';
    echoTone.frequency.value = 2500;
    if (!off.has('echo')) this.layers.arp.connect(echo);
    echo.connect(echoTone).connect(fb).connect(echo);
    echoTone.connect(this.filter);

    // Lead sits mostly in the reverb. Its send is taken before the main
    // filter, so it gets its own copy of the pause muffle and level.
    const leadSend = ctx.createGain();
    leadSend.gain.value = 0.55;
    this.leadFilter = ctx.createBiquadFilter();
    this.leadFilter.type = 'lowpass';
    this.leadFilter.frequency.value = 20000;
    this.leadOut = ctx.createGain();
    this.leadOut.gain.value = 0;
    this.layers.lead.connect(leadSend).connect(this.leadFilter).connect(this.leadOut).connect(reverb);

    const len = ctx.sampleRate;
    const noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.seq = new Sequencer(ctx, { layers: this.layers, padFilter: this.padFilter, echo, echoFb: fb, noise }, off);
  }

  start(): void {
    this.seq.start();
  }

  /** Seconds of notes scheduled ahead of the clock (longer on phones). */
  get lookahead(): number {
    return this.seq.lookahead;
  }
  set lookahead(secs: number) {
    this.seq.lookahead = secs;
  }

  /** Switch theme on the next 16th note. */
  setTheme(theme: Theme): void {
    this.seq.pending = theme === this.seq.theme ? null : theme;
  }

  /** The theme that's sounding and its chord (semitones from the root). */
  get key(): { theme: Theme; chord: number[] } {
    return { theme: this.seq.theme, chord: this.seq.chord };
  }

  /** Called every frame with the game's state; adjusts layer levels. */
  update(dt: number, s: MusicState): void {
    const q = this.seq;
    q.state = s;
    // Bisecting: move the levels twice a second instead of every frame.
    if (this.off.has('automation')) {
      this.sinceApply += dt;
      if (this.sinceApply < 0.5) return;
      dt = Math.min(this.sinceApply, 0.5);
      this.sinceApply = 0;
    }
    const bloom = s.bloom ?? 0;
    const target =
      s.mode === 'menu' ? 0.12 + 0.2 * bloom : Math.max(s.tension * 0.9, s.danger * 0.75, s.escalation * 0.85 + s.tension * 0.2);
    // Slow follow so layers don't flicker with every skirmish.
    const rise = target > q.intensity ? 0.6 : 0.18;
    q.intensity += (target - q.intensity) * (1 - Math.exp(-dt * rise));
    const m = q.intensity;
    const t = this.ctx.currentTime;
    const set = (g: GainNode, v: number, tc = 1.2) => g.gain.setTargetAtTime(v, t, tc);

    set(this.layers.pad, s.mode === 'menu' ? 1 : 0.85);
    set(this.layers.arp, smooth(0.04, 0.3, m) * 0.9 + (s.mode === 'menu' ? 0.35 : 0.15));
    // The Bloom near: a low bass drone under the menu's pad.
    set(this.layers.bass, Math.max(smooth(0.25, 0.5, m), smooth(0.4, 0.9, bloom) * 0.7));
    set(this.layers.drums, Math.max(smooth(0.45, 0.7, m), s.escalation > 0.4 ? 0.55 : 0));
    set(this.layers.lead, (1 - smooth(0.25, 0.55, m)) * 0.9 * (1 - 0.6 * bloom));
    // ...and a darker pad: the cutoff closes as it nears.
    this.padFilter.frequency.setTargetAtTime((q.style.pad.cutoff + m * q.style.pad.range) * (1 - 0.5 * bloom), t, 1.5);

    // Paused: muffled as if heard through a wall. The score sits mostly below
    // 1 kHz, so the cutoff has to reach well into it to be heard.
    const paused = s.mode === 'paused';
    const outLevel = s.mode === 'ended' ? 0 : paused ? PAUSE.level : 1;
    const muffle = paused ? PAUSE.cutoff : 20000;
    for (const g of [this.out, this.leadOut]) g.gain.setTargetAtTime(outLevel, t, s.mode === 'ended' ? 0.6 : 0.25);
    for (const f of [this.filter, this.leadFilter]) f.frequency.setTargetAtTime(muffle, t, paused ? 0.12 : 0.3);
  }

  /** Scheduler health since the last call; resets the window. */
  takeStats(): SchedulerStats {
    return this.seq.takeStats();
  }
}
