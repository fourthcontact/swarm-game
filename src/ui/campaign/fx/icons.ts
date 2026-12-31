/** Battle node icons on the run map and its cards, in four styles. */

import type { RunNode, RunState } from '../../../campaign/run';
import { colorsVersion, FACTION_HEX } from '../../../content/factions';
import type { MapSpec } from '../../../sim/mapgen';
import { CARD_MAPS, artFor, sprites } from './art';
import { cardMap, drawBattleMap } from './battleMap';
import { BLOOM } from './bloom';

const DIFF_COLOR = ['#b4ff39', '#ffb627', '#ff6b4a', '#ff3cac'] as const;

/**
 * How battle nodes are drawn. Pick one with `?runicons=` to compare:
 * - glyph: the first cut (✕ for Conquest, a ring for Domination) with difficulty pips;
 * - sigil: an emblem per battle type, ringed by difficulty segments and rival colours;
 * - constellation: the battle map's nests as linked stars, rival starts in their colours;
 * - minimap: a tiny top-down thumbnail of the battle map.
 */
type IconStyle = 'glyph' | 'sigil' | 'constellation' | 'minimap';
const ICON_STYLES: readonly IconStyle[] = ['glyph', 'sigil', 'constellation', 'minimap'];
export const DEFAULT_ICONS: IconStyle = 'sigil';

export function iconStyle(): IconStyle {
  try {
    const q = new URLSearchParams(location.search).get('runicons');
    if (q && (ICON_STYLES as readonly string[]).includes(q)) return q as IconStyle;
  } catch {
    // no location (tests)
  }
  return DEFAULT_ICONS;
}

/** Node radius in pixel units for a style: map-art styles need a bigger disc to read. */
export function nodeRadius(n: RunNode, style: IconStyle): number {
  if (n.kind === 'finale') return 17;
  if (n.kind === 'start') return 12;
  return style === 'constellation' || style === 'minimap' ? 15 : style === 'sigil' ? 13 : 12;
}

let mapBudget = 0;
/** Generate at most one battle map per frame (about 30 ms each), so opening the map never stalls. */
export function resetMapBudget(): void {
  mapBudget = 1;
}
function mapFor(run: RunState, n: RunNode): MapSpec | null {
  const m = CARD_MAPS.get(`${n.seed}`);
  if (m || mapBudget <= 0) return m ?? null;
  mapBudget--;
  return cardMap(run, n);
}

