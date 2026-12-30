/**
 * "Time it" (#456): what each look costs on this device, on the same stretch of
 * the same fight. Frames a second stop at the screen's own rate, so they hide the
 * headroom; this also times a frame drawn to its end, by reading one pixel back,
 * which works on phones, where GPU timer queries mostly don't.
 */
import type { AppContext } from '../app/context';
import { cloudTrial, type CloudLevel } from '../game/clouds';
import { el } from '../ui/common/dom';
import type { Level } from './look';

export interface Case { name: string; look: string; clouds: CloudLevel; level: Level }
export const CASES: Case[] = [
  { name: 'Today', look: '', clouds: 'off', level: 'full' },
  { name: 'Glow, Low', look: 'mix', clouds: 'off', level: 'low' },
  { name: 'Glow, Low, clouds', look: 'mix', clouds: 'full', level: 'low' },
  { name: 'Glow, Full', look: 'mix', clouds: 'off', level: 'full' },
];
const ZOOMS: [string, number][] = [['Near', 2.6], ['Play', 1.35], ['Map', 0]];
/** ms to settle (and longer when the look has just been set up), to count frames, and to time them */
const SETTLE = 700, FIRST = 1800, COUNT = 1200, TIME = 1200;

export const at = (v: readonly number[], q: number): number => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : NaN;
};

/** The mean without the lowest and highest tenth. (Not the middle value: Safari's clock ticks in whole milliseconds, which only a mean sees through.) */
export const typical = (v: readonly number[]): number => {
  const s = [...v].sort((a, b) => a - b), cut = Math.floor(s.length / 10), m = s.slice(cut, s.length - cut);
  return m.reduce((a, b) => a + b, 0) / m.length;
};

export class Timing {
  private phase: 'off' | 'count' | 'time' = 'off';
  private readonly ms: number[] = [];
  private frames = 0;
  private readonly px = new Uint8Array(4);
  running = false;

  constructor(private readonly app: AppContext) {}

  /** Round the renderer's draw. */
  frame(draw: () => void): void {
    if (this.phase === 'off') return draw();
    this.frames++;
    if (this.phase === 'count') return draw();
    const gl = this.app.renderer.gl, end = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.px);
    end(); // whatever was still under way isn't this frame's
    const t = performance.now();
    draw();
    end();
    this.ms.push(performance.now() - t);
  }

  /** Every case at every distance. `use` sets a look up; `restart` plays the stretch from its start. */
  async run(use: (look: string, level: Level) => Promise<void>, restart: () => boolean, say: (s: string) => void): Promise<string | null> {
    const { renderer: r, camera: cam } = this.app, wait = (ms: number) => new Promise((go) => setTimeout(go, ms));
    const mid = cam.middle([0, 0]) as [number, number], zoom = cam.zoom;
    const rows: string[][] = [['', ...ZOOMS.map(([n]) => n)]];
    let dots = 0, done = 0;
    this.running = true;
    try {
      for (const c of CASES) {
        await use(c.look, c.level);
        cloudTrial.level = c.clouds;
        const row = [c.name];
        for (const [i, [, z]] of ZOOMS.entries()) {
          say(`Timing: ${Math.round((100 * done++) / (CASES.length * ZOOMS.length))}%`);
          if (!restart()) return null;
          cam.range = null;
          if (z) cam.focus(mid[0], mid[1], z * r.dpr);
          else cam.fit();
          await wait(i ? SETTLE : FIRST);
          this.frames = 0;
          this.phase = 'count';
          const t = performance.now();
          await wait(COUNT);
          const fps = (1000 * this.frames) / (performance.now() - t);
          this.ms.length = 0;
          this.phase = 'time';
          await wait(TIME);
          this.phase = 'off';
          dots = Math.max(dots, this.app.state.game?.world.count ?? 0);
          // the page was put in the background, or worse
          row.push(this.ms.length < 8 ? 'too few frames' : `${typical(this.ms).toFixed(1)} ms (${at(this.ms, 0.95).toFixed(1)}) ${fps.toFixed(0)} fps`);
        }
        rows.push(row);
      }
    } finally {
      this.phase = 'off';
      this.running = false;
      cloudTrial.level = null;
      cam.focus(mid[0], mid[1], zoom);
    }
    const gl = r.gl, info = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    return [`${gpu} · ${r.width}×${r.height} · ${dots} dots`, ...rows.map((x) => x.join(' | '))].join('\n');
  }
}

/** The result, to screenshot or copy. */
export function showTiming(text: string): void {
  const [head, ...rows] = text.split('\n').map((l) => l.split(' | '));
  const esc = (s: string) => s.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'));
  const m = el(`<div class="looks looks-times"><table>${rows.map((x) => `<tr>${x.map((c) => `<td>${esc(c).replace(/ (?=\d+ fps)/, '<br>')}</td>`).join('')}</tr>`).join('')}</table>
    <p class="looks-say">Time to draw one frame: typical, then the slow ones in brackets. 60 fps leaves 16.7 ms for everything.<br>${esc(head.join(' '))}</p>
    <div class="looks-row"><button data-a="copy">Copy</button><button data-a="close">Close</button></div></div>`);
  m.querySelector('[data-a=copy]')!.addEventListener('click', (e) => void navigator.clipboard?.writeText(text).then(() => ((e.target as HTMLElement).textContent = 'Copied')));
  m.querySelector('[data-a=close]')!.addEventListener('click', () => m.remove());
  document.body.append(m);
}
