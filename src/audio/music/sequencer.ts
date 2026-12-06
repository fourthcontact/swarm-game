/**
 * The score's clock. A timer schedules 16th-note steps a little ahead of the
 * audio clock; each step moves the harmony (chord and mood change on chord
 * boundaries) and plays what the style puts on it (instruments.ts).
 */

import type { AudioPart } from '../quality';
import { bass, hat, kick, lead, pad, pluck, snare, tom } from './instruments';
import { hits, notes, phrase, styleOf, type MelodyNote, type Style } from './styles';
import { CLASSIC, chord, leadNotes, voiced, type Mood, type Theme } from './themes';

export type MusicMode = 'menu' | 'play' | 'paused' | 'ended';

export interface MusicState {
  mode: MusicMode;
  tension: number;
  danger: number;
  escalation: number;
  /** 1 while any team is dominating */
  domination: number;
  /** 0..1: how close the Bloom is (campaign); darkens the score */
  bloom?: number;
}

/** How well the note scheduler keeps up, worst values since the last read (#118). */
export interface SchedulerStats {
  lookahead: number;
  /** longest wait between scheduler runs, ms (the timer is meant to fire every 25) */
  worstGap: number;
  /** least time left before a note was due when it was scheduled, s; negative = late */
  minHeadroom: number;
  /** times the scheduler fell so far behind it skipped ahead */
  skips: number;
  /** 16th-note steps whose time had passed when they were scheduled: their notes were dropped */
  late: number;
}

/** The nodes the instruments play into. */
export interface Voices {
  layers: Record<'pad' | 'arp' | 'bass' | 'drums' | 'lead', GainNode>;
  padFilter: BiquadFilterNode;
  echo: DelayNode;
  echoFb: GainNode;
  noise: AudioBuffer;
}

/** A note must start at least this far ahead of the clock, or it plays with its attack cut off (a click). */
const MARGIN = 0.02;

const hz = (semi: number, base = 220) => base * Math.pow(2, semi / 12);

/** One 16th note at the theme's tempo, in seconds. */
export const stepOf = (theme: Theme): number => 60 / theme.bpm / 4;

/** The progression the game's state asks for. It takes effect on the next chord boundary. */
export function pickMood(s: MusicState): Mood {
  if (s.mode === 'play' && (s.escalation > 0.3 || s.domination > 0)) return 'drive';
  if (s.mode === 'play' && s.danger > 0.5) return 'tense';
  if ((s.mode === 'play' || s.mode === 'menu') && (s.bloom ?? 0) > 0.5) return 'tense';
  return 'calm';
}

export class Sequencer {
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private mood: Mood = 'calm';
  private chordIdx = -1;
  /** how hard the score plays, 0..1; the levels (index.ts) move it */
  intensity = 0;
  /** the game's state, as last given to Music.update */
  state: MusicState = { mode: 'menu', tension: 0, danger: 0, escalation: 0, domination: 0 };
  private phrase: MelodyNote[] = [];
  theme: Theme = CLASSIC;
  style: Style = styleOf(CLASSIC.style);
  /** applied on the next 16th; held notes of the old theme fade out */
  pending: Theme | null = null;
  /** pad and bass notes still sounding, so a theme switch can cut them */
  private held: { g: GainNode; end: number }[] = [];
  /** one 16th note at the theme's tempo */
  private stepDur = stepOf(CLASSIC);
  chord: number[] = chord(CLASSIC, CLASSIC.prog.calm.chords[0]);
  /** the chord as the pad voices it; the arpeggio walks these */
  private tones: number[] = this.chord;
  /** the lead's last pitch, for styles that glide between notes */
  private lastLead = 0;
  /** seconds of notes scheduled ahead of the clock (longer on phones) */
  lookahead = 0.15;
  private lastRun = 0;
  private sched = { worstGap: 0, minHeadroom: Infinity, skips: 0, late: 0 };

  constructor(
    private readonly ctx: AudioContext,
    private readonly v: Voices,
    /** parts switched off by `?audiooff=`, to bisect a device's glitches */
    private readonly off: ReadonlySet<AudioPart>,
  ) {}