/** The map art for a node (constellation or minimap), cached as a sprite `d` pixels across. */
function mapSprite(run: RunState, n: RunNode, style: 'constellation' | 'minimap', d: number, me: string): HTMLCanvasElement | null {
  const key = `${n.seed}:${style}:${d}:${me}:${colorsVersion}`;
  const hit = sprites.get(key);
  if (hit) return hit;
  const m = mapFor(run, n);
  if (!m) return null;
  const rivals = artFor(run, n).rivals;
  const cv = document.createElement('canvas');
  cv.width = cv.height = d;
  const g = cv.getContext('2d')!;
  const s = (d * 0.78) / Math.max(m.width, m.height);
  const ox = d / 2 - (m.width * s) / 2, oy = d / 2 - (m.height * s) / 2;
  const X = (x: number) => ox + x * s, Y = (y: number) => oy + y * s;
  const colorOf = (player: number) => (player === 0 ? me : player > 0 ? FACTION_HEX[rivals[player - 1]] ?? '#e6eaff' : '#e6eaff');
  g.beginPath();
  g.arc(d / 2, d / 2, d / 2 - 1, 0, Math.PI * 2);
  g.clip();
  g.lineCap = 'round';
  if (style === 'minimap') {
    drawBattleMap(g, m, colorOf, ox, oy, s, false);
  } else {
    // Each nest linked to its two nearest: the map's shape as a constellation.
    g.strokeStyle = 'rgba(200, 210, 255, 0.35)';
    g.lineWidth = Math.max(0.8, d * 0.012);
    for (const a of m.nests) {
      const near = m.nests
        .filter((b) => b !== a)
        .sort((p, q) => (p.x - a.x) ** 2 + (p.y - a.y) ** 2 - ((q.x - a.x) ** 2 + (q.y - a.y) ** 2))
        .slice(0, 2);
      for (const b of near) {
        g.beginPath();
        g.moveTo(X(a.x), Y(a.y));
        g.lineTo(X(b.x), Y(b.y));
        g.stroke();
      }
    }
    if (m.terrain.cave) {
      // Caves: broken lines.
      g.setLineDash([d * 0.04, d * 0.05]);
      g.strokeStyle = 'rgba(150, 170, 255, 0.4)';
      for (const w of m.terrain.walls.slice(0, 12)) {
        g.beginPath();
        g.moveTo(X(w.x1), Y(w.y1));
        g.lineTo(X(w.x2), Y(w.y2));
        g.stroke();
      }
      g.setLineDash([]);
    }
    for (const nest of m.nests) {
      const x = X(nest.x), y = Y(nest.y);
      const r = d * (nest.player >= 0 ? 0.075 : 0.025 + 0.012 * nest.level);
      g.fillStyle = colorOf(nest.player);
      g.beginPath();
      if (nest.player >= 0) {
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const rr = k % 2 ? r * 0.35 : r;
          g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        g.closePath();
      } else g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  }
  sprites.set(key, cv);
  return cv;
}

/** Draw a battle node's icon inside its disc, in the chosen style. */
export function drawIcon(
  g: CanvasRenderingContext2D,
  run: RunState,
  n: RunNode,
  style: IconStyle,
  x: number,
  y: number,
  r: number,
  u: number,
  state: { taken: boolean; dead: boolean; here: boolean; me: string; ink?: string },
): void {
  // The map passes its node look's ink (#287); cards fall back to their own.
  const ink = state.ink ?? (state.taken || state.here ? '#06070f' : state.dead ? 'rgba(220, 140, 200, 0.4)' : 'rgba(230, 234, 255, 0.9)');
  const live = !state.taken && !state.dead;
  if (style === 'constellation' || style === 'minimap') {
    const d = Math.round(r * 2);
    const sp = mapSprite(run, n, style, d, state.me);
    if (sp) {
      g.globalAlpha = state.dead ? 0.3 : state.taken ? 0.55 : 1;
      g.drawImage(sp, x - d / 2, y - d / 2);
      g.globalAlpha = 1;
    }
    if (live) pips(g, n, x, y, r, u);
    return;
  }
  if (style === 'glyph') {
    glyph(g, n.kind, x, y, r, u, ink);
    if (live) pips(g, n, x, y, r, u);
    return;
  }
  // Sigil: an emblem, ringed by difficulty segments, with the rivals' colours on the ring.
  g.strokeStyle = ink;
  g.fillStyle = ink;
  g.lineWidth = 1.6 * u;
  g.lineCap = 'round';
  const k = r * 0.5;
  g.beginPath();
  if (n.kind === 'conquest') {
    // Crossed blades, each with a guard near its hilt.
    for (const s of [1, -1]) {
      const tx = x - k * s, ty = y - k, hx = x + k * 0.85 * s, hy = y + k * 0.85;
      g.moveTo(tx, ty);
      g.lineTo(hx, hy);
      const dx = (hx - tx) / Math.hypot(hx - tx, hy - ty), dy = (hy - ty) / Math.hypot(hx - tx, hy - ty);
      const gx = hx - dx * k * 0.5, gy = hy - dy * k * 0.5;
      g.moveTo(gx - dy * k * 0.35, gy + dx * k * 0.35);
      g.lineTo(gx + dy * k * 0.35, gy - dx * k * 0.35);
    }
    g.stroke();
  } else if (n.kind === 'hold') {
    // A battlement: a wall with three merlons (#67).
    const m = k * 0.8;
    g.moveTo(x - m, y + m);
    g.lineTo(x - m, y - m);
    g.lineTo(x - m * 0.4, y - m);
    g.lineTo(x - m * 0.4, y - m * 0.45);
    g.lineTo(x + m * 0.4, y - m * 0.45);
    g.lineTo(x + m * 0.4, y - m);
    g.lineTo(x + m, y - m);
    g.lineTo(x + m, y + m);
    g.closePath();
    g.stroke();
  } else if (n.kind === 'domination') {
    // A crowned ring: hold the ground.
    g.arc(x, y + k * 0.15, k * 0.62, 0, Math.PI * 2);
    g.moveTo(x - k * 0.7, y - k * 0.55);
    g.lineTo(x - k * 0.45, y - k);
    g.lineTo(x, y - k * 0.7);
    g.lineTo(x + k * 0.45, y - k);
    g.lineTo(x + k * 0.7, y - k * 0.55);
    g.stroke();
    g.beginPath();
    g.arc(x, y + k * 0.15, k * 0.2, 0, Math.PI * 2);
    g.fill();
  }
  if (!live) return;
  const segs = n.difficulty + 1;
  const rr = r + 3.5 * u;
  g.strokeStyle = DIFF_COLOR[n.difficulty];
  g.lineWidth = 2 * u;
  const gap = 0.35;
  const span = Math.PI * 1.1;
  const start = Math.PI * 0.95;
  for (let i = 0; i < segs; i++) {
    const a0 = start + (span * i) / segs + gap / 2, a1 = start + (span * (i + 1)) / segs - gap / 2;
    g.beginPath();
    g.arc(x, y, rr, a0, a1);
    g.stroke();
  }
  const rivals = artFor(run, n).rivals;
  rivals.forEach((f, i) => {
    const a = Math.PI * 0.5 + (i - (rivals.length - 1) / 2) * 0.42;
    g.fillStyle = FACTION_HEX[f];
    g.beginPath();
    g.arc(x + Math.cos(a) * rr, y + Math.sin(a) * rr, 2.6 * u, 0, Math.PI * 2);
    g.fill();
  });
}

/** A node's sigil on its disc, as a small canvas for cards (`px` CSS pixels, ring included). */
export function sigilCanvas(run: RunState, n: RunNode, px: number, me: string): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = document.createElement('canvas');
  cv.className = 'sigil';
  cv.width = cv.height = Math.round(px * dpr);
  cv.style.width = cv.style.height = `${px}px`;
  const g = cv.getContext('2d');
  if (!g) return cv;
  // Scale so the disc plus its difficulty ring and rival dots fill the canvas.
  const r0 = nodeRadius(n, 'sigil');
  const u = cv.width / 2 / (r0 + 6.5);
  const c = cv.width / 2, r = r0 * u;
  g.beginPath();
  if (n.kind === 'finale') {
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const rr = k % 2 ? r * 0.45 : r;
      g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr);
    }
    g.closePath();
  } else g.arc(c, c, r, 0, Math.PI * 2);
  g.fillStyle = n.kind === 'finale' ? '#5a1650' : '#141a33';
  g.fill();
  g.lineWidth = 1.5 * u;
  g.strokeStyle = n.kind === 'finale' ? BLOOM : 'rgba(150, 170, 255, 0.5)';
  g.stroke();
  if (n.kind === 'start') glyph(g, n.kind, c, c, r, u, 'rgba(230, 234, 255, 0.85)');
  else if (n.kind !== 'finale') drawIcon(g, run, n, 'sigil', c, c, r, u, { taken: false, dead: false, here: false, me });
  return cv;
}

