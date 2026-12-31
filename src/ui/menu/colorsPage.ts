/**
 * Settings > Colors (#456): colour blindness. A picture of six players' ground
 * and dots shows what every choice does, in the colours the match will use.
 */
import { BEST, COLOR_BLIND, colorBlind, colorSet, groundPatterns, picked, pickColor, setColorBlind, setGroundPatterns, SETS, sights, SIGHTS_OF, type ColorBlind, type Named } from '../../game/colorBlind';
import { effectsLevel, wakeEffects } from '../../game/battleEffects';
import { ownerNames, setOwnerNames } from '../../game/ownerNames';
import { setSideColors, sideColors } from '../../game/sideColors';
import { FACTION_HEX, FACTION_NAMES } from '../../content/factions';
import { groundColors } from '../../render/groundColors';
import { apart, apartFor, labOf, rgbOf, type Sight } from '../../render/sight';
import { dealWeaves } from '../../render/weaves';
import { NEUTRAL } from '../../sim/constants';
import { sideSwatches } from '../hud/sides';

const KIND_LABEL: Record<ColorBlind, string> = { off: 'Off', rg: 'Red-green', by: 'Blue-yellow' };
/** `apart` below this: hard to tell at a glance. The ready-made sixes keep 17 and up. */
export const CLOSE = 11;
/** Lab lightness below this: hard to see on the dark ground */
const DARK = 38;

/** What is wrong with these colours: pairs too close (the second may be the neutral grey), and ones too dark, for the kind chosen. */
export function troubles(hex: readonly string[], sights: readonly Sight[]): { a: string; b: string | null }[] {
  const out: { a: string; b: string | null }[] = [];
  hex.forEach((a, i) => {
    if (sights.some((s) => labOf(rgbOf(a), s)[0] < DARK)) out.push({ a, b: null });
    for (const b of [...hex.slice(i + 1), FACTION_HEX[NEUTRAL]]) if (apartFor(a, b, sights) < (b === FACTION_HEX[NEUTRAL] ? CLOSE * 0.7 : CLOSE)) out.push({ a, b });
  });
  return out;
}

/** More names than the sets have, so a colour of the player's own reads right in text. */
const MORE: readonly Named[] = [['#4a7dff', 'Blue'], ['#ff6b4a', 'Coral'], ['#1f9a3a', 'Green'], ['#dfe8ff', 'Ice'], ['#2de2e6', 'Cyan'], ['#ff3cac', 'Magenta'], ['#7a1f2b', 'Maroon'], ['#24356b', 'Navy'], ['#ffffff', 'White'], ['#d8b48a', 'Sand']];

/** The closest name nobody else in the set has. */
export function nameFor(hex: string, taken: readonly string[]): string {
  const l = labOf(rgbOf(hex), 'normal');
  let best = 'Color', d = Infinity;
  for (const [h, n] of [...SETS.rg, ...SETS.by, ...MORE]) {
    const k = apart(l, labOf(rgbOf(h), 'normal'));
    if (k < d && !taken.includes(n)) (d = k), (best = n);
  }
  return best;
}

const frac = (v: number) => v - Math.floor(v);
const step = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** The six weaves of src/looks/dye.ts, at `x`, `y` in cells: 1 plain, less in the lines. */
function weave(kind: number, x: number, y: number): number {
  const qx = Math.abs(frac(x) - 0.5), qy = Math.abs(frac(y) - 0.5);
  const d = [
    () => 1,
    () => step(0.18, 0.32, Math.abs(frac((x + y) * 0.5) - 0.5)),
    () => step(0.2, 0.34, Math.hypot(qx, qy)),
    () => step(0.18, 0.32, Math.abs(frac((x - y) * 0.36) - 0.5)),
    () => step(0.08, 0.2, Math.min(qx, qy)),
    () => step(-0.06, 0.06, (frac(x * 0.5) - 0.5) * (frac(y * 0.5) - 0.5) * 8),
  ][kind]();
  return 0.4 + 0.6 * d;
}

/** Six players side by side: the ground each holds (while a look can draw it), a few dots and a nest. */
export function drawPlayers(cv: HTMLCanvasElement, hex: readonly string[], ground: boolean, patterns: readonly number[] | null): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1), W = 324, H = 132, w = Math.round(W * dpr), h = Math.round(H * dpr);
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!, img = g.createImageData(w, h), rgb = hex.map(rgbOf);
  const at = hex.map((_, i) => [W * ((i % 3) + 0.5) / 3 + (i < 3 ? -8 : 8), H * (i < 3 ? 0.27 : 0.74)]);
  for (let y = 0, o = 0; y < h; y++)
    for (let x = 0; x < w; x++, o += 4) {
      const X = x / dpr, Y = y / dpr, bx = X + 5 * Math.sin(Y * 0.13) + 2 * Math.sin(Y * 0.41 + X * 0.1), by = Y + 4 * Math.sin(X * 0.11) + 2 * Math.cos(X * 0.37);
      let who = 0, near = Infinity;
      for (let i = 0; i < at.length; i++) {
        const d = Math.hypot(bx - at[i][0], (by - at[i][1]) * 1.25);
        if (d < near) (near = d), (who = i);
      }
      const k = ground ? 0.3 * step(62, 50, near) * (patterns ? weave(patterns[who], X / 9, Y / 9) : 1) : 0;
      for (let q = 0; q < 3; q++) img.data[o + q] = [7, 7, 11][q] * (1 - k) + rgb[who][q] * k;
      img.data[o + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  g.scale(dpr, dpr);
  hex.forEach((c, i) => {
    const [x, y] = at[i];
    g.strokeStyle = g.fillStyle = g.shadowColor = c;
    g.shadowBlur = 6;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x - 18, y, 10, 0, Math.PI * 2);
    g.stroke();
    // (a sunflower's spiral: a loose swarm, the same every time)
    for (let k = 0; k < 22; k++) {
      const r = 4.6 * Math.sqrt(k + 0.5), a = k * 2.4 + i;
      g.fillRect(x + 18 + r * Math.cos(a) - 1.5, y + r * Math.sin(a) - 1.5, 3, 3);
    }
  });
}