  start(): void {
    if (this.timer !== null) return;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.step = 0;
    this.timer = window.setInterval(() => this.schedule(), 25);
  }

  /** Scheduler health since the last call; resets the window. */
  takeStats(): SchedulerStats {
    const s = { lookahead: this.lookahead, ...this.sched };
    this.sched = { worstGap: 0, minHeadroom: Infinity, skips: 0, late: 0 };
    return s;
  }

  private schedule(): void {
    const wall = performance.now();
    if (this.lastRun) this.sched.worstGap = Math.max(this.sched.worstGap, wall - this.lastRun);
    this.lastRun = wall;
    const now = this.ctx.currentTime;
    // While suspended the clock stands still: nothing to do.
    if (this.ctx.state !== 'running') return;
    // If the context stalled (tab hidden), skip ahead instead of bursting.
    if (this.nextTime < now - this.lookahead - 0.1) {
      this.nextTime = now + 0.05;
      this.sched.skips++;
    }
    // A late timer (the main thread was busy, or the page is in the
    // background) leaves steps whose time has passed. Started now, their notes
    // would all sound at once with their attacks cut off: a burst of crackle.
    // So late steps keep the harmony moving but play nothing.
    const safe = now + MARGIN;
    while (this.nextTime < now + this.lookahead) {
      this.sched.minHeadroom = Math.min(this.sched.minHeadroom, this.nextTime - now);
      // Swing pushes every odd 16th late.
      const t = this.nextTime + (this.step % 2 ? this.style.swing * this.stepDur : 0);
      if (t < safe) this.sched.late++;
      this.playStep(this.step, t, safe);
      this.step++;
      this.nextTime += this.stepDur;
    }
  }