/** The first-cut glyphs: ✕ for Conquest, a ring for Domination, a roof for the camp. */
export function glyph(g: CanvasRenderingContext2D, kind: RunNode['kind'], x: number, y: number, r: number, u: number, ink: string): void {
  g.strokeStyle = ink;
  g.lineWidth = 1.8 * u;
  g.beginPath();
  const k = r * 0.45;
  if (kind === 'conquest') {
    g.moveTo(x - k, y - k);
    g.lineTo(x + k, y + k);
    g.moveTo(x + k, y - k);
    g.lineTo(x - k, y + k);
  } else if (kind === 'hold') {
    // A wall with three merlons.
    g.moveTo(x - k, y + k);
    g.lineTo(x - k, y - k);
    g.lineTo(x - k * 0.4, y - k);
    g.lineTo(x - k * 0.4, y - k * 0.4);
    g.lineTo(x + k * 0.4, y - k * 0.4);
    g.lineTo(x + k * 0.4, y - k);
    g.lineTo(x + k, y - k);
    g.lineTo(x + k, y + k);
  } else if (kind === 'domination') {
    g.arc(x, y, k, 0, Math.PI * 2);
    g.moveTo(x + k * 0.3, y);
    g.arc(x, y, k * 0.3, 0, Math.PI * 2);
  } else {
    g.moveTo(x - k, y + k * 0.6);
    g.lineTo(x - k, y - k * 0.1);
    g.lineTo(x, y - k);
    g.lineTo(x + k, y - k * 0.1);
    g.lineTo(x + k, y + k * 0.6);
  }
  g.stroke();
}

function pips(g: CanvasRenderingContext2D, n: RunNode, x: number, y: number, r: number, u: number): void {
  g.fillStyle = DIFF_COLOR[n.difficulty];
  for (let p = 0; p <= n.difficulty; p++) {
    g.beginPath();
    g.arc(x + (p - n.difficulty / 2) * 6 * u, y + r + 6 * u, 2 * u, 0, Math.PI * 2);
    g.fill();
  }
}