const KINDS = COLOR_BLIND.map((k) => `<button data-v="${k}">${KIND_LABEL[k]}</button>`).join('');

export const colorsHtml = (): string => `
    <h3>Color blindness</h3>
    <div class="seg" data-a="cb">${KINDS}</div>
    <canvas class="cb-pic" role="img" aria-label="Six players' colors"></canvas>
    <div class="cb-set">
      <div class="cb-sw">${Array.from({ length: BEST }, (_, f) => `<label class="sw on"><input type="color" data-pick="${f}"></label>`).join('')}<button class="small" data-a="cb-reset">Reset</button></div>
      <p class="hint">Tap a color to change it.</p>
      <div class="cb-bad" role="status"></div>
    </div>
    <label class="check"><input type="checkbox" data-a="patterns"> Patterns on each player's ground <span class="cb-rec">Recommended</span></label>
    <label class="check mouse-only"><input type="checkbox" data-a="cb-owners"> Names on hover <span class="cb-rec">Recommended</span></label>
    <div class="cb-many"><h3>Who's who <span class="cb-rec">Sides for more than six</span></h3>
    <div class="seg" data-a="cb-sides"><button data-v="0">Players</button><button data-v="1"><span class="cb-trio"></span>Sides</button></div>
    <p class="hint">Sides shows you, allies and enemies. Past six players, no set of colors stays apart.</p></div>`;

export function wireColors(m: HTMLElement): void {
  const q = <T extends HTMLElement>(s: string) => m.querySelector<T>(s)!;
  const inputs = [...m.querySelectorAll<HTMLInputElement>('[data-pick]')], pats = q<HTMLInputElement>('[data-a=patterns]');
  const show = () => {
    const kind = colorBlind(), hex = FACTION_HEX.slice(0, BEST);
    m.querySelectorAll<HTMLElement>('[data-a=cb] button').forEach((b) => b.classList.toggle('on', b.dataset.v === kind));
    m.querySelectorAll<HTMLElement>('[data-a=cb-sides] button').forEach((b) => b.classList.toggle('on', b.dataset.v === (sideColors() ? '1' : '0')));
    m.querySelectorAll<HTMLElement>('.cb-rec').forEach((s) => (s.hidden = kind === 'off'));
    for (const s of ['.cb-set', '.cb-many']) q(s).hidden = kind === 'off';
    q('[data-a=cb-reset]').hidden = !picked();
    q('.cb-trio').innerHTML = sideSwatches();
    pats.checked = groundPatterns() && effectsLevel() !== 'off';
    inputs.forEach((inp, f) => {
      if (inp.value !== hex[f]) inp.value = hex[f];
      inp.parentElement!.style.setProperty('--c', hex[f]);
      inp.parentElement!.title = FACTION_NAMES[f];
      inp.setAttribute('aria-label', `${FACTION_NAMES[f]}: change color`);
    });
    const bad = kind === 'off' ? [] : troubles(hex, SIGHTS_OF[kind]);
    const dot = (c: string) => `<i style="--c:${c}"></i>`;
    q('.cb-bad').innerHTML = bad.slice(0, 4).map((t) => `<span>${dot(t.a)}${t.b ? `${dot(t.b)} hard to tell apart` : ' too dark'}</span>`).join('');
    drawPlayers(q<HTMLCanvasElement>('.cb-pic'), hex, groundColors() && effectsLevel() !== 'off', groundPatterns() && effectsLevel() !== 'off' ? dealWeaves(hex, sights()) : null);
  };
  m.querySelectorAll<HTMLElement>('[data-a=cb] button').forEach((b) => b.addEventListener('click', () => (setColorBlind(b.dataset.v as ColorBlind), show())));
  m.querySelectorAll<HTMLElement>('[data-a=cb-sides] button').forEach((b) => b.addEventListener('click', () => (setSideColors(b.dataset.v === '1'), show())));
  inputs.forEach((inp, f) =>
    inp.addEventListener('input', () => {
      const others = (colorSet() ?? []).filter((_, k) => k !== f).map((c) => c[1]);
      pickColor(f, [inp.value.toLowerCase(), nameFor(inp.value, others)]);
      show();
    }),
  );
  q('[data-a=cb-reset]').addEventListener('click', () => (pickColor(0, null), show()));
  pats.addEventListener('change', () => (setGroundPatterns(pats.checked), pats.checked && wakeEffects(), show()));
  // (the same setting as on the Game page: a name needs no color to read)
  const names = q<HTMLInputElement>('[data-a=cb-owners]');
  names.checked = ownerNames();
  names.addEventListener('change', () => setOwnerNames(names.checked));
  show();
}