  private playStep(step: number, t: number, safe: number): void {
    const { ctx, v, off } = this;
    const late = t < safe;
    if (this.pending) {
      // New theme: fade out what the old one is holding and restart the bar
      // count so the new progression starts on its first chord.
      this.release(Math.max(t, safe));
      this.theme = this.pending;
      this.style = styleOf(this.theme.style);
      this.pending = null;
      this.stepDur = stepOf(this.theme);
      v.echo.delayTime.setTargetAtTime(this.stepDur * this.style.arp.echo, t, 0.05);
      v.echoFb.gain.setTargetAtTime(this.style.arp.feedback, t, 0.05);
      this.step = step = 0;
      this.chordIdx = -1;
      this.phrase = [];
    }
    const st = this.style;
    const inBar = step % st.steps;
    const bar = Math.floor(step / st.steps);
    const prog = this.theme.prog[this.mood];
    const root = this.theme.root;

    // Chord changes (and mood switches) only on chord boundaries.
    if (inBar === 0 && bar % prog.bars === 0) {
      const next = pickMood(this.state);
      if (next !== this.mood || this.chordIdx < 0) {
        this.mood = next;
        this.chordIdx = 0;
      } else {
        this.chordIdx = (this.chordIdx + 1) % prog.chords.length;
      }
      const p = this.theme.prog[this.mood];
      const sym = p.chords[this.chordIdx];
      this.chord = chord(this.theme, sym);
      this.tones = voiced(this.theme, sym, st.pad.voicing);
      // The pad fades in slowly, so a late chord can still start now; it ends on time.
      const start = Math.max(t, safe);
      const dur = t + this.stepDur * st.steps * p.bars - start;
      if (dur > 0.2 && !off.has('pad')) pad(ctx, v.padFilter, start, this.tones.map((semi) => hz(root + semi, 110)), dur, st.pad, this.hold);
      if (!this.phrase.length || (this.chordIdx === 0 && Math.floor(bar / p.bars) % 8 === 0)) this.newPhrase();
    }
    if (late) return;
    const tones = this.tones;
    const STEP = this.stepDur;
    const bars = this.theme.prog[this.mood].bars;
    const m = this.intensity;
    const busy = m > 0.72;

    // Arpeggio: the style's rate, faster when intense.
    const rate = m > 0.55 || this.mood === 'drive' ? st.arp.fast : st.arp.rate;
    if (step % rate === 0 && !off.has('arp')) {
      const pattern = this.theme.arp ?? st.arp.pattern;
      const k = pattern[Math.floor(step / rate) % pattern.length];
      const semi = tones[k % tones.length] + 12 * Math.floor(k / tones.length);
      pluck(ctx, v.layers.arp, t, hz(root + semi + st.arp.octave), rate === st.arp.rate ? st.arp.decay : st.arp.decay * 0.55, st.arp);
    }

    // Bass: the calm pattern (or a held root) at low intensity, the fight pattern when fighting.
    const bassRoot = st.bass.pedal ? 0 : this.chord[0];
    const fight = m > 0.45 || this.mood === 'drive';
    const playBass = (freq: number, dur: number) => {
      if (!off.has('bass')) bass(ctx, v.layers.bass, t, freq, dur, st.bass, this.hold);
    };
    if (!fight && st.bass.calm === 'hold') {
      if (inBar === 0 && bar % bars === 0) playBass(hz(root + bassRoot, 55), STEP * st.steps * bars * 0.9);
    } else {
      const pat = fight ? st.bass.fight : st.bass.calm;
      for (const [at, sym, len] of notes(pat)) {
        if (at !== inBar) continue;
        const up = sym === '5' ? 7 : sym === 'O' ? 12 : sym === '3' ? this.chord[1] - this.chord[0] : 0;
        playBass(hz(root + bassRoot + up, 55), STEP * len * 1.25);
      }
    }

    // Drums (always scheduled; the layer gain decides if you hear them).
    if (!off.has('drums')) {
      const d = st.drums;
      const drums = v.layers.drums;
      const hit = (pat: string | undefined, busyPat: string | undefined, play: (vel: number) => void) => {
        const p = busy && busyPat ? busyPat : pat;
        if (!p) return;
        for (const [at, vel] of hits(p)) if (at === inBar) play(vel);
      };
      hit(d.kick, d.busy.kick, (vel) => kick(ctx, drums, t, vel, d.kit.kick));
      hit(d.snare, d.busy.snare, (vel) => snare(ctx, drums, t, vel, d.kit.snare, v.noise));
      hit(d.hat, d.busy.hat, (vel) => hat(ctx, drums, t, vel, d.kit.hat, v.noise));
      hit(d.tom, d.busy.tom, (vel) => tom(ctx, drums, t, hz(root - 24, 220), vel));
      hit(d.tom2, d.busy.tom2, (vel) => tom(ctx, drums, t, hz(root - 17, 220), vel));
    }

    // Lead: a 4-bar motif phrase, then the style's breath of rest.
    if (off.has('lead')) return;
    const at = (bar % (4 + st.lead.breath)) * st.steps + inBar;
    const scale = leadNotes(this.theme);
    for (const n of this.phrase) {
      if (n.at !== at) continue;
      const semi = scale[n.idx % scale.length] + 12 * Math.floor(n.idx / scale.length);
      const freq = hz(root + semi + 12);
      // lead() rings on for half its length again; the closing note is
      // shortened so its tail ends exactly on the bar line.
      lead(ctx, v.layers.lead, t, freq, n.final ? (STEP * n.len) / 1.5 : STEP * n.len * st.lead.length, st.lead, this.lastLead, !off.has('vibrato'));
      this.lastLead = freq;
    }
  }

  private newPhrase(): void {
    this.phrase = phrase(this.style, leadNotes(this.theme).length, Math.random);
  }

  private hold = (g: GainNode, end: number): void => {
    this.held = this.held.filter((h) => h.end > this.ctx.currentTime);
    this.held.push({ g, end });
  };

  /** Fade every held note out quickly (pads hold for whole chords). */
  private release(t: number): void {
    for (const { g, end } of this.held) {
      if (end <= t) continue;
      const p = g.gain;
      if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t);
      else p.cancelScheduledValues(t);
      p.setTargetAtTime(0, t, 0.12);
    }
    this.held = [];
  }
}
